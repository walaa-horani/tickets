-- Rules that Drizzle cannot express: forced RLS, privileges and triggers.

-- 1. Row level security also applies to the table owner. ---------------------
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticket_types FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE seats FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE orders FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE payments FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE tickets FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE check_ins FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE processed_stripe_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- 2. Privileges. Snapshots, amounts, keys and `reserved` have no UPDATE grant. --
GRANT USAGE ON SCHEMA public TO app_user, app_system;--> statement-breakpoint
GRANT SELECT ON tenants, users TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT ON memberships, events, ticket_types, seats, orders, order_items,
  payments, tickets, check_ins, processed_stripe_events TO app_user;--> statement-breakpoint
GRANT DELETE ON ticket_types, seats TO app_user;--> statement-breakpoint
GRANT UPDATE (role, disabled_at) ON memberships TO app_user;--> statement-breakpoint
GRANT UPDATE (title, status, starts_at, ends_at) ON events TO app_user;--> statement-breakpoint
GRANT UPDATE (name, price_minor, capacity) ON ticket_types TO app_user;--> statement-breakpoint
GRANT UPDATE (ticket_type_id, section, row_label, seat_number) ON seats TO app_user;--> statement-breakpoint
GRANT UPDATE (status, failure_reason, stripe_checkout_session_id, confirmed_by_event_id) ON orders TO app_user;--> statement-breakpoint
GRANT UPDATE (released_at) ON order_items TO app_user;--> statement-breakpoint
GRANT UPDATE (status, refund_reason, stripe_refund_id) ON payments TO app_user;--> statement-breakpoint
GRANT UPDATE (status, qr_nonce, checked_in_at, emailed_at) ON tickets TO app_user;--> statement-breakpoint
GRANT UPDATE (workflow_run_id, dispatched_at, processed_at) ON processed_stripe_events TO app_user;--> statement-breakpoint
GRANT SELECT ON tenants, users, memberships TO app_system;--> statement-breakpoint
GRANT INSERT ON users TO app_system;--> statement-breakpoint

-- 3. Orders are confirmed by a stored Stripe event of the same tenant. --------
ALTER TABLE orders ADD CONSTRAINT orders_confirmed_by_event_fk
  FOREIGN KEY (tenant_id, confirmed_by_event_id)
  REFERENCES processed_stripe_events (tenant_id, stripe_event_id);--> statement-breakpoint

CREATE FUNCTION guard_order_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'orders must start as PENDING' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'PENDING' AND
     (NEW.status, NEW.confirmed_by_event_id, NEW.failure_reason)
       IS DISTINCT FROM (OLD.status, OLD.confirmed_by_event_id, OLD.failure_reason) THEN
    RAISE EXCEPTION 'order is already %, its outcome cannot change', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'PENDING' AND NEW.status = 'CONFIRMED' AND NOT EXISTS (
    SELECT 1 FROM processed_stripe_events e
    WHERE e.tenant_id = NEW.tenant_id
      AND e.stripe_event_id = NEW.confirmed_by_event_id
      AND e.order_id = NEW.id
      AND e.type IN ('checkout.session.completed', 'checkout.session.async_payment_succeeded')
  ) THEN
    RAISE EXCEPTION 'order can only be confirmed by a payment event for this order'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER guard_order_status BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION guard_order_status();--> statement-breakpoint

-- 4. Inventory. SECURITY DEFINER because app_user must not write `reserved`.
--    The owner may bypass RLS, so every statement filters by tenant_id itself.
CREATE FUNCTION hold_inventory() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_type ticket_types%ROWTYPE;
  v_seat_type uuid;
BEGIN
  IF NEW.released_at IS NOT NULL THEN
    RAISE EXCEPTION 'order item cannot start released' USING ERRCODE = 'check_violation';
  END IF;

  -- Missing rows are left to the foreign keys.
  SELECT * INTO v_order FROM orders
    WHERE tenant_id = NEW.tenant_id AND id = NEW.order_id FOR SHARE;
  IF FOUND AND (v_order.status <> 'PENDING' OR v_order.currency <> NEW.currency) THEN
    RAISE EXCEPTION 'order item needs a PENDING order in the same currency'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_type FROM ticket_types
    WHERE tenant_id = NEW.tenant_id AND event_id = NEW.event_id AND id = NEW.ticket_type_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF v_type.currency <> NEW.currency OR (v_type.admission = 'SEATED') <> (NEW.seat_id IS NOT NULL) THEN
    RAISE EXCEPTION 'order item does not match its ticket type' USING ERRCODE = 'check_violation';
  END IF;

  IF v_type.admission = 'SEATED' THEN
    SELECT ticket_type_id INTO v_seat_type FROM seats
      WHERE tenant_id = NEW.tenant_id AND event_id = NEW.event_id AND id = NEW.seat_id;
    IF FOUND AND v_seat_type <> NEW.ticket_type_id THEN
      RAISE EXCEPTION 'seat belongs to another ticket type' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    -- Fails on ticket_types_reserved_range when not enough places are left.
    UPDATE ticket_types SET reserved = reserved + NEW.quantity
      WHERE tenant_id = NEW.tenant_id AND event_id = NEW.event_id AND id = NEW.ticket_type_id;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER hold_inventory BEFORE INSERT ON order_items
  FOR EACH ROW EXECUTE FUNCTION hold_inventory();--> statement-breakpoint

CREATE FUNCTION release_inventory() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.released_at IS NOT NULL THEN
    RAISE EXCEPTION 'order item is already released' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM orders
             WHERE tenant_id = NEW.tenant_id AND id = NEW.order_id AND status = 'PENDING') THEN
    RAISE EXCEPTION 'a PENDING order keeps its inventory' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM tickets
             WHERE tenant_id = NEW.tenant_id AND order_item_id = NEW.id AND status = 'VALID') THEN
    RAISE EXCEPTION 'void the tickets before releasing the item' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.seat_id IS NULL THEN
    UPDATE ticket_types SET reserved = reserved - NEW.quantity
      WHERE tenant_id = NEW.tenant_id AND event_id = NEW.event_id AND id = NEW.ticket_type_id;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER release_inventory BEFORE UPDATE OF released_at ON order_items
  FOR EACH ROW WHEN (NEW.released_at IS DISTINCT FROM OLD.released_at)
  EXECUTE FUNCTION release_inventory();--> statement-breakpoint

CREATE FUNCTION release_failed_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_item uuid;
BEGIN
  -- Same lock order as checkout, to avoid deadlocks.
  FOR v_item IN
    SELECT id FROM order_items
    WHERE tenant_id = NEW.tenant_id AND order_id = NEW.id AND released_at IS NULL
    ORDER BY event_id, ticket_type_id, seat_id
  LOOP
    UPDATE order_items SET released_at = now() WHERE tenant_id = NEW.tenant_id AND id = v_item;
  END LOOP;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER release_failed_order AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (NEW.status = 'FAILED' AND OLD.status = 'PENDING')
  EXECUTE FUNCTION release_failed_order();--> statement-breakpoint

-- 5. Tickets exist only for paid, unreleased items. ---------------------------
CREATE FUNCTION guard_ticket() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_item order_items%ROWTYPE;
  v_order_status order_status;
BEGIN
  SELECT * INTO v_item FROM order_items
    WHERE tenant_id = NEW.tenant_id AND id = NEW.order_item_id FOR SHARE;
  IF NOT FOUND THEN
    RETURN NEW; -- Rejected by the foreign key or row level security.
  END IF;
  SELECT status INTO v_order_status FROM orders
    WHERE tenant_id = NEW.tenant_id AND id = v_item.order_id;
  IF v_order_status <> 'CONFIRMED' OR v_item.released_at IS NOT NULL THEN
    RAISE EXCEPTION 'tickets need a CONFIRMED order' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.event_id <> v_item.event_id OR NEW.unit_index > v_item.quantity THEN
    RAISE EXCEPTION 'ticket does not match its order item' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER guard_ticket BEFORE INSERT ON tickets
  FOR EACH ROW EXECUTE FUNCTION guard_ticket();
