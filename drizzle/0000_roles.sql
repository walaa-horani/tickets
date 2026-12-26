-- Runtime roles. They cannot log in until a password is set outside migrations:
--   ALTER ROLE app_user LOGIN PASSWORD '...';
-- Create them here, not in the Neon console: console roles can bypass row level security.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_system') THEN
    CREATE ROLE app_system NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
