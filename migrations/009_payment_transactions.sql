ALTER TABLE stay_payment_history ADD COLUMN transaction_reference VARCHAR(40) NULL;

ALTER TABLE stay_payment_history ADD COLUMN payment_method VARCHAR(30) NOT NULL DEFAULT 'manual';

ALTER TABLE stay_payment_history ADD COLUMN billing_period CHAR(7) NULL;

ALTER TABLE stay_payment_history ADD COLUMN idempotency_key VARCHAR(64) NULL;

ALTER TABLE stay_payment_history ADD COLUMN gateway_reference VARCHAR(120) NULL;

ALTER TABLE stay_payment_history ADD COLUMN failure_reason VARCHAR(255) NULL;

ALTER TABLE stay_payment_history ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE stay_payment_history ADD COLUMN created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

ALTER TABLE stay_payment_history ADD COLUMN updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3);

CREATE UNIQUE INDEX idx_stay_payment_transaction_reference ON stay_payment_history (transaction_reference);

CREATE UNIQUE INDEX idx_stay_payment_idempotency ON stay_payment_history (idempotency_key);

CREATE TABLE IF NOT EXISTS payment_audit_log (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  payment_id VARCHAR(100) NOT NULL,
  changed_by VARCHAR(36) NULL,
  reason VARCHAR(500) NOT NULL,
  old_label VARCHAR(100) NOT NULL,
  new_label VARCHAR(100) NOT NULL,
  old_payment_date DATE NOT NULL,
  new_payment_date DATE NOT NULL,
  old_amount INT UNSIGNED NOT NULL,
  new_amount INT UNSIGNED NOT NULL,
  old_status VARCHAR(30) NOT NULL,
  new_status VARCHAR(30) NOT NULL,
  old_payment_type VARCHAR(30) NOT NULL,
  new_payment_type VARCHAR(30) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_payment_audit_payment_date (payment_id, created_at),
  CONSTRAINT fk_payment_audit_payment FOREIGN KEY (payment_id) REFERENCES stay_payment_history(id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_audit_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
