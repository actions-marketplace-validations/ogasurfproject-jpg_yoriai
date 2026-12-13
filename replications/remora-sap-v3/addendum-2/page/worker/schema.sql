CREATE TABLE IF NOT EXISTS readers (reader_id TEXT NOT NULL PRIMARY KEY, sheet TEXT NOT NULL, link TEXT NOT NULL, kind TEXT NOT NULL, pid_hash TEXT NOT NULL DEFAULT '', secret_hash TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, tie TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS readers_link_pid ON readers (link, pid_hash);
CREATE TABLE IF NOT EXISTS answers (reader_id TEXT NOT NULL, row TEXT NOT NULL, answer TEXT NOT NULL, first_at INTEGER NOT NULL, at INTEGER NOT NULL, changes INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (reader_id, row));
