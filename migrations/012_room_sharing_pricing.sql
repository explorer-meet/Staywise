INSERT IGNORE INTO pricing_options
  (property_id, rate_id, label, period, food_included, enabled, price, deposit, minimum_stay, food_details)
SELECT properties.id, CONCAT(shares.sharing_type, '-', base_rates.rate_id),
       base_rates.label, base_rates.period, base_rates.food_included, FALSE, 0, 0, 1, ''
FROM properties
JOIN pricing_options AS base_rates
  ON base_rates.property_id = properties.id
 AND base_rates.rate_id IN ('day-with-food', 'day-without-food', 'month-with-food', 'month-without-food')
CROSS JOIN (
  SELECT 2 AS sharing_type
  UNION ALL SELECT 3
  UNION ALL SELECT 4
) AS shares;
