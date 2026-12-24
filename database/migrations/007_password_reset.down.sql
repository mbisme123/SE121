SET @forme_down_guard = IF(
  DATABASE() REGEXP '_test$'
    AND COALESCE(@FORME_ALLOW_TEST_DOWN, 0) = 1
    AND COALESCE(@FORME_TEST_DATABASE, '') = DATABASE(),
  'SELECT 1',
  'SELECT * FROM forme_down_migration_requires_test_database'
);
PREPARE forme_down_guard FROM @forme_down_guard;
EXECUTE forme_down_guard;
DEALLOCATE PREPARE forme_down_guard;

DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS password_reset_attempts;

SET @drop_password_login_enabled_sql = IF(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'users'
      AND column_name = 'password_login_enabled'
  ),
  'ALTER TABLE users DROP COLUMN password_login_enabled',
  'SELECT 1'
);
PREPARE drop_password_login_enabled_stmt FROM @drop_password_login_enabled_sql;
EXECUTE drop_password_login_enabled_stmt;
DEALLOCATE PREPARE drop_password_login_enabled_stmt;
