-- Legacy users created before migration 007 did not track whether they originated from Google OAuth or password registration
-- Existing rows default to password_login_enabled = 1 so existing password customers are never locked out
-- New Google-only signups explicitly insert password_login_enabled = 0, while linked password + Google accounts retain 1
SET @add_password_login_enabled_sql = IF(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'users'
      AND column_name = 'password_login_enabled'
  ),
  'SELECT 1',
  'ALTER TABLE users ADD COLUMN password_login_enabled TINYINT(1) NOT NULL DEFAULT 1'
);
PREPARE add_password_login_enabled_stmt FROM @add_password_login_enabled_sql;
EXECUTE add_password_login_enabled_stmt;
DEALLOCATE PREPARE add_password_login_enabled_stmt;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  used_at BIGINT UNSIGNED NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  CONSTRAINT password_reset_tokens_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX password_reset_tokens_user (user_id, created_at),
  INDEX password_reset_tokens_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS password_reset_attempts (
  scope_key VARCHAR(96) PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL,
  window_started_at BIGINT UNSIGNED NOT NULL,
  last_attempt_at BIGINT UNSIGNED NOT NULL,
  blocked_until BIGINT UNSIGNED NOT NULL DEFAULT 0,
  INDEX password_reset_attempts_window (window_started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
