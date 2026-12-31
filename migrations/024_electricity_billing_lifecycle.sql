ALTER TABLE electricity_billing_snapshots
  ADD COLUMN bill_version_key VARCHAR(64) NOT NULL DEFAULT 'original',
  ADD COLUMN bill_status ENUM('draft','due','disputed','paid') NOT NULL DEFAULT 'due',
  ADD COLUMN due_date DATE NULL,
  ADD COLUMN paid_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN outstanding_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN payment_reference VARCHAR(100) NULL,
  ADD COLUMN payment_date DATE NULL,
  ADD COLUMN dispute_reason VARCHAR(1000) NOT NULL DEFAULT '',
  ADD COLUMN disputed_by VARCHAR(36) NULL,
  ADD COLUMN disputed_at DATETIME(3) NULL,
  ADD COLUMN created_by VARCHAR(36) NULL,
  ADD INDEX idx_electricity_billing_status_period (bill_status, billing_period),
  ADD UNIQUE INDEX uq_electricity_billing_version (meter_id, stay_id, billing_period, bill_version_key),
  ADD CONSTRAINT fk_electricity_billing_disputer FOREIGN KEY (disputed_by) REFERENCES users(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_electricity_billing_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE electricity_billing_snapshots
  DROP INDEX uq_electricity_billing_period;

CREATE TABLE IF NOT EXISTS electricity_bill_corrections (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  original_bill_id VARCHAR(36) NOT NULL,
  corrected_bill_id VARCHAR(36) NULL,
  original_amount DECIMAL(10,2) NOT NULL,
  corrected_amount DECIMAL(10,2) NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  requested_by VARCHAR(36) NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by VARCHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  review_reason VARCHAR(1000) NOT NULL DEFAULT '',
  affected_meter_reading_id VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_bill_corrections_status (status, requested_at),
  INDEX idx_electricity_bill_corrections_original (original_bill_id),
  CONSTRAINT fk_electricity_bill_corrections_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_bill_corrections_original FOREIGN KEY (original_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_bill_corrections_corrected FOREIGN KEY (corrected_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_bill_corrections_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_bill_corrections_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_bill_corrections_reading FOREIGN KEY (affected_meter_reading_id) REFERENCES electricity_meter_readings(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_bill_audit (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  bill_id VARCHAR(36) NULL,
  correction_id VARCHAR(36) NULL,
  action VARCHAR(60) NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  actor_role ENUM('owner','staff','resident','admin') NOT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_bill_audit_bill (bill_id, created_at),
  INDEX idx_electricity_bill_audit_correction (correction_id, created_at),
  CONSTRAINT fk_electricity_bill_audit_bill FOREIGN KEY (bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_bill_audit_correction FOREIGN KEY (correction_id) REFERENCES electricity_bill_corrections(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_bill_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
