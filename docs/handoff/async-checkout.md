# Handoff: async checkout

Branch `feature/async-checkout`: payment with Stripe Connect, fulfilment with Upstash Workflow, seat picker.

## Flow
1. `startCheckout` locks the seats in Redis, creates a `PENDING` order and returns Stripe's payment page.
2. `/api/webhooks/stripe` verifies the event, records it in `stripe_events` and starts the workflow.
3. `/api/workflows/fulfil-order` runs one of these:
   - Paid: `confirm-order`, `issue-tickets`, `send-confirmation`.
   - Paid too late or the wrong amount: `confirm-order`, `refund-payment`, `send-refund-notice`.
   - Expired or payment failed: `fail-order`, which frees the seats.
4. Each step retries 5 times, after 5, 15, 45, 135 and 405 seconds. Then the run goes to the DLQ, and `failureFunction` logs it with `"alert":true` and emails `ALERT_EMAIL`.

Every log line has `correlation_id`. It travels in Stripe metadata, then in the workflow payload and the `x-correlation-id` header.

## Set up
1. In Stripe, enable Connect. Add a webhook for **events on connected accounts** to `<APP_URL>/api/webhooks/stripe` with `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`.
2. Fill in the new names from `.env.example`. Locally, `QSTASH_DEV=true` replaces all QStash keys.
3. Run `pnpm db:migrate` **before** this code runs: it reads new columns.
4. Sign in as owner or admin and link Stripe at `/dashboard/payments`. Until then buyers cannot check out.

Local webhooks: `stripe listen --forward-connect-to localhost:3000/api/webhooks/stripe`.

## An order is stuck
Find the run in the Upstash console under Workflow, DLQ. Fix the cause, then **resume** it. Finished steps are not repeated, and the buyer gets one email. The order stays as it is meanwhile, because the buyer may have paid. The DLQ keeps a run for 3 days on the free plan and 7 on pay-as-you-go.

## Decisions
- Direct charges: the tenant is the seller, pays Stripe's fees and handles disputes. `platform_fee_minor` is the application fee.
- Tenants can write any metadata on their own Stripe account, so the webhook also requires `event.account` to be the named tenant's account.
- A linked account cannot be changed: refunds of old orders need it.
- The Redis seat lock only turns buyers away early. The unique index decides, so checkout works without Redis.
- 5 retries is the limit of the local QStash server. A plan that allows fewer refuses to start the workflow, and the log line `workflow trigger failed` says so.
- One email per order, not per ticket as `async.md` says. No Redis key for QR codes as `redis.md` says: the token is derived, and the unique constraint prevents a second ticket.
- `orders.confirmation_email_sent_at` exists because Resend forgets idempotency keys after 24 hours.
- Closing a `<dialog>` before navigating is required: Next.js keeps the old page alive, and an open modal blocks the new one.

## Checked
No new automated tests, by decision. Checked once in an Upstash Box with PostgreSQL 18, Redis, the local QStash server, and stand-ins for Stripe and Resend:
- 8 browsers wanting one seat, also without Redis; overlapping seat sets; a repeated checkout.
- One event delivered 6 times, a bad signature, unsigned workflow calls, and one tenant naming another.
- Expiry, late payment, wrong amount, failed payment, Stripe refusing the session.
- An email outage to the DLQ, the alert, and resuming.

**Not checked:** real Stripe (including Connect onboarding), QStash in the cloud, and real email delivery.

## Pending
- Organizers cannot create seats. Only `pnpm demo:seed` does.
- If the server dies between creating the order and opening the payment page, and the buyer does not retry, the order holds its seats for good. Needs a job that fails old `PENDING` orders without a session.
- Leaving the payment page keeps the seats until the session expires, 35 minutes after checkout.
- Rate limit on checkout, storefront domains, and a refund button for organizers.

## Next step
Buy a ticket with Stripe test keys, then build seat creation for organizers.
