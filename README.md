# chai-kan 7.74

An agentic word generator. Give it a theme, it invents words that don't exist
and defines them. The agent draws random phonetic seeds for entropy, then
returns the finished set through a tool call.

```
npm install
npm run dev          # http://localhost:3000
```

Runs on `claude-fable-5`, the frontier model. It bills at roughly double
Opus 5 per token, so a subscriber's words cost you about twice as much —
factor that into `MONTHLY_WORD_CAP` below. This model also requires 30-day
data retention; an organisation set to zero retention gets a 400 on every
request.

## Deploying

`render.yaml` is checked in. Push this branch, create a Render Blueprint from
the repo, and it builds and serves. Leave the Stripe and `SERVICE_API_KEY`
variables unset to launch bring-your-own-key only, which costs you nothing to
run. Any host that runs Node works — the only requirements are persistent
storage for `DB_PATH` and the environment variables below.

## Two ways in

**Bring your own key.** The visitor pastes their own Anthropic API key. It is
held in their browser, sent with the single request, and never written to disk
or logged here. Their usage bills to their account and costs you nothing. This
works with no configuration.

**Subscription.** The visitor pays through Stripe and gets an access key. Those
requests run on *your* Anthropic key, so they are capped — see below. Off
unless configured.

## Configuration

Subscriptions stay disabled until all three of these are set:

| Variable | Purpose |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe API key |
| `STRIPE_PRICE_ID` | The recurring price to subscribe people to |
| `SERVICE_API_KEY` | **Your** Anthropic key — subscriber usage bills here |
| `STRIPE_WEBHOOK_SECRET` | Verifies webhooks; needed to react to cancellations |
| `MONTHLY_WORD_CAP` | Words per subscriber per month (default `500`) |
| `PUBLIC_URL` | Your origin, for Stripe redirects (default `http://localhost:3000`) |
| `PORT` | Default `3000` |

Point a Stripe webhook at `POST /api/stripe/webhook` for
`customer.subscription.updated`, `customer.subscription.deleted`, and
`invoice.payment_failed`.

## The cap

A flat monthly fee loses money on anyone who uses more API credit than they
pay. `MONTHLY_WORD_CAP` is what prevents that: usage is metered per subscriber
and requests are refused once the allowance is spent, resetting each calendar
month. Set it from the arithmetic you want — the words a subscriber can
generate for their fee should cost you less than the fee.

Requests are also refused when a subscription is cancelled or payment has
failed. Every one of those checks runs before your key is used.

## Notes

- Access keys are shown once and stored only as a SHA-256 hash. A lost key
  cannot be recovered — the subscriber needs a new one.
- Card details never reach this server; checkout is hosted by Stripe.
- Subscriber accounts live in a local SQLite file (`chaikan.db`). Move this to
  a managed database before running more than one instance.
