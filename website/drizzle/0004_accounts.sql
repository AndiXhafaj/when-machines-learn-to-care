ALTER TABLE care_members ADD COLUMN username TEXT COLLATE NOCASE;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN passhash TEXT;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN signup INTEGER;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN last_login INTEGER;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN epoch INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN code_hash TEXT;
--> statement-breakpoint
ALTER TABLE care_members ADD COLUMN code_until INTEGER;
--> statement-breakpoint
CREATE UNIQUE INDEX care_username ON care_members(username);
--> statement-breakpoint
CREATE UNIQUE INDEX care_single_owner ON care_members(is_admin) WHERE is_admin=1;
--> statement-breakpoint
CREATE UNIQUE INDEX care_codes ON care_members(code_hash);
--> statement-breakpoint
CREATE TABLE care_sessions (token TEXT PRIMARY KEY, member INTEGER NOT NULL REFERENCES care_members(id) ON DELETE CASCADE, epoch INTEGER NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX care_expiry ON care_sessions(expires);
--> statement-breakpoint
CREATE TABLE care_limits (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
