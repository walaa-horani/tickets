---
paths:
  - "**/api/**"
  - "**/workflows/**"
  - "**/checkout/**"
  - "**/email/**"
---
# Checkout, webhooks, workflows

## Stripe webhook
1. Verify the signature against the raw body.
2. Record `event.id` (unique). If already dispatched, return 200.
3. Trigger the workflow, then mark the event dispatched. If the trigger fails, return 5xx so Stripe retries.
4. Return fast. No business logic here.

- Fulfil only when payment is confirmed (`payment_status`), never from the success redirect.
- Read prices from the database at checkout, never from the client or cache.
- If payment arrives after the seat was lost, refund and notify.

## Workflow
- Each side effect is its own `context.run` step, safe to repeat.
- Set `retries` and an exponential `retryDelay` explicitly on trigger.
- Keep request signature verification on (QStash signing keys).
- `failureFunction` logs `tenant_id`, correlation id and run id, and alerts. Failed runs stay in the DLQ for inspection and replay.
- Pass IDs in payloads, not personal data or secrets.

## QR and email
- One ticket per purchased unit, enforced by a unique constraint.
- QR holds a signed, unguessable token. No personal data.
- Email uses an idempotency key derived from tenant, ticket and template.

## Correlation ID
- Create it at Checkout.
- Stripe will not forward your header: store it in Checkout Session `metadata` (and `payment_intent_data.metadata`) with `tenant_id`.
- In the webhook, read it from metadata and send it as `x-correlation-id` when triggering the workflow.
- Pass it on to QR and email steps. Log as structured JSON.
