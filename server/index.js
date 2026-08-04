import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWords, describeError } from './agent.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(here, '..', 'public')));

app.post('/api/generate', async (req, res) => {
  // The caller's own key, used for this request only. Never stored or logged.
  const apiKey = req.get('x-api-key');
  if (!apiKey) {
    return res.status(400).json({ error: 'Add your Anthropic API key first.' });
  }

  const theme = String(req.body?.theme ?? '').trim();
  if (!theme) {
    return res.status(400).json({ error: 'Give it a theme to work from.' });
  }

  const count = Math.max(1, Math.min(20, Number(req.body?.count) || 5));

  try {
    const words = await generateWords({ apiKey, theme, count });
    res.json({ words });
  } catch (err) {
    const { status, message } = describeError(err);
    res.status(status).json({ error: message });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`chai-kan 7.74 listening on http://localhost:${port}`);
});
