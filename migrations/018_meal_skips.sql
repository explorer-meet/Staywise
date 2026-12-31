CREATE TABLE IF NOT EXISTS meal_skip_cutoffs (
  property_id VARCHAR(100) NOT NULL,
  meal_key ENUM('breakfast', 'lunch', 'eveningSnacks', 'dinner') NOT NULL,
  cutoff_time TIME NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (property_id, meal_key),
  CONSTRAINT fk_meal_skip_cutoffs_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS meal_skip_requests (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  property_id VARCHAR(100) NOT NULL,
  stay_id VARCHAR(100) NOT NULL,
  meal_key ENUM('breakfast', 'lunch', 'eveningSnacks', 'dinner') NOT NULL,
  meal_date DATE NOT NULL,
  requested_at DATETIME(3) NOT NULL,
  UNIQUE KEY idx_meal_skip_resident_date (stay_id, meal_key, meal_date),
  INDEX idx_meal_skip_owner_list (property_id, meal_date, meal_key),
  CONSTRAINT fk_meal_skip_requests_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  CONSTRAINT fk_meal_skip_requests_stay FOREIGN KEY (stay_id) REFERENCES stays(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
