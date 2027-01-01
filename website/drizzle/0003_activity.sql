CREATE TABLE care_activity (
 day INTEGER NOT NULL,
 member INTEGER NOT NULL REFERENCES care_members(id) ON DELETE CASCADE,
 PRIMARY KEY(day,member)
);
--> statement-breakpoint
CREATE TABLE care_counters (
 event TEXT PRIMARY KEY NOT NULL,
 started_day INTEGER NOT NULL,
 total INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX care_first_visit ON care_members(first_seen);
--> statement-breakpoint
CREATE INDEX care_last_visit ON care_members(last_seen);
