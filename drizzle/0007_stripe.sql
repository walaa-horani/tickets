CREATE TABLE "stripe_events" (
	"tenant_id" uuid NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"order_id" uuid NOT NULL,
	"workflow_run_id" text,
	"dispatched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stripe_events_pkey" PRIMARY KEY("tenant_id","event_id"),
	CONSTRAINT "stripe_events_dispatched_has_run" CHECK (("stripe_events"."dispatched_at" is null) = ("stripe_events"."workflow_run_id" is null))
);
--> statement-breakpoint
ALTER TABLE "stripe_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "stripe_account_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "confirmation_email_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stripe_events" ADD CONSTRAINT "stripe_events_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "public"."orders"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stripe_events_order_id_idx" ON "stripe_events" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenants_stripe_account_id_key" ON "tenants" USING btree ("stripe_account_id");--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_stripe_account_id_format" CHECK ("tenants"."stripe_account_id" ~ '^acct_[A-Za-z0-9]+$');--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "stripe_events" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);