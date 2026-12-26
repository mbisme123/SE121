DROP TABLE IF EXISTS payment_review_resolution_events;
DROP TABLE IF EXISTS payment_reconcile_runs;
SET @drop_vnpay_ops_sql = IF(
  EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = DATABASE()
      AND table_name = 'payment_attempts'
      AND constraint_name = 'payment_review_resolution_check'
  ),
  'ALTER TABLE payment_attempts DROP CHECK payment_review_resolution_check',
  'SELECT 1'
);
PREPARE drop_vnpay_ops_stmt FROM @drop_vnpay_ops_sql;
EXECUTE drop_vnpay_ops_stmt;
DEALLOCATE PREPARE drop_vnpay_ops_stmt;
SET @drop_vnpay_ops_sql = IF(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'payment_attempts'
      AND column_name = 'review_resolution_kind'
  ),
  'ALTER TABLE payment_attempts DROP COLUMN review_resolution_kind',
  'SELECT 1'
);
PREPARE drop_vnpay_ops_stmt FROM @drop_vnpay_ops_sql;
EXECUTE drop_vnpay_ops_stmt;
DEALLOCATE PREPARE drop_vnpay_ops_stmt;
SET @drop_vnpay_ops_sql = IF(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'payment_attempts'
      AND column_name = 'review_resolved_by'
      AND character_maximum_length > 64
  ) AND NOT EXISTS (
    SELECT 1 FROM payment_attempts WHERE CHAR_LENGTH(review_resolved_by) > 64
  ),
  'ALTER TABLE payment_attempts MODIFY review_resolved_by VARCHAR(64) NULL',
  'SELECT 1'
);
PREPARE drop_vnpay_ops_stmt FROM @drop_vnpay_ops_sql;
EXECUTE drop_vnpay_ops_stmt;
DEALLOCATE PREPARE drop_vnpay_ops_stmt;
