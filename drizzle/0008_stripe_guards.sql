-- Rules that Drizzle cannot express for payments: forced RLS, privileges and a trigger.
ALTER TABLE stripe_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT ON stripe_events TO app_user;--> statement-breakpoint
GRANT UPDATE (workflow_run_id, dispatched_at) ON stripe_events TO app_user;--> statement-breakpoint
GRANT UPDATE (confirmation_email_sent_at) ON orders TO app_user;--> statement-breakpoint
GRANT UPDATE (stripe_account_id) ON tenants TO app_user;--> statement-breakpoint

-- Refunds and webhooks of older orders need the account that took the payment.
CREATE FUNCTION guard_stripe_account() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'stripe_account_id cannot change once set' USING ERRCODE = 'check_violation';
END
$$;--> statement-breakpoint
CREATE TRIGGER guard_stripe_account BEFORE UPDATE OF stripe_account_id ON tenants
  FOR EACH ROW WHEN (OLD.stripe_account_id IS NOT NULL AND NEW.stripe_account_id IS DISTINCT FROM OLD.stripe_account_id)
  EXECUTE FUNCTION guard_stripe_account();
