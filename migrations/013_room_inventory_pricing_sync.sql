ALTER TABLE properties
  ADD COLUMN room_inventory_configured BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE properties SET room_inventory_configured = TRUE;
