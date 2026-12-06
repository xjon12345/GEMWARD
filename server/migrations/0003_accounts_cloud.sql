CREATE TABLE player_accounts (
 player_id TEXT PRIMARY KEY NOT NULL REFERENCES ranked_players(id),
 login_id TEXT NOT NULL UNIQUE,
 password_salt TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 session_hash TEXT UNIQUE,
 session_expires INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE account_attempts (
 bucket TEXT PRIMARY KEY NOT NULL,
 count INTEGER NOT NULL,
 reset_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE cloud_runs (
 run_id TEXT PRIMARY KEY NOT NULL REFERENCES ranked_runs(id),
 player_id TEXT NOT NULL REFERENCES ranked_players(id),
 snapshot TEXT,
 revision INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX cloud_runs_player ON cloud_runs(player_id,updated_at);
