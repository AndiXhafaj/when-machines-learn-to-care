CREATE TABLE social_profiles (
 id INTEGER PRIMARY KEY, account TEXT NOT NULL UNIQUE, nickname TEXT NOT NULL,
 photo TEXT NOT NULL, invite TEXT NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE social_links (
 id TEXT PRIMARY KEY NOT NULL,
 sender INTEGER NOT NULL REFERENCES social_profiles(id) ON DELETE CASCADE,
 recipient INTEGER NOT NULL REFERENCES social_profiles(id) ON DELETE CASCADE,
 accepted INTEGER NOT NULL DEFAULT 0, CHECK(sender<>recipient)
);
--> statement-breakpoint
CREATE UNIQUE INDEX social_pair ON social_links(min(sender,recipient),max(sender,recipient));
--> statement-breakpoint
CREATE INDEX social_inbox ON social_links(recipient);
--> statement-breakpoint
CREATE INDEX social_outbox ON social_links(sender);
--> statement-breakpoint
CREATE TABLE social_messages (
 id INTEGER PRIMARY KEY, link TEXT NOT NULL REFERENCES social_links(id) ON DELETE CASCADE,
 author INTEGER NOT NULL, body TEXT NOT NULL, sent INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX social_thread ON social_messages(link,id);
