CREATE TABLE ranked_players (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  creation_bucket TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_run_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX ranked_players_creation ON ranked_players(creation_bucket, created_at);
--> statement-breakpoint
CREATE TABLE ranked_runs (
  id TEXT PRIMARY KEY NOT NULL,
  player_id TEXT NOT NULL REFERENCES ranked_players(id),
  nickname TEXT NOT NULL,
  ruleset TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  wave INTEGER NOT NULL DEFAULT 0,
  total_kills INTEGER NOT NULL DEFAULT 0,
  campaign_kills INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  min_seconds REAL NOT NULL DEFAULT 0,
  sequence INTEGER NOT NULL DEFAULT 0,
  last_payload TEXT,
  assisted INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX ranked_runs_leaderboard ON ranked_runs(ruleset, difficulty, assisted, wave DESC, score DESC, updated_at);
--> statement-breakpoint
CREATE INDEX ranked_runs_player ON ranked_runs(player_id, ruleset, difficulty);
