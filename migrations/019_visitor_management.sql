CREATE TABLE IF NOT EXISTS visitor_policies (
  property_id VARCHAR(100) NOT NULL PRIMARY KEY,
  visiting_start TIME NOT NULL DEFAULT '08:00:00',
  visiting_end TIME NOT NULL DEFAULT '20:00:00',
  max_duration_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 180,
  require_photo_id BOOLEAN NOT NULL DEFAULT TRUE,
  allow_walk_in BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_visitor_policies_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS visitor_requests (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  stay_id VARCHAR(100) NOT NULL,
  resident_id VARCHAR(100) NOT NULL,
  room VARCHAR(40) NOT NULL,
  visitor_name VARCHAR(100) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  photo_id_type VARCHAR(60) NOT NULL DEFAULT '',
  photo_id_number VARCHAR(100) NOT NULL DEFAULT '',
  vehicle_details VARCHAR(100) NOT NULL DEFAULT '',
  purpose VARCHAR(500) NOT NULL,
  visit_date DATE NOT NULL,
  expected_time TIME NOT NULL,
  validity_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 180,
  status ENUM('pending','approved','rejected','checked_in','checked_out') NOT NULL DEFAULT 'pending',
  registered_by_user_id VARCHAR(36) NOT NULL,
  approved_by_user_id VARCHAR(36) NULL,
  rejection_reason VARCHAR(500) NOT NULL DEFAULT '',
  qr_token_hash CHAR(64) NULL,
  pass_issued_at DATETIME(3) NULL,
  pass_used_at DATETIME(3) NULL,
  checked_in_at DATETIME(3) NULL,
  checked_out_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY idx_visitor_qr_hash (qr_token_hash),
  INDEX idx_visitor_property_date_status (property_id, visit_date, status),
  INDEX idx_visitor_resident_date (resident_id, visit_date),
  INDEX idx_visitor_phone (phone),
  CONSTRAINT fk_visitor_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_stay FOREIGN KEY (stay_id) REFERENCES stays(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_resident FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_registered_by FOREIGN KEY (registered_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_visitor_approved_by FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS visitor_audit_logs (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  visitor_id VARCHAR(36) NOT NULL,
  action VARCHAR(60) NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  actor_role ENUM('owner','resident','staff','admin') NOT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_visitor_audit_visitor (visitor_id, created_at),
  CONSTRAINT fk_visitor_audit_visitor FOREIGN KEY (visitor_id) REFERENCES visitor_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS visitor_blacklist (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  visitor_name VARCHAR(100) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  blacklisted_by_user_id VARCHAR(36) NOT NULL,
  blacklisted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_visitor_blacklist_org_phone (organization_id, phone),
  CONSTRAINT fk_visitor_blacklist_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_blacklist_actor FOREIGN KEY (blacklisted_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS visitor_notifications (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  visitor_id VARCHAR(36) NOT NULL,
  recipient_user_id VARCHAR(36) NOT NULL,
  recipient_role ENUM('resident','staff','owner') NOT NULL,
  type VARCHAR(60) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_visitor_notifications_recipient (recipient_user_id, read_at, created_at),
  CONSTRAINT fk_visitor_notifications_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_notifications_visitor FOREIGN KEY (visitor_id) REFERENCES visitor_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_visitor_notifications_recipient FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
