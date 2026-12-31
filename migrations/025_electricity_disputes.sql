CREATE TABLE IF NOT EXISTS electricity_disputes (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  bill_id VARCHAR(36) NOT NULL,
  resident_id VARCHAR(100) NOT NULL,
  submitted_by VARCHAR(36) NOT NULL,
  category ENUM('incorrect_meter_reading','incorrect_tariff','wrong_consumption_calculation','incorrect_sharing','additional_charges') NOT NULL,
  description VARCHAR(3000) NOT NULL,
  status ENUM('pending','under_review','approved','rejected','partially_approved') NOT NULL DEFAULT 'pending',
  assigned_staff_id VARCHAR(100) NULL,
  assigned_by VARCHAR(36) NULL,
  assigned_at DATETIME(3) NULL,
  reviewed_by VARCHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  resolution_reason VARCHAR(3000) NOT NULL DEFAULT '',
  revised_amount DECIMAL(10,2) NULL,
  adjustment_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  revised_bill_id VARCHAR(36) NULL,
  resolved_at DATETIME(3) NULL,
  submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_disputes_org_status (organization_id,status,submitted_at),
  INDEX idx_electricity_disputes_bill (bill_id,status),
  INDEX idx_electricity_disputes_resident (resident_id,status,submitted_at),
  INDEX idx_electricity_disputes_staff (assigned_staff_id,status),
  CONSTRAINT fk_electricity_disputes_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_disputes_bill FOREIGN KEY (bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_disputes_resident FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_disputes_submitter FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_disputes_assigned_staff FOREIGN KEY (assigned_staff_id) REFERENCES staff(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_disputes_assigner FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_disputes_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_disputes_revised_bill FOREIGN KEY (revised_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_dispute_evidence (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  dispute_id VARCHAR(36) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_path VARCHAR(500) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size INT UNSIGNED NOT NULL,
  uploaded_by VARCHAR(36) NOT NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_electricity_dispute_evidence_dispute FOREIGN KEY (dispute_id) REFERENCES electricity_disputes(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_dispute_evidence_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_dispute_responses (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  dispute_id VARCHAR(36) NOT NULL,
  responder_user_id VARCHAR(36) NOT NULL,
  responder_role ENUM('owner','staff','resident','admin') NOT NULL,
  comment VARCHAR(3000) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_dispute_responses_dispute (dispute_id,created_at),
  CONSTRAINT fk_electricity_dispute_responses_dispute FOREIGN KEY (dispute_id) REFERENCES electricity_disputes(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_dispute_responses_user FOREIGN KEY (responder_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_dispute_history (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  dispute_id VARCHAR(36) NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  actor_role ENUM('owner','staff','resident','admin') NOT NULL,
  action VARCHAR(60) NOT NULL,
  details VARCHAR(3000) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_dispute_history_dispute (dispute_id,created_at),
  CONSTRAINT fk_electricity_dispute_history_dispute FOREIGN KEY (dispute_id) REFERENCES electricity_disputes(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_dispute_history_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_billing_adjustments (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  dispute_id VARCHAR(36) NOT NULL,
  original_bill_id VARCHAR(36) NOT NULL,
  revised_bill_id VARCHAR(36) NOT NULL,
  original_amount DECIMAL(10,2) NOT NULL,
  revised_amount DECIMAL(10,2) NOT NULL,
  adjustment_amount DECIMAL(10,2) NOT NULL,
  resolution_status ENUM('approved','partially_approved') NOT NULL,
  reason VARCHAR(3000) NOT NULL,
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_electricity_adjustment_dispute (dispute_id),
  CONSTRAINT fk_electricity_adjustment_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_adjustment_dispute FOREIGN KEY (dispute_id) REFERENCES electricity_disputes(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_adjustment_original FOREIGN KEY (original_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_adjustment_revised FOREIGN KEY (revised_bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_adjustment_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_notifications (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  recipient_user_id VARCHAR(36) NOT NULL,
  recipient_role ENUM('owner','staff','resident') NOT NULL,
  type VARCHAR(60) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  bill_id VARCHAR(36) NULL,
  dispute_id VARCHAR(36) NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_notifications_recipient (recipient_user_id,read_at,created_at),
  CONSTRAINT fk_electricity_notifications_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_notifications_recipient FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_notifications_bill FOREIGN KEY (bill_id) REFERENCES electricity_billing_snapshots(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_notifications_dispute FOREIGN KEY (dispute_id) REFERENCES electricity_disputes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
