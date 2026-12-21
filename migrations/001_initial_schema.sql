CREATE TABLE IF NOT EXISTS organizations (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS properties (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(100) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  location VARCHAR(160) NOT NULL,
  city VARCHAR(80) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  occupied INT UNSIGNED NOT NULL DEFAULT 0,
  capacity INT UNSIGNED NOT NULL DEFAULT 0,
  image VARCHAR(100) NOT NULL DEFAULT '',
  published BOOLEAN NOT NULL DEFAULT FALSE,
  display_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_properties_org_city (organization_id, city),
  INDEX idx_properties_public (published, city),
  CONSTRAINT fk_properties_organization FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS property_amenities (
  property_id VARCHAR(100) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL,
  amenity VARCHAR(60) NOT NULL,
  PRIMARY KEY (property_id, sort_order),
  CONSTRAINT fk_amenities_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS property_house_rules (
  property_id VARCHAR(100) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL,
  rule_text VARCHAR(200) NOT NULL,
  PRIMARY KEY (property_id, sort_order),
  CONSTRAINT fk_house_rules_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS pricing_options (
  property_id VARCHAR(100) NOT NULL,
  rate_id VARCHAR(100) NOT NULL,
  label VARCHAR(40) NOT NULL,
  period ENUM('day', 'month') NOT NULL,
  food_included BOOLEAN NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  price INT UNSIGNED NOT NULL,
  deposit INT UNSIGNED NOT NULL DEFAULT 0,
  minimum_stay SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  food_details VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (property_id, rate_id),
  INDEX idx_pricing_availability (property_id, enabled),
  CONSTRAINT fk_pricing_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS notices (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  property_id VARCHAR(100) NOT NULL,
  title VARCHAR(120) NOT NULL,
  body VARCHAR(2000) NOT NULL,
  audience ENUM('all-residents', 'current-residents', 'prospective-residents') NOT NULL,
  status ENUM('draft', 'published') NOT NULL DEFAULT 'published',
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_notices_property_status_date (property_id, status, updated_at),
  CONSTRAINT fk_notices_property FOREIGN KEY (property_id) REFERENCES properties(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS staff (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  role VARCHAR(100) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS staff_properties (
  staff_id VARCHAR(100) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  PRIMARY KEY (staff_id, property_id),
  INDEX idx_staff_properties_property (property_id, staff_id),
  CONSTRAINT fk_staff_properties_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
  CONSTRAINT fk_staff_properties_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stays (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  property_id VARCHAR(100) NOT NULL,
  resident_name VARCHAR(100) NOT NULL,
  resident_phone VARCHAR(30) NOT NULL DEFAULT '',
  room VARCHAR(40) NOT NULL,
  bed VARCHAR(40) NOT NULL,
  status VARCHAR(30) NOT NULL,
  plan_id VARCHAR(100) NOT NULL,
  contracted_price INT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  next_due_date DATE NOT NULL,
  INDEX idx_stays_property_status (property_id, status),
  CONSTRAINT fk_stays_property FOREIGN KEY (property_id) REFERENCES properties(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stay_payment_history (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  stay_id VARCHAR(100) NOT NULL,
  label VARCHAR(100) NOT NULL,
  payment_date DATE NOT NULL,
  amount INT UNSIGNED NOT NULL,
  status VARCHAR(30) NOT NULL,
  INDEX idx_stay_payments_date (stay_id, payment_date),
  CONSTRAINT fk_stay_payments_stay FOREIGN KEY (stay_id) REFERENCES stays(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stay_requests (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(160) NOT NULL DEFAULT '',
  property_id VARCHAR(100) NOT NULL,
  property_name VARCHAR(100) NOT NULL,
  rate_id VARCHAR(100) NOT NULL,
  rate_label VARCHAR(40) NOT NULL,
  food_included BOOLEAN NOT NULL,
  billing_period ENUM('day', 'month') NOT NULL,
  price_per_period INT UNSIGNED NOT NULL,
  deposit INT UNSIGNED NOT NULL,
  stay_length SMALLINT UNSIGNED NOT NULL,
  estimated_total INT UNSIGNED NOT NULL,
  move_in DATE NOT NULL,
  status VARCHAR(30) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_stay_requests_property_status (property_id, status, created_at),
  CONSTRAINT fk_stay_requests_property FOREIGN KEY (property_id) REFERENCES properties(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS leads (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  property_name VARCHAR(100) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  source VARCHAR(40) NOT NULL,
  status VARCHAR(30) NOT NULL,
  move_in VARCHAR(32) NOT NULL,
  rate_id VARCHAR(100) NULL,
  added VARCHAR(100) NOT NULL,
  display_order BIGINT UNSIGNED NOT NULL DEFAULT 0,
  INDEX idx_leads_property_status (property_id, status),
  INDEX idx_leads_display_order (display_order),
  CONSTRAINT fk_leads_property FOREIGN KEY (property_id) REFERENCES properties(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS service_requests (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  ticket_number VARCHAR(32) NOT NULL UNIQUE,
  stay_id VARCHAR(100) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  resident_name VARCHAR(100) NOT NULL,
  room VARCHAR(40) NOT NULL,
  category VARCHAR(60) NOT NULL,
  subject VARCHAR(120) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  priority ENUM('low', 'normal', 'high', 'urgent') NOT NULL DEFAULT 'normal',
  access_permission BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('submitted', 'assigned', 'in_progress', 'waiting_for_resident', 'resolved', 'closed', 'reopened') NOT NULL,
  assigned_staff_id VARCHAR(100) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_service_requests_owner_queue (property_id, status, priority, created_at),
  INDEX idx_service_requests_staff_queue (assigned_staff_id, status, created_at),
  CONSTRAINT fk_service_requests_stay FOREIGN KEY (stay_id) REFERENCES stays(id),
  CONSTRAINT fk_service_requests_property FOREIGN KEY (property_id) REFERENCES properties(id),
  CONSTRAINT fk_service_requests_staff FOREIGN KEY (assigned_staff_id) REFERENCES staff(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS service_request_updates (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  service_request_id VARCHAR(64) NOT NULL,
  actor_role ENUM('resident', 'owner', 'staff') NOT NULL,
  actor_name VARCHAR(100) NOT NULL,
  from_status VARCHAR(40) NULL,
  to_status VARCHAR(40) NOT NULL,
  message VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_request_updates_timeline (service_request_id, created_at),
  CONSTRAINT fk_request_updates_ticket FOREIGN KEY (service_request_id) REFERENCES service_requests(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
