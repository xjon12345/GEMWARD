CREATE TABLE ranking_audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  run_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status INTEGER NOT NULL,
  wave INTEGER,
  current_wave INTEGER,
  sequence INTEGER,
  kills INTEGER,
  score INTEGER,
  reason TEXT NOT NULL DEFAULT '',
  client_meta TEXT,
  dedupe TEXT NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE INDEX ranking_audit_run ON ranking_audit_events(run_id, id DESC);
--> statement-breakpoint
CREATE INDEX ranking_audit_kind ON ranking_audit_events(kind, run_id);
