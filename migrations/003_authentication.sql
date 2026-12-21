CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  email_normalized VARCHAR(254) NOT NULL UNIQUE,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  password_hash VARCHAR(200) NOT NULL,
  role ENUM('owner', 'resident', 'staff', 'admin') NOT NULL,
  status ENUM('active', 'pending_review', 'rejected', 'suspended') NOT NULL DEFAULT 'active',
  organization_id VARCHAR(100) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_users_org_role (organization_id, role, status),
  CONSTRAINT fk_users_organization FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS auth_sessions (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  csrf_token CHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL,
  user_agent VARCHAR(255) NOT NULL DEFAULT '',
  INDEX idx_auth_sessions_user_expiry (user_id, expires_at),
  CONSTRAINT fk_auth_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS owner_verification_requests (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  organization_id VARCHAR(100) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  submitted_at DATETIME(3) NOT NULL,
  reviewed_by VARCHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  review_note VARCHAR(500) NOT NULL DEFAULT '',
  INDEX idx_owner_verification_queue (status, submitted_at),
  CONSTRAINT fk_owner_verification_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_owner_verification_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_owner_verification_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS organization_invitations (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(100) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  role ENUM('staff') NOT NULL DEFAULT 'staff',
  code_hash CHAR(64) NOT NULL UNIQUE,
  created_by VARCHAR(36) NOT NULL,
  used_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  INDEX idx_org_invites_property_expiry (property_id, expires_at, used_at),
  CONSTRAINT fk_org_invites_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_org_invites_property FOREIGN KEY (property_id) REFERENCES properties(id),
  CONSTRAINT fk_org_invites_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_org_invites_user FOREIGN KEY (used_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE residents ADD COLUMN user_id VARCHAR(36) NULL;

ALTER TABLE residents
  ADD CONSTRAINT fk_residents_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE residents ADD UNIQUE INDEX idx_residents_user (user_id);

ALTER TABLE staff ADD COLUMN user_id VARCHAR(36) NULL;

ALTER TABLE staff
  ADD CONSTRAINT fk_staff_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE staff ADD UNIQUE INDEX idx_staff_user (user_id);
