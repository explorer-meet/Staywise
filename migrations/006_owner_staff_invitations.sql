ALTER TABLE organization_invitations ADD COLUMN staff_name VARCHAR(100) NULL;

ALTER TABLE organization_invitations ADD COLUMN staff_email VARCHAR(254) NULL;

ALTER TABLE organization_invitations ADD COLUMN email_normalized VARCHAR(254) NULL;

ALTER TABLE organization_invitations ADD COLUMN staff_phone VARCHAR(30) NOT NULL DEFAULT '';

ALTER TABLE organization_invitations ADD COLUMN staff_designation VARCHAR(100) NOT NULL DEFAULT 'Property staff';

ALTER TABLE organization_invitations ADD COLUMN invitation_status ENUM('pending', 'accepted', 'expired', 'revoked') NOT NULL DEFAULT 'pending';

ALTER TABLE organization_invitations ADD COLUMN revoked_at DATETIME(3) NULL;

UPDATE organization_invitations
SET invitation_status = CASE
  WHEN used_at IS NOT NULL THEN 'accepted'
  WHEN email_normalized IS NULL THEN 'revoked'
  WHEN expires_at <= CURRENT_TIMESTAMP(3) THEN 'expired'
  ELSE 'pending'
END;

ALTER TABLE organization_invitations
  ADD COLUMN pending_email_normalized VARCHAR(254)
  GENERATED ALWAYS AS (CASE WHEN invitation_status = 'pending' THEN email_normalized ELSE NULL END) STORED;

ALTER TABLE organization_invitations ADD UNIQUE INDEX idx_org_invites_pending_email (pending_email_normalized);

ALTER TABLE organization_invitations ADD INDEX idx_org_invites_org_status_expiry (organization_id, invitation_status, expires_at);
