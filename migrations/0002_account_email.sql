ALTER TABLE portal_users ADD COLUMN verified_at TEXT;

CREATE TABLE portal_email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  expires_at INTEGER NOT NULL
);
CREATE INDEX portal_email_tokens_user ON portal_email_tokens(user_id, purpose);
