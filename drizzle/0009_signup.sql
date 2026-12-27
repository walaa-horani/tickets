ALTER TABLE "orders" ADD COLUMN "buyer_account_tenant_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "buyer_account_user_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_account_fk" FOREIGN KEY ("buyer_account_tenant_id","buyer_account_user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "users_login_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "events_id_key" ON "events" USING btree ("id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_id_key" ON "orders" USING btree ("id");--> statement-breakpoint
CREATE INDEX "orders_buyer_account_idx" ON "orders" USING btree ("buyer_account_tenant_id","buyer_account_user_id","tenant_id") WHERE "orders"."buyer_account_user_id" is not null;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_account_complete" CHECK (("orders"."buyer_account_tenant_id" is null) = ("orders"."buyer_account_user_id" is null));