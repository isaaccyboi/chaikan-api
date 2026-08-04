import Stripe from 'stripe';
import { issueToken, setStatusByCustomer, hasAccountForSubscription } from './db.js';

const {
  STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET,
  STRIPE_PRICE_ID,
  SERVICE_API_KEY,
  PUBLIC_URL = 'http://localhost:3000',
} = process.env;

// The cap is what keeps a flat subscription from losing money on heavy users.
export const MONTHLY_WORD_CAP = Number(process.env.MONTHLY_WORD_CAP) || 500;

// Subscriptions run on our Anthropic key, so every piece must be present
// before we let anyone spend against it.
export const billingEnabled = Boolean(
  STRIPE_SECRET_KEY && STRIPE_PRICE_ID && SERVICE_API_KEY
);

export const serviceApiKey = SERVICE_API_KEY;

const stripe = STRIPE_SECRET_KEY ? new Stripe(STRIPE_SECRET_KEY) : null;

export async function createCheckoutSession() {
  return stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: STRIPE_PRICE_ID, quantity: 1 }],
    success_url: `${PUBLIC_URL}/claim.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: PUBLIC_URL,
  });
}

/** Exchange a completed Checkout session for an access token, exactly once. */
export async function claimToken(sessionId) {
  const session = await stripe.checkout.sessions.retrieve(sessionId);

  if (session.payment_status !== 'paid') {
    return { error: 'That subscription is not active yet.' };
  }
  const subscriptionId =
    typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;

  if (subscriptionId && hasAccountForSubscription(subscriptionId)) {
    return { error: 'This subscription already has a key. Tokens are shown once.' };
  }

  const token = issueToken({
    customerId: typeof session.customer === 'string' ? session.customer : session.customer?.id,
    subscriptionId,
  });
  return { token };
}

export function verifyWebhook(rawBody, signature) {
  if (!STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_WEBHOOK_SECRET not configured');
  return stripe.webhooks.constructEvent(rawBody, signature, STRIPE_WEBHOOK_SECRET);
}

/** Keep local status in sync so a cancelled or unpaid subscription stops spending. */
export function applyWebhookEvent(event) {
  const obj = event.data.object;
  switch (event.type) {
    case 'customer.subscription.deleted':
      setStatusByCustomer(obj.customer, 'canceled');
      break;
    case 'customer.subscription.updated':
      setStatusByCustomer(obj.customer, obj.status === 'active' ? 'active' : obj.status);
      break;
    case 'invoice.payment_failed':
      setStatusByCustomer(obj.customer, 'past_due');
      break;
  }
}
