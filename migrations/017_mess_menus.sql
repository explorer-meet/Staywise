CREATE TABLE IF NOT EXISTS mess_menus (
  property_id VARCHAR(100) NOT NULL,
  menu_date DATE NOT NULL,
  occasion VARCHAR(120) NOT NULL DEFAULT '',
  breakfast VARCHAR(500) NOT NULL DEFAULT '',
  lunch VARCHAR(500) NOT NULL DEFAULT '',
  evening_snacks VARCHAR(500) NOT NULL DEFAULT '',
  dinner VARCHAR(500) NOT NULL DEFAULT '',
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (property_id, menu_date),
  INDEX idx_mess_menus_date (property_id, menu_date),
  CONSTRAINT fk_mess_menus_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
