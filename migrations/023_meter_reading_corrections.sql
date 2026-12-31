ALTER TABLE electricity_meter_readings
  ADD COLUMN proof_path VARCHAR(500) NULL,
  ADD COLUMN proof_mime VARCHAR(100) NULL,
  ADD COLUMN proof_original_name VARCHAR(255) NULL,
  ADD COLUMN verification_status ENUM('pending','verified','suspicious','rejected') NOT NULL DEFAULT 'pending',
  ADD COLUMN suspicious BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN abnormal_reason VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN verified_by VARCHAR(36) NULL,
  ADD COLUMN verified_at DATETIME(3) NULL,
  ADD COLUMN submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ADD UNIQUE INDEX uq_electricity_reading_meter_date (meter_id, reading_date),
  ADD INDEX idx_electricity_readings_verification (verification_status, suspicious, reading_date),
  ADD CONSTRAINT fk_electricity_readings_verifier FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS electricity_reading_corrections (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  meter_id VARCHAR(36) NOT NULL,
  original_reading_id VARCHAR(36) NOT NULL,
  original_current_reading DECIMAL(14,3) NOT NULL,
  corrected_current_reading DECIMAL(14,3) NOT NULL,
  correction_reason VARCHAR(1000) NOT NULL,
  requested_by VARCHAR(36) NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by VARCHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  review_reason VARCHAR(1000) NOT NULL DEFAULT '',
  affected_bill_ids JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_corrections_meter_status (meter_id, status, requested_at),
  INDEX idx_electricity_corrections_original (original_reading_id),
  CONSTRAINT fk_electricity_corrections_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_corrections_meter FOREIGN KEY (meter_id) REFERENCES electricity_meters(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_corrections_original FOREIGN KEY (original_reading_id) REFERENCES electricity_meter_readings(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_corrections_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_corrections_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_correction_bill_links (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  correction_id VARCHAR(36) NOT NULL,
  original_bill_id VARCHAR(36) NOT NULL,
  recalculated_bill_id VARCHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_electricity_correction_original_bill (correction_id, original_bill_id),
  CONSTRAINT fk_electricity_correction_links_correction FOREIGN KEY (correction_id) REFERENCES electricity_reading_corrections(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_correction_links_original FOREIGN KEY (original_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_correction_links_recalculated FOREIGN KEY (recalculated_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE electricity_billing_snapshots
  ADD COLUMN source_correction_id VARCHAR(36) NULL,
  ADD COLUMN recalculation_of_bill_id VARCHAR(36) NULL,
  ADD INDEX idx_electricity_billing_correction (source_correction_id),
  ADD INDEX idx_electricity_billing_recalculation (recalculation_of_bill_id),
  ADD CONSTRAINT fk_electricity_billing_correction FOREIGN KEY (source_correction_id) REFERENCES electricity_reading_corrections(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_electricity_billing_recalculation FOREIGN KEY (recalculation_of_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS electricity_reading_audit (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  reading_id VARCHAR(36) NULL,
  correction_id VARCHAR(36) NULL,
  action VARCHAR(60) NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  actor_role ENUM('owner','staff','admin') NOT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_reading_audit_reading (reading_id, created_at),
  INDEX idx_electricity_reading_audit_correction (correction_id, created_at),
  CONSTRAINT fk_electricity_reading_audit_reading FOREIGN KEY (reading_id) REFERENCES electricity_meter_readings(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_reading_audit_correction FOREIGN KEY (correction_id) REFERENCES electricity_reading_corrections(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_reading_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
