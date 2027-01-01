-- All tables are prefixed tg_ so they cannot collide with tables from earlier versions.
CREATE TABLE IF NOT EXISTS tg_users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('tree', 'client')),
  email TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  zip TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  radius_miles INTEGER NOT NULL DEFAULT 30,
  avatar_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tg_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tg_rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- One row per Payhip sale of the $10 post product.
CREATE TABLE IF NOT EXISTS tg_payments (
  sale_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  credits INTEGER NOT NULL,
  refunded INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_payments_email ON tg_payments(email);

CREATE TABLE IF NOT EXISTS tg_subscriptions (
  subscription_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'canceled')),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_subscriptions_email ON tg_subscriptions(email);

CREATE TABLE IF NOT EXISTS tg_jobs (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'hired', 'closed')),
  title TEXT NOT NULL,
  services TEXT NOT NULL,
  description TEXT NOT NULL,
  budget_min INTEGER NOT NULL,
  budget_max INTEGER NOT NULL,
  haul_away INTEGER NOT NULL,
  tree_count INTEGER NOT NULL,
  tree_height TEXT NOT NULL,
  hazards TEXT NOT NULL,
  access_notes TEXT NOT NULL,
  urgency TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  zip TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  phone TEXT NOT NULL,
  contact_pref TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  published_at INTEGER
);
CREATE INDEX IF NOT EXISTS tg_jobs_client ON tg_jobs(client_id, created_at);
CREATE INDEX IF NOT EXISTS tg_jobs_open ON tg_jobs(status, lat);

-- Tree guys who received a lead (never more than 10 per job).
CREATE TABLE IF NOT EXISTS tg_recipients (
  job_id TEXT NOT NULL REFERENCES tg_jobs(id) ON DELETE CASCADE,
  tree_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (job_id, tree_id)
);
CREATE INDEX IF NOT EXISTS tg_recipients_tree ON tg_recipients(tree_id);

CREATE TABLE IF NOT EXISTS tg_bids (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES tg_jobs(id) ON DELETE CASCADE,
  tree_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at INTEGER NOT NULL,
  UNIQUE (job_id, tree_id)
);

CREATE TABLE IF NOT EXISTS tg_posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_posts_created ON tg_posts(created_at);

CREATE TABLE IF NOT EXISTS tg_photos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL,
  job_id TEXT REFERENCES tg_jobs(id) ON DELETE CASCADE,
  post_id TEXT REFERENCES tg_posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_photos_job ON tg_photos(job_id);
CREATE INDEX IF NOT EXISTS tg_photos_post ON tg_photos(post_id);

CREATE TABLE IF NOT EXISTS tg_likes (
  post_id TEXT NOT NULL REFERENCES tg_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS tg_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES tg_posts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_comments_post ON tg_comments(post_id, created_at);

-- user_a < user_b, so each pair has at most one row.
CREATE TABLE IF NOT EXISTS tg_friends (
  user_a TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES tg_users(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  PRIMARY KEY (user_a, user_b)
);
