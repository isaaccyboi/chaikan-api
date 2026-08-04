import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(process.env.DB_PATH || path.join(here, '..', 'chaikan.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    token_hash    TEXT PRIMARY KEY,
    customer_id   TEXT NOT NULL,
    subscription_id TEXT,
    status        TEXT NOT NULL,
    period_key    TEXT NOT NULL,
    words_used    INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_accounts_customer ON accounts(customer_id);
`);

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const periodKey = () => new Date().toISOString().slice(0, 7); // YYYY-MM

export function issueToken({ customerId, subscriptionId }) {
  const token = 'ck_' + crypto.randomBytes(32).toString('base64url');
  db.prepare(
    `INSERT INTO accounts (token_hash, customer_id, subscription_id, status, period_key, words_used)
     VALUES (?, ?, ?, 'active', ?, 0)`
  ).run(hash(token), customerId, subscriptionId ?? null, periodKey());
  return token; // returned once, never recoverable
}

export function findAccount(token) {
  if (!token) return null;
  const row = db
    .prepare('SELECT * FROM accounts WHERE token_hash = ?')
    .get(hash(token));
  if (!row) return null;

  // Usage resets when the calendar month rolls over.
  const now = periodKey();
  if (row.period_key !== now) {
    db.prepare('UPDATE accounts SET period_key = ?, words_used = 0 WHERE token_hash = ?')
      .run(now, row.token_hash);
    row.period_key = now;
    row.words_used = 0;
  }
  return row;
}

export function recordUsage(tokenHash, words) {
  db.prepare('UPDATE accounts SET words_used = words_used + ? WHERE token_hash = ?')
    .run(words, tokenHash);
}

export function setStatusByCustomer(customerId, status) {
  db.prepare('UPDATE accounts SET status = ? WHERE customer_id = ?').run(status, customerId);
}

export function hasAccountForSubscription(subscriptionId) {
  return !!db
    .prepare('SELECT 1 FROM accounts WHERE subscription_id = ?')
    .get(subscriptionId);
}
