ALTER TABLE visitor_requests
  ADD COLUMN pass_code CHAR(4) NULL AFTER qr_token_hash,
  ADD UNIQUE KEY idx_visitor_pass_code (pass_code);
