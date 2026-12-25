CREATE TABLE IF NOT EXISTS property_rooms (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  property_id VARCHAR(100) NOT NULL,
  room_label VARCHAR(40) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_property_rooms_label (property_id, room_label),
  INDEX idx_property_rooms_property (property_id, room_label),
  CONSTRAINT fk_property_rooms_property FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS property_room_beds (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  room_id VARCHAR(36) NOT NULL,
  bed_label VARCHAR(40) NOT NULL,
  status ENUM('available', 'reserved', 'maintenance') NOT NULL DEFAULT 'available',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_property_room_beds_label (room_id, bed_label),
  INDEX idx_property_room_beds_room (room_id, bed_label),
  CONSTRAINT fk_property_room_beds_room FOREIGN KEY (room_id) REFERENCES property_rooms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO property_rooms (id, property_id, room_label)
SELECT UUID(), property_id, room
FROM stays
WHERE status = 'active'
GROUP BY property_id, room;

INSERT IGNORE INTO property_room_beds (id, room_id, bed_label)
SELECT UUID(), property_rooms.id, stays.bed
FROM stays
JOIN property_rooms
  ON property_rooms.property_id = stays.property_id
 AND property_rooms.room_label = stays.room
WHERE stays.status = 'active'
GROUP BY property_rooms.id, stays.bed;
