ALTER TABLE stay_requests ADD COLUMN resident_user_id VARCHAR(36) NULL;

ALTER TABLE stay_requests
  ADD CONSTRAINT fk_stay_requests_resident_user FOREIGN KEY (resident_user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE stay_requests ADD COLUMN approval_status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending';

ALTER TABLE stay_requests ADD COLUMN assigned_room VARCHAR(40) NULL;

ALTER TABLE stay_requests ADD COLUMN assigned_bed VARCHAR(40) NULL;

ALTER TABLE stay_requests ADD COLUMN owner_note VARCHAR(500) NOT NULL DEFAULT '';

ALTER TABLE stay_requests ADD COLUMN approved_at DATETIME(3) NULL;

ALTER TABLE stay_requests ADD COLUMN approved_by VARCHAR(36) NULL;

ALTER TABLE stay_requests
  ADD CONSTRAINT fk_stay_requests_approved_by FOREIGN KEY (approved_by) REFERENCES users(id);

CREATE INDEX idx_stay_requests_resident_approval
  ON stay_requests (resident_user_id, approval_status, created_at);
