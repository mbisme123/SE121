SET @forme_inventory_order_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'inventory' AND column_name = 'sort_order'),
  'SELECT 1',
  'ALTER TABLE inventory ADD COLUMN sort_order BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE'
);
PREPARE forme_inventory_order FROM @forme_inventory_order_sql;
EXECUTE forme_inventory_order;
DEALLOCATE PREPARE forme_inventory_order;

SET @forme_inventory_order_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'inventory_colors' AND column_name = 'position'),
  'SELECT 1',
  'ALTER TABLE inventory_colors ADD COLUMN position INT UNSIGNED NULL'
);
PREPARE forme_inventory_order FROM @forme_inventory_order_sql;
EXECUTE forme_inventory_order;
DEALLOCATE PREPARE forme_inventory_order;
UPDATE inventory_colors c
JOIN (SELECT id, ROW_NUMBER() OVER (PARTITION BY inventory_id ORDER BY id) - 1 AS color_position FROM inventory_colors) ordered ON ordered.id = c.id
SET c.position = ordered.color_position WHERE c.position IS NULL;
SET @forme_inventory_order_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'inventory_colors' AND column_name = 'position' AND is_nullable = 'YES'),
  'ALTER TABLE inventory_colors MODIFY COLUMN position INT UNSIGNED NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE forme_inventory_order FROM @forme_inventory_order_sql;
EXECUTE forme_inventory_order;
DEALLOCATE PREPARE forme_inventory_order;
