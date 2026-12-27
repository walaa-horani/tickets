-- Sign-up, and the few questions that must be answered before the tenant is known.
-- SECURITY DEFINER: app_user can neither create tenants nor look across them. Each function answers
-- one narrow question, and everything else still goes through row level security.

-- Buyers belong to the platform, not to a company. Same ID as BUYERS_TENANT_ID in src/db/directory.ts.
INSERT INTO tenants (tenant_id, slug, name)
VALUES ('00000000-0000-7000-8000-00000000b0e5', 'ticket-buyers', 'Ticket buyers')
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- One account per email on the whole platform. The lock makes two simultaneous sign-ups take turns.
CREATE FUNCTION claim_email(p_email text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('signup:' || p_email, 0));
  RETURN NOT EXISTS (SELECT 1 FROM users WHERE email = p_email);
END
$$;--> statement-breakpoint

-- Creates a company with its owner. No row when the email is taken.
CREATE FUNCTION sign_up_organizer(p_company text, p_slug text, p_name text, p_email text, p_password_hash text)
RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_tenant uuid;
  v_user uuid;
BEGIN
  IF NOT claim_email(p_email) THEN
    RETURN;
  END IF;
  -- 250 basis points: the platform keeps 2.5% of each order.
  INSERT INTO tenants (slug, name, platform_fee_bps) VALUES (p_slug, p_company, 250) RETURNING tenants.tenant_id INTO v_tenant;
  INSERT INTO users (tenant_id, email, name, role) VALUES (v_tenant, p_email, p_name, 'OWNER') RETURNING users.id INTO v_user;
  INSERT INTO user_passwords (tenant_id, user_id, password_hash) VALUES (v_tenant, v_user, p_password_hash);
  RETURN QUERY SELECT v_tenant, v_user;
END
$$;--> statement-breakpoint

-- Creates a buyer. Always a CUSTOMER of the platform's own tenant. No row when the email is taken.
CREATE FUNCTION sign_up_buyer(p_name text, p_email text, p_password_hash text)
RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_tenant constant uuid := '00000000-0000-7000-8000-00000000b0e5';
  v_user uuid;
BEGIN
  IF NOT claim_email(p_email) THEN
    RETURN;
  END IF;
  INSERT INTO users (tenant_id, email, name, role) VALUES (v_tenant, p_email, p_name, 'CUSTOMER') RETURNING users.id INTO v_user;
  INSERT INTO user_passwords (tenant_id, user_id, password_hash) VALUES (v_tenant, v_user, p_password_hash);
  RETURN QUERY SELECT v_tenant, v_user;
END
$$;--> statement-breakpoint

-- The active accounts with this email. Accounts made before sign-up existed may share one.
CREATE FUNCTION find_login(p_email text)
RETURNS TABLE (tenant_id uuid, user_id uuid, role user_role, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.tenant_id, u.id, u.role, p.password_hash
  FROM users u JOIN user_passwords p ON p.tenant_id = u.tenant_id AND p.user_id = u.id
  WHERE u.email = p_email AND u.disabled_at IS NULL
$$;--> statement-breakpoint

-- Companies with something on sale, soonest event first. Public: the booking page shows the same.
CREATE FUNCTION public_companies(p_limit integer)
RETURNS TABLE (tenant_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT t.tenant_id, t.name
  FROM tenants t JOIN events e ON e.tenant_id = t.tenant_id
  WHERE e.status = 'PUBLISHED' AND e.ends_at > now()
  GROUP BY t.tenant_id
  ORDER BY min(e.starts_at), t.tenant_id
  LIMIT p_limit
$$;--> statement-breakpoint

-- Which company an ID from a public link belongs to. Reveals nothing else about it.
CREATE FUNCTION event_owner(p_event_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT tenant_id FROM events WHERE id = p_event_id
$$;--> statement-breakpoint
CREATE FUNCTION order_owner(p_order_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT tenant_id FROM orders WHERE id = p_order_id
$$;--> statement-breakpoint

-- The companies where one account bought something.
CREATE FUNCTION buyer_companies(p_tenant_id uuid, p_user_id uuid)
RETURNS TABLE (tenant_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT t.tenant_id, t.name FROM tenants t
  WHERE EXISTS (
    SELECT 1 FROM orders o
    WHERE o.buyer_account_tenant_id = p_tenant_id AND o.buyer_account_user_id = p_user_id AND o.tenant_id = t.tenant_id
  )
$$;--> statement-breakpoint

-- PostgreSQL lets everyone run new functions by default. claim_email is internal, so nobody gets it.
REVOKE ALL ON FUNCTION claim_email(text), sign_up_organizer(text, text, text, text, text), sign_up_buyer(text, text, text),
  find_login(text), public_companies(integer), event_owner(uuid), order_owner(uuid), buyer_companies(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION sign_up_organizer(text, text, text, text, text), sign_up_buyer(text, text, text),
  find_login(text), public_companies(integer), event_owner(uuid), order_owner(uuid), buyer_companies(uuid, uuid) TO app_user;
