SET @operations_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='payment_attempts' AND column_name='review_resolution_kind'), 'ALTER TABLE payment_attempts ADD COLUMN review_resolution_kind VARCHAR(32) NULL', 'SELECT 1');
PREPARE operations_stmt FROM @operations_sql;
EXECUTE operations_stmt;
DEALLOCATE PREPARE operations_stmt;
SET @operations_sql = IF(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='payment_attempts' AND column_name='review_resolved_by' AND character_maximum_length < 191), 'ALTER TABLE payment_attempts MODIFY review_resolved_by VARCHAR(191) NULL', 'SELECT 1');
PREPARE operations_stmt FROM @operations_sql;
EXECUTE operations_stmt;
DEALLOCATE PREPARE operations_stmt;
UPDATE payment_attempts SET review_resolution_kind='LEGACY_MANUAL_REVIEW' WHERE review_resolved_at IS NOT NULL AND review_resolution_kind IS NULL;
SET @operations_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='payment_attempts' AND constraint_name='payment_review_resolution_check'), 'ALTER TABLE payment_attempts ADD CONSTRAINT payment_review_resolution_check CHECK ((review_resolved_at IS NULL AND review_resolved_by IS NULL AND review_resolution_ref IS NULL AND review_resolution_kind IS NULL) OR (review_resolved_at IS NOT NULL AND review_resolved_by IS NOT NULL AND review_resolution_ref IS NOT NULL AND review_resolution_kind IS NOT NULL AND review_resolution_kind IN (''NO_CHARGE_CONFIRMED'',''SANDBOX_REFUND_RECORDED'',''LEGACY_MANUAL_REVIEW'') AND review_resolution_ref REGEXP ''^[A-Za-z0-9_-]{1,100}$''))', 'SELECT 1');
PREPARE operations_stmt FROM @operations_sql;
EXECUTE operations_stmt;
DEALLOCATE PREPARE operations_stmt;
CREATE TABLE IF NOT EXISTS payment_reconcile_runs (
 id VARCHAR(191) PRIMARY KEY,
 trigger_source VARCHAR(16) NOT NULL,
 started_at BIGINT UNSIGNED NOT NULL,
 finished_at BIGINT UNSIGNED NULL,
 status VARCHAR(16) NOT NULL,
 paid_count INT UNSIGNED NOT NULL DEFAULT 0,
 expired_count INT UNSIGNED NOT NULL DEFAULT 0,
 review_count INT UNSIGNED NOT NULL DEFAULT 0,
 error_count INT UNSIGNED NOT NULL DEFAULT 0,
 failure_code VARCHAR(32) NULL,
 CONSTRAINT reconcile_run_source_check CHECK (trigger_source IN ('CLI','HTTP')),
 CONSTRAINT reconcile_run_status_check CHECK (status IN ('RUNNING','SUCCEEDED','FAILED')),
 CONSTRAINT reconcile_run_completion_check CHECK ((status='RUNNING' AND finished_at IS NULL AND failure_code IS NULL) OR (status='SUCCEEDED' AND finished_at IS NOT NULL AND failure_code IS NULL) OR (status='FAILED' AND finished_at IS NOT NULL AND failure_code IS NOT NULL AND failure_code='RECONCILE_FAILED')),
 KEY reconcile_runs_started (started_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
CREATE TABLE IF NOT EXISTS payment_review_resolution_events (
 id VARCHAR(191) PRIMARY KEY,
 attempt_id VARCHAR(191) NOT NULL,
 resolution_kind VARCHAR(32) NOT NULL,
 resolution_ref VARCHAR(100) NOT NULL,
 resolved_by VARCHAR(191) NOT NULL,
 resolved_at BIGINT UNSIGNED NOT NULL,
 CONSTRAINT payment_review_event_attempt_fk FOREIGN KEY (attempt_id) REFERENCES payment_attempts(id) ON DELETE RESTRICT,
 CONSTRAINT payment_review_event_kind_check CHECK (resolution_kind IN ('NO_CHARGE_CONFIRMED','SANDBOX_REFUND_RECORDED','LEGACY_MANUAL_REVIEW')),
 KEY payment_review_event_attempt (attempt_id,resolved_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
SET @operations_sql = IF(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='payment_review_resolution_events' AND column_name='resolved_by' AND character_maximum_length < 191), 'ALTER TABLE payment_review_resolution_events MODIFY resolved_by VARCHAR(191) NOT NULL', 'SELECT 1');
PREPARE operations_stmt FROM @operations_sql;
EXECUTE operations_stmt;
DEALLOCATE PREPARE operations_stmt;
INSERT INTO payment_review_resolution_events (id,attempt_id,resolution_kind,resolution_ref,resolved_by,resolved_at)
SELECT CONCAT('legacy-',SHA2(p.id,256)),p.id,p.review_resolution_kind,p.review_resolution_ref,p.review_resolved_by,p.review_resolved_at
FROM payment_attempts p WHERE p.review_resolved_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment_review_resolution_events e WHERE e.attempt_id=p.id);
