CREATE TABLE IF NOT EXISTS electricity_meters (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  room_id VARCHAR(36) NULL,
  meter_name VARCHAR(100) NOT NULL,
  serial_number VARCHAR(100) NOT NULL,
  meter_type ENUM('individual','shared','common') NOT NULL,
  status ENUM('active','inactive','retired') NOT NULL DEFAULT 'active',
  installation_date DATE NOT NULL,
  initial_reading DECIMAL(14,3) NOT NULL DEFAULT 0,
  meter_factor DECIMAL(10,4) NOT NULL DEFAULT 1,
  current_reading DECIMAL(14,3) NOT NULL DEFAULT 0,
  retired_at DATETIME(3) NULL,
  replacement_meter_id VARCHAR(36) NULL,
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_electricity_meter_serial (property_id, serial_number),
  INDEX idx_electricity_meters_property_room (property_id, room_id, status),
  CONSTRAINT fk_electricity_meters_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_meters_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_meters_room FOREIGN KEY (room_id) REFERENCES property_rooms(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_meters_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_meter_readings (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  meter_id VARCHAR(36) NOT NULL,
  previous_reading DECIMAL(14,3) NOT NULL,
  current_reading DECIMAL(14,3) NOT NULL,
  meter_factor DECIMAL(10,4) NOT NULL DEFAULT 1,
  consumption DECIMAL(14,3) NOT NULL,
  reading_date DATE NOT NULL,
  recorded_by VARCHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_readings_meter_date (meter_id, reading_date),
  CONSTRAINT fk_electricity_readings_meter FOREIGN KEY (meter_id) REFERENCES electricity_meters(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_readings_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_tariffs (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  tariff_name VARCHAR(100) NOT NULL,
  tariff_type ENUM('flat','slab') NOT NULL,
  flat_rate DECIMAL(10,4) NOT NULL DEFAULT 0,
  fixed_charge DECIMAL(10,2) NOT NULL DEFAULT 0,
  additional_charge DECIMAL(10,2) NOT NULL DEFAULT 0,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_tariffs_property_effective (property_id, effective_from, effective_to, status),
  CONSTRAINT fk_electricity_tariffs_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_tariffs_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_tariffs_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_tariff_slabs (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  tariff_id VARCHAR(36) NOT NULL,
  slab_from DECIMAL(14,3) NOT NULL,
  slab_to DECIMAL(14,3) NULL,
  rate DECIMAL(10,4) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL,
  CONSTRAINT fk_electricity_slabs_tariff FOREIGN KEY (tariff_id) REFERENCES electricity_tariffs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_meter_allocations (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  meter_id VARCHAR(36) NOT NULL,
  stay_id VARCHAR(100) NOT NULL,
  resident_id VARCHAR(100) NOT NULL,
  allocation_type ENUM('individual','equal','percentage','custom') NOT NULL,
  percentage DECIMAL(7,4) NULL,
  custom_amount DECIMAL(10,2) NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_allocations_meter_date (meter_id, effective_from, effective_to),
  INDEX idx_electricity_allocations_stay (stay_id, effective_from),
  CONSTRAINT fk_electricity_allocations_meter FOREIGN KEY (meter_id) REFERENCES electricity_meters(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_allocations_stay FOREIGN KEY (stay_id) REFERENCES stays(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_allocations_resident FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_allocations_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_billing_snapshots (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  property_id VARCHAR(100) NOT NULL,
  meter_id VARCHAR(36) NOT NULL,
  stay_id VARCHAR(100) NOT NULL,
  resident_id VARCHAR(100) NOT NULL,
  tariff_id VARCHAR(36) NOT NULL,
  billing_period DATE NOT NULL,
  previous_reading DECIMAL(14,3) NOT NULL,
  current_reading DECIMAL(14,3) NOT NULL,
  meter_factor DECIMAL(10,4) NOT NULL,
  consumption DECIMAL(14,3) NOT NULL,
  allocation_type VARCHAR(20) NOT NULL,
  allocation_percentage DECIMAL(7,4) NULL,
  tariff_snapshot JSON NOT NULL,
  fixed_charge DECIMAL(10,2) NOT NULL,
  additional_charge DECIMAL(10,2) NOT NULL,
  charge_amount DECIMAL(10,2) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_electricity_billing_period (meter_id, stay_id, billing_period),
  INDEX idx_electricity_billing_property_period (property_id, billing_period),
  CONSTRAINT fk_electricity_billing_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_billing_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  CONSTRAINT fk_electricity_billing_meter FOREIGN KEY (meter_id) REFERENCES electricity_meters(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_billing_stay FOREIGN KEY (stay_id) REFERENCES stays(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_billing_resident FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_electricity_billing_tariff FOREIGN KEY (tariff_id) REFERENCES electricity_tariffs(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS electricity_meter_audit (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  meter_id VARCHAR(36) NULL,
  tariff_id VARCHAR(36) NULL,
  action VARCHAR(60) NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  actor_role ENUM('owner','staff','admin') NOT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_electricity_meter_audit_meter (meter_id, created_at),
  INDEX idx_electricity_meter_audit_tariff (tariff_id, created_at),
  CONSTRAINT fk_electricity_meter_audit_meter FOREIGN KEY (meter_id) REFERENCES electricity_meters(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_meter_audit_tariff FOREIGN KEY (tariff_id) REFERENCES electricity_tariffs(id) ON DELETE SET NULL,
  CONSTRAINT fk_electricity_meter_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
