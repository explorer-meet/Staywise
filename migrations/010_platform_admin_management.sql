ALTER TABLE properties
  ADD COLUMN archived_at DATETIME(3) NULL AFTER is_active;

CREATE TABLE IF NOT EXISTS platform_admin_audit_log (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  actor_id VARCHAR(36) NULL,
  target_type ENUM('owner', 'property') NOT NULL,
  target_id VARCHAR(100) NOT NULL,
  organization_id VARCHAR(100) NULL,
  target_name VARCHAR(150) NOT NULL,
  action VARCHAR(40) NOT NULL,
  previous_status VARCHAR(40) NOT NULL DEFAULT '',
  new_status VARCHAR(40) NOT NULL DEFAULT '',
  note VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_platform_admin_audit_created (created_at),
  INDEX idx_platform_admin_audit_target (target_type, target_id, created_at),
  CONSTRAINT fk_platform_admin_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
