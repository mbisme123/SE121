CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(191) PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(320) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL DEFAULT 'CUSTOMER',
  created_at BIGINT UNSIGNED NOT NULL,
  CHECK (CHAR_LENGTH(full_name) BETWEEN 2 AND 100),
  CHECK (role IN ('CUSTOMER', 'ADMIN'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX sessions_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS admin_profiles (
  user_id VARCHAR(191) PRIMARY KEY,
  birth_date VARCHAR(10) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address TEXT NOT NULL,
  CONSTRAINT admin_profiles_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  email_hash CHAR(64) PRIMARY KEY,
  failures INT UNSIGNED NOT NULL,
  window_started_at BIGINT UNSIGNED NOT NULL,
  blocked_until BIGINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS inventory (
  id VARCHAR(191) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(100) NOT NULL,
  gender VARCHAR(16) NOT NULL DEFAULT 'Unisex',
  quantity INT UNSIGNED NOT NULL,
  price BIGINT UNSIGNED NOT NULL,
  fabric TEXT NOT NULL,
  care TEXT NOT NULL,
  search_text TEXT NOT NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  CHECK (gender IN ('Nam', 'Nữ', 'Unisex')),
  CHECK (quantity <= 1000000),
  CHECK (price BETWEEN 1 AND 1000000000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS inventory_colors (
  id VARCHAR(191) PRIMARY KEY,
  inventory_id VARCHAR(191) NOT NULL,
  name VARCHAR(100) NOT NULL,
  hex VARCHAR(32) NOT NULL,
  image LONGBLOB NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  warning_quantity INT UNSIGNED NOT NULL DEFAULT 5,
  CONSTRAINT inventory_colors_item_fk FOREIGN KEY (inventory_id) REFERENCES inventory(id) ON DELETE CASCADE,
  CHECK (quantity <= 1000000),
  CHECK (warning_quantity <= 1000000),
  INDEX inventory_colors_item (inventory_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS inventory_color_sizes (
  color_id VARCHAR(191) NOT NULL,
  size VARCHAR(2) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  warning_quantity INT UNSIGNED NOT NULL,
  PRIMARY KEY (color_id, size),
  CONSTRAINT inventory_color_sizes_color_fk FOREIGN KEY (color_id) REFERENCES inventory_colors(id) ON DELETE CASCADE,
  CHECK (size IN ('S', 'M', 'L', 'XL')),
  CHECK (quantity <= 1000000),
  CHECK (warning_quantity <= 1000000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(191) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  idempotency_key VARCHAR(191) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address TEXT NOT NULL,
  payment_method VARCHAR(16) NOT NULL,
  payment_status VARCHAR(16) NOT NULL,
  subtotal BIGINT UNSIGNED NOT NULL,
  shipping BIGINT UNSIGNED NOT NULL,
  total BIGINT UNSIGNED NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE KEY orders_user_idempotency (user_id, idempotency_key),
  INDEX orders_customer_history (user_id, created_at DESC, id DESC),
  INDEX orders_history (created_at DESC, id DESC),
  CHECK (payment_method = 'CASH'),
  CHECK (payment_status = 'PENDING'),
  CHECK (subtotal > 0),
  CHECK (total = subtotal + shipping)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS order_items (
  order_id VARCHAR(191) NOT NULL,
  product_id VARCHAR(191) NOT NULL,
  product_name VARCHAR(255) NOT NULL,
  color VARCHAR(100) NOT NULL,
  size VARCHAR(16) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price BIGINT UNSIGNED NOT NULL,
  CONSTRAINT order_items_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT,
  INDEX order_items_order (order_id),
  CHECK (quantity BETWEEN 1 AND 10),
  CHECK (unit_price > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS order_lifecycle (
  order_id VARCHAR(191) PRIMARY KEY,
  status VARCHAR(16) NOT NULL,
  paid_at BIGINT UNSIGNED,
  updated_at BIGINT UNSIGNED NOT NULL,
  updated_by VARCHAR(191) NOT NULL,
  cancellation_note TEXT,
  CONSTRAINT order_lifecycle_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT order_lifecycle_user_fk FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (status IN ('PENDING', 'CONFIRMED', 'SHIPPING', 'DELIVERED', 'CANCELLED')),
  CHECK (paid_at IS NULL OR status = 'DELIVERED')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
