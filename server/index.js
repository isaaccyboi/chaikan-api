import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWords, describeError } from './agent.js';
import { findAccount, recordUsage } from './db.js';
import {
  billingEnabled,
  serviceApiKey,
  MONTHLY_WORD_CAP,
  createCheckoutSession,
  claimToken,
  verifyWebhook,
  applyWebhookEvent,
} from './billing.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// Stripe signature verification needs the unparsed body, so this route is
// mounted ahead of the JSON parser.
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = verifyWebhook(req.body, req.get('stripe-signature'));
    applyWebhookEvent(event);
    res.json({ received: true });
  } catch {
    res.status(400).json({ error: 'Invalid webhook signature.' });
  }
});

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(here, '..', 'public')));

app.get('/api/config', (_req, res) => {
  res.json({ billingEnabled, monthlyWordCap: MONTHLY_WORD_CAP });
});

/**
 * Two ways in: the caller brings their own key (billed to them, uncapped), or
 * presents a subscriber token (billed to us, capped).
 */
function authorize(req, count) {
  const ownKey = req.get('x-api-key');
  if (ownKey) return { apiKey: ownKey };

  const token = req.get('x-access-token');
  if (!token) return { error: { status: 400, message: 'Add your API key, or subscribe.' } };

  if (!billingEnabled) {
    return { error: { status: 503, message: 'Subscriptions are not configured on this server.' } };
  }

  const account = findAccount(token);
  if (!account) return { error: { status: 401, message: 'That access token is not valid.' } };
  if (account.status !== 'active') {
    return { error: { status: 402, message: `Subscription is ${account.status}.` } };
  }

  const remaining = MONTHLY_WORD_CAP - account.words_used;
  if (remaining <= 0) {
    return {
      error: {
        status: 402,
        message: `Monthly limit of ${MONTHLY_WORD_CAP} words reached. Resets next month.`,
      },
    };
  }
  // Never generate more than the remaining allowance.
  return { apiKey: serviceApiKey, account, count: Math.min(count, remaining) };
}

app.post('/api/generate', async (req, res) => {
  const theme = String(req.body?.theme ?? '').trim();
  if (!theme) return res.status(400).json({ error: 'Give it a theme to work from.' });

  const requested = Math.max(1, Math.min(20, Number(req.body?.count) || 5));

  const auth = authorize(req, requested);
  if (auth.error) return res.status(auth.error.status).json({ error: auth.error.message });

  try {
    const words = await generateWords({
      apiKey: auth.apiKey,
      theme,
      count: auth.count ?? requested,
    });
    if (auth.account) recordUsage(auth.account.token_hash, words.length);
    res.json({ words });
  } catch (err) {
    const { status, message } = describeError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/checkout', async (_req, res) => {
  if (!billingEnabled) {
    return res.status(503).json({ error: 'Subscriptions are not configured on this server.' });
  }
  try {
    const session = await createCheckoutSession();
    res.json({ url: session.url });
  } catch {
    res.status(502).json({ error: 'Could not start checkout.' });
  }
});

app.post('/api/claim', async (req, res) => {
  if (!billingEnabled) {
    return res.status(503).json({ error: 'Subscriptions are not configured on this server.' });
  }
  const sessionId = String(req.body?.sessionId ?? '');
  if (!sessionId) return res.status(400).json({ error: 'Missing checkout session.' });

  try {
    const result = await claimToken(sessionId);
    if (result.error) return res.status(409).json({ error: result.error });
    res.json({ token: result.token });
  } catch {
    res.status(502).json({ error: 'Could not verify that checkout session.' });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`chai-kan 7.74 on http://localhost:${port}`);
  console.log(billingEnabled ? `subscriptions on (cap ${MONTHLY_WORD_CAP} words/mo)` : 'subscriptions off — bring-your-own-key only');
});
