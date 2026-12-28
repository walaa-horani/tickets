-- Rules that Drizzle cannot express for check-in: privileges and a trigger.
GRANT UPDATE (checked_in_at, checked_in_by) ON tickets TO app_user;--> statement-breakpoint

-- Replaces the function from 0002_guards. New: a ticket is issued unused, only a VALID one can be
-- checked in, and a check-in is final. A ticket that was checked in can still be voided.
CREATE OR REPLACE FUNCTION guard_ticket() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_item order_items%ROWTYPE;
  v_order_status order_status;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'VOID' AND NEW.status <> 'VOID' THEN
      RAISE EXCEPTION 'a VOID ticket cannot become valid again' USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.checked_in_at, NEW.checked_in_by) IS DISTINCT FROM (OLD.checked_in_at, OLD.checked_in_by) THEN
      IF OLD.checked_in_at IS NOT NULL THEN
        RAISE EXCEPTION 'a check-in cannot be changed or undone' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.status <> 'VALID' THEN
        RAISE EXCEPTION 'only a VALID ticket can be checked in' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.checked_in_at IS NOT NULL THEN
    RAISE EXCEPTION 'tickets must be issued unused' USING ERRCODE = 'check_violation';
  END IF;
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
$$;
