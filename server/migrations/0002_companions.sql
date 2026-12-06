CREATE TABLE pet_profiles (
 player_id TEXT PRIMARY KEY REFERENCES ranked_players(id),
 state TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE pet_claims (
 run_id TEXT PRIMARY KEY REFERENCES ranked_runs(id),
 player_id TEXT NOT NULL REFERENCES ranked_players(id),
 nonce TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE pet_operations (
 player_id TEXT NOT NULL,
 operation_id TEXT NOT NULL,
 result TEXT NOT NULL,
 PRIMARY KEY (player_id, operation_id)
);
