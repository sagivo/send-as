-- For databases created before addresses.archived_at existed (schema.sql already has it for new ones):
--   wrangler d1 execute send-as-hosted --remote --file migrations/0002_address_archived_at.sql
ALTER TABLE addresses ADD COLUMN archived_at INTEGER;
