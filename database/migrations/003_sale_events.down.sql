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

DROP TABLE IF EXISTS sale_event_products;
DROP TABLE IF EXISTS sale_events;
