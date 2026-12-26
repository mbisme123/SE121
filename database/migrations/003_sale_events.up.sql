CREATE TABLE IF NOT EXISTS sale_events (
  id VARCHAR(100) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  description VARCHAR(500),
  starts_at BIGINT NOT NULL,
  ends_at BIGINT NOT NULL,
  enabled TINYINT UNSIGNED NOT NULL DEFAULT 1,
  banner MEDIUMBLOB NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  CONSTRAINT sale_events_time_check CHECK (starts_at < ends_at),
  CONSTRAINT sale_events_enabled_check CHECK (enabled IN (0, 1)),
  INDEX sale_events_created (created_at DESC, id DESC),
  INDEX sale_events_schedule (enabled, starts_at, ends_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS sale_event_products (
  event_id VARCHAR(100) NOT NULL,
  product_id VARCHAR(100) NOT NULL,
  discount_percent INT NOT NULL,
  PRIMARY KEY (event_id, product_id),
  CONSTRAINT sale_event_products_event_fk FOREIGN KEY (event_id) REFERENCES sale_events(id) ON DELETE CASCADE,
  CONSTRAINT sale_event_products_inventory_fk FOREIGN KEY (product_id) REFERENCES inventory(id) ON DELETE CASCADE,
  CONSTRAINT sale_event_products_discount_check CHECK (discount_percent BETWEEN 1 AND 99),
  INDEX sale_event_products_product (product_id, event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
