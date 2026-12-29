ALTER TABLE pricing_options
  ADD COLUMN air_conditioned BOOLEAN NOT NULL DEFAULT FALSE AFTER food_included;
