CREATE TABLE care_members (
 id INTEGER PRIMARY KEY, identity TEXT UNIQUE NOT NULL, email TEXT NOT NULL,
 first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE care_shares (
 member INTEGER NOT NULL REFERENCES care_members(id) ON DELETE CASCADE,
 digest TEXT NOT NULL, created INTEGER NOT NULL, summary TEXT NOT NULL,
 PRIMARY KEY(member,digest)
);
--> statement-breakpoint
CREATE TABLE care_unlock (
 owner TEXT PRIMARY KEY, attempts INTEGER NOT NULL, since INTEGER NOT NULL,
 token TEXT, expires INTEGER
);
