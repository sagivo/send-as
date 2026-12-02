-- For databases created before addresses.remove_at existed (schema.sql already has it for new ones):
--   wrangler d1 execute send-as-hosted --remote --file migrations/0001_address_remove_at.sql
ALTER TABLE addresses ADD COLUMN remove_at INTEGER;
