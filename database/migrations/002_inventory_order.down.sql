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

SET @forme_inventory_order_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'inventory_colors' AND column_name = 'position'),
  'ALTER TABLE inventory_colors DROP COLUMN position',
  'SELECT 1'
);
PREPARE forme_inventory_order FROM @forme_inventory_order_sql;
EXECUTE forme_inventory_order;
DEALLOCATE PREPARE forme_inventory_order;
SET @forme_inventory_order_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'inventory' AND column_name = 'sort_order'),
  'ALTER TABLE inventory DROP COLUMN sort_order',
  'SELECT 1'
);
PREPARE forme_inventory_order FROM @forme_inventory_order_sql;
EXECUTE forme_inventory_order;
DEALLOCATE PREPARE forme_inventory_order;
