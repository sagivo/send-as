-- Admin dashboard: the user list is newest-first and signup stats count by date.
CREATE INDEX IF NOT EXISTS `user_created_at_idx` ON `user` (`created_at`);
