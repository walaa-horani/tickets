-- Rules that Drizzle cannot express for the sign-in tables: forced RLS and privileges.
ALTER TABLE user_passwords FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- The app only checks passwords. Grant writes together with sign-up or password reset.
GRANT SELECT ON user_passwords TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON sessions TO app_user;
