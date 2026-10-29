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

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS order_lifecycle;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS inventory_color_sizes;
DROP TABLE IF EXISTS inventory_colors;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS login_attempts;
DROP TABLE IF EXISTS admin_profiles;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS = 1;
