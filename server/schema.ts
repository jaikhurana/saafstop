// SQLite schema. Times are integers in ms since epoch on the DEMO clock unless
// the column says real_. Booleans are 0/1 integers.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corridors (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  highway       TEXT NOT NULL,
  from_name     TEXT NOT NULL,
  to_name       TEXT NOT NULL,
  length_km     REAL NOT NULL,
  avg_speed_kmh REAL NOT NULL,
  waypoints     TEXT NOT NULL,
  sort          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stops (
  id                  TEXT PRIMARY KEY,
  corridor_id         TEXT NOT NULL,
  name                TEXT NOT NULL,
  kind                TEXT NOT NULL,
  food_type           TEXT NOT NULL,
  landmark            TEXT NOT NULL,
  km                  REAL NOT NULL,
  lat                 REAL NOT NULL,
  lng                 REAL NOT NULL,
  side                TEXT NOT NULL DEFAULT 'both',
  toilet_type         TEXT NOT NULL,
  listed_access       TEXT NOT NULL,
  paid_fee            INTEGER,
  has_attendant       INTEGER NOT NULL DEFAULT 0,
  has_womens_washroom INTEGER NOT NULL DEFAULT 0,
  women_safe_verified INTEGER NOT NULL DEFAULT 0,
  reaudit_open        INTEGER NOT NULL DEFAULT 0,
  owner_user_id       TEXT,
  open_hours          TEXT NOT NULL DEFAULT '24 hours'
);
CREATE INDEX IF NOT EXISTS stops_corridor ON stops(corridor_id, km);

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  name        TEXT,
  phone       TEXT UNIQUE,
  verified    INTEGER NOT NULL DEFAULT 0,
  trust       REAL NOT NULL DEFAULT 1.0,
  persona     TEXT,
  prefs       TEXT,
  merged_into TEXT,
  created_at  INTEGER NOT NULL,
  is_seed     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS trips (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,
  corridor_id    TEXT NOT NULL,
  direction      TEXT NOT NULL,
  party_type     TEXT NOT NULL,
  women_safety   INTEGER NOT NULL DEFAULT 0,
  filter         TEXT NOT NULL,
  position_km    REAL NOT NULL,
  picked_stop_id TEXT,
  status         TEXT NOT NULL DEFAULT 'active',
  started_at     INTEGER NOT NULL,
  ended_at       INTEGER
);
CREATE INDEX IF NOT EXISTS trips_user ON trips(user_id, status);

CREATE TABLE IF NOT EXISTS visits (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  trip_id    TEXT NOT NULL,
  stop_id    TEXT NOT NULL,
  arrived_at INTEGER NOT NULL,
  left_at    INTEGER,
  was_picked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS visits_user ON visits(user_id, stop_id);

CREATE TABLE IF NOT EXISTS picks (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL,
  trip_id           TEXT NOT NULL,
  stop_id           TEXT NOT NULL,
  picked_at         INTEGER NOT NULL,
  rank              INTEGER,
  shown_overall     REAL,
  shown_confidence  TEXT,
  last_checked_at   INTEGER,
  fresh             INTEGER NOT NULL DEFAULT 0,
  time_to_choose_ms INTEGER,
  reached_at        INTEGER
);

CREATE TABLE IF NOT EXISTS checkins (
  id             TEXT PRIMARY KEY,
  stop_id        TEXT NOT NULL,
  user_id        TEXT NOT NULL,
  trip_id        TEXT,
  visit_id       TEXT,
  created_at     INTEGER NOT NULL,
  synced_at      INTEGER,
  water          REAL NOT NULL,
  lock           REAL NOT NULL,
  light          REAL NOT NULL,
  clean          REAL NOT NULL,
  access         TEXT NOT NULL,
  went_alone     INTEGER,
  mismatch       INTEGER NOT NULL DEFAULT 0,
  mismatch_attrs TEXT,
  trust_outcome  TEXT,
  flagged        INTEGER NOT NULL DEFAULT 0,
  flag_reason    TEXT,
  hidden         INTEGER NOT NULL DEFAULT 0,
  queued         INTEGER NOT NULL DEFAULT 0,
  idem_key       TEXT UNIQUE,
  is_seed        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS checkins_stop ON checkins(stop_id, created_at);
CREATE INDEX IF NOT EXISTS checkins_user ON checkins(user_id, stop_id, created_at);

CREATE TABLE IF NOT EXISTS reaudits (
  id          TEXT PRIMARY KEY,
  stop_id     TEXT NOT NULL,
  checkin_id  TEXT,
  reason      TEXT NOT NULL,
  opened_at   INTEGER NOT NULL,
  resolved_at INTEGER,
  outcome     TEXT
);

CREATE TABLE IF NOT EXISTS claims (
  id         TEXT PRIMARY KEY,
  stop_id    TEXT NOT NULL,
  user_id    TEXT,
  owner_name TEXT NOT NULL,
  phone      TEXT NOT NULL,
  role       TEXT NOT NULL,
  note       TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_trips (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  corridor_id  TEXT NOT NULL,
  direction    TEXT NOT NULL,
  party_type   TEXT NOT NULL,
  women_safety INTEGER NOT NULL DEFAULT 0,
  label        TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_requests (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  phone       TEXT NOT NULL,
  code        TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  verified_at INTEGER
);

CREATE TABLE IF NOT EXISTS events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL,
  user_id TEXT,
  trip_id TEXT,
  stop_id TEXT,
  props   TEXT NOT NULL DEFAULT '{}',
  ts      INTEGER NOT NULL,
  real_ts INTEGER NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_name ON events(name, ts);
CREATE INDEX IF NOT EXISTS events_trip ON events(trip_id, id);
`;
