SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='orders' AND column_name='paid_at'), 'ALTER TABLE orders ADD COLUMN paid_at BIGINT UNSIGNED NULL', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='inventory' AND column_name='payment_review_hold'), 'ALTER TABLE inventory ADD COLUMN payment_review_hold BOOLEAN NOT NULL DEFAULT FALSE', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='orders' AND constraint_name='orders_chk_1'), 'ALTER TABLE orders DROP CHECK orders_chk_1', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='orders' AND constraint_name='orders_chk_2'), 'ALTER TABLE orders DROP CHECK orders_chk_2', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='orders' AND constraint_name='orders_payment_method_check'), 'ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IN (''CASH'',''VNPAY''))', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='orders' AND constraint_name='orders_payment_status_check'), 'ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN (''PENDING'',''PAID'',''EXPIRED'',''REVIEW_REQUIRED''))', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='order_lifecycle' AND column_name='paid_at'), 'UPDATE orders o JOIN order_lifecycle l ON l.order_id=o.id SET o.paid_at=l.paid_at, o.payment_status=''PAID'' WHERE o.payment_method=''CASH'' AND l.paid_at IS NOT NULL AND o.paid_at IS NULL', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='order_lifecycle' AND constraint_name='order_lifecycle_chk_2'), 'ALTER TABLE order_lifecycle DROP CHECK order_lifecycle_chk_2', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='order_lifecycle' AND column_name='paid_at'), 'ALTER TABLE order_lifecycle DROP COLUMN paid_at', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='order_lifecycle' AND column_name='updated_source'), 'ALTER TABLE order_lifecycle ADD COLUMN updated_source VARCHAR(16) NOT NULL DEFAULT ''USER''', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='order_lifecycle' AND column_name='updated_by' AND is_nullable='NO'), 'ALTER TABLE order_lifecycle MODIFY updated_by VARCHAR(191) NULL', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='order_lifecycle' AND constraint_name='order_lifecycle_source_check'), 'ALTER TABLE order_lifecycle ADD CONSTRAINT order_lifecycle_source_check CHECK ((updated_source=''USER'' AND updated_by IS NOT NULL) OR (updated_source=''SYSTEM'' AND updated_by IS NULL))', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
CREATE TABLE IF NOT EXISTS payment_attempts (
 id VARCHAR(191) PRIMARY KEY, order_id VARCHAR(191) NOT NULL, provider VARCHAR(16) NOT NULL,
 txn_ref VARCHAR(100) NOT NULL, amount BIGINT UNSIGNED NOT NULL, status VARCHAR(16) NOT NULL,
 payment_url TEXT NOT NULL, created_at BIGINT UNSIGNED NOT NULL, expires_at BIGINT UNSIGNED NOT NULL,
 paid_at BIGINT UNSIGNED NULL, updated_at BIGINT UNSIGNED NOT NULL,
 response_code VARCHAR(16) NULL, transaction_status VARCHAR(16) NULL, transaction_no VARCHAR(32) NULL,
 bank_code VARCHAR(32) NULL, card_type VARCHAR(32) NULL, pay_date VARCHAR(14) NULL,
 reconcile_lease_until BIGINT UNSIGNED NULL, reconcile_attempts INT UNSIGNED NOT NULL DEFAULT 0,
 CONSTRAINT payment_attempts_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT,
 CONSTRAINT payment_attempts_provider_check CHECK (provider='VNPAY'),
 CONSTRAINT payment_attempts_status_check CHECK (status IN ('PENDING','PAID','EXPIRED','REVIEW_REQUIRED')),
 UNIQUE KEY payment_attempts_order (order_id), UNIQUE KEY payment_attempts_txn_ref (txn_ref),
 UNIQUE KEY payment_attempts_provider_transaction (provider, transaction_no), KEY payment_attempts_due (status, expires_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='payment_attempts' AND column_name='review_resolved_at'), 'ALTER TABLE payment_attempts ADD COLUMN review_resolved_at BIGINT UNSIGNED NULL, ADD COLUMN review_transaction_no VARCHAR(32) NULL', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
SET @vnpay_migration_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='payment_attempts' AND column_name='review_resolved_by'), 'ALTER TABLE payment_attempts ADD COLUMN review_resolved_by VARCHAR(64) NULL, ADD COLUMN review_resolution_ref VARCHAR(100) NULL', 'SELECT 1');
PREPARE vnpay_migration FROM @vnpay_migration_sql;
EXECUTE vnpay_migration;
DEALLOCATE PREPARE vnpay_migration;
