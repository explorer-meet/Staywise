ALTER TABLE stay_payment_history
  ADD COLUMN payment_type ENUM('rent', 'deposit', 'other') NOT NULL DEFAULT 'rent';

ALTER TABLE stay_payment_history
  ADD COLUMN recorded_by VARCHAR(36) NULL;

ALTER TABLE stay_payment_history
  ADD CONSTRAINT fk_stay_payments_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS property_expenses (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(100) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  category VARCHAR(60) NOT NULL,
  description VARCHAR(500) NOT NULL,
  amount INT UNSIGNED NOT NULL,
  expense_date DATE NOT NULL,
  recorded_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_property_expenses_org_date (organization_id, expense_date),
  INDEX idx_property_expenses_property_date (property_id, expense_date),
  CONSTRAINT fk_property_expenses_organization FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_property_expenses_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  CONSTRAINT fk_property_expenses_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
