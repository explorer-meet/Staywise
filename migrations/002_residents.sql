CREATE TABLE IF NOT EXISTS residents (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_residents_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO residents (id, full_name, phone)
SELECT CONCAT('resident-', id), resident_name, resident_phone
FROM stays
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), phone = VALUES(phone);

ALTER TABLE stays ADD COLUMN resident_id VARCHAR(100) NULL AFTER id;

UPDATE stays SET resident_id = CONCAT('resident-', id) WHERE resident_id IS NULL;

ALTER TABLE stays MODIFY resident_id VARCHAR(100) NOT NULL;

ALTER TABLE stays
  ADD CONSTRAINT fk_stays_resident FOREIGN KEY (resident_id) REFERENCES residents(id);

ALTER TABLE stays DROP COLUMN resident_name;

ALTER TABLE stays DROP COLUMN resident_phone;
