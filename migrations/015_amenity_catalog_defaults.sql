INSERT INTO amenity_catalog (name) VALUES
  ('Wi-Fi'), ('Housekeeping'), ('Daily Cleaning'), ('Laundry Service'),
  ('Drinking Water'), ('Hot Water / Geyser'), ('Parking'), ('CCTV'),
  ('Security'), ('Power Backup'), ('Air Conditioning'), ('Meals'),
  ('Kitchen'), ('Refrigerator'), ('TV'), ('Elevator')
ON DUPLICATE KEY UPDATE name = name;
