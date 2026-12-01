-- Accounts, domains and subscriptions. No message content, ever.
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS domains (
  domain TEXT PRIMARY KEY, user_id TEXT NOT NULL, resend_id TEXT NOT NULL, status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS domains_user ON domains (user_id);
-- Distinct addresses a user has sent as: the billing quantity.
CREATE TABLE IF NOT EXISTS addresses (user_id TEXT NOT NULL, email TEXT NOT NULL, PRIMARY KEY (user_id, email));
CREATE TABLE IF NOT EXISTS subscriptions (
  user_id TEXT PRIMARY KEY, customer TEXT, subscription TEXT, quantity INTEGER NOT NULL, status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (user_id TEXT NOT NULL, day TEXT NOT NULL, sends INTEGER NOT NULL, PRIMARY KEY (user_id, day));
