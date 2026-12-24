-- Transactional outbox for customer order confirmation and shipping emails
-- Existing orders created before migration 008 are intentionally not backfilled
CREATE TABLE IF NOT EXISTS order_email_outbox (
  id VARCHAR(191) PRIMARY KEY,
  order_id VARCHAR(191) NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at BIGINT UNSIGNED NOT NULL,
  lease_owner VARCHAR(191) NULL,
  lease_expires_at BIGINT UNSIGNED NULL,
  last_error VARCHAR(255) NULL,
  sent_at BIGINT UNSIGNED NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  updated_at BIGINT UNSIGNED NOT NULL,
  CONSTRAINT order_email_outbox_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  UNIQUE KEY order_email_outbox_order_event (order_id, event_type),
  INDEX order_email_outbox_due (status, next_attempt_at, created_at),
  INDEX order_email_outbox_lease (status, lease_expires_at),
  CHECK (event_type IN ('ORDER_CONFIRMED_COD', 'ORDER_PAID_TRANSFER', 'ORDER_SHIPPING')),
  CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
