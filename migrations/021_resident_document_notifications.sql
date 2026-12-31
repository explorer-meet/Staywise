CREATE TABLE IF NOT EXISTS resident_document_notifications (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL,
  resident_id VARCHAR(100) NOT NULL,
  document_id VARCHAR(36) NULL,
  recipient_user_id VARCHAR(36) NOT NULL,
  recipient_role ENUM('owner','resident','staff') NOT NULL,
  type VARCHAR(60) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_resident_doc_notifications_recipient (recipient_user_id, read_at, created_at),
  CONSTRAINT fk_resident_doc_notifications_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_resident_doc_notifications_resident FOREIGN KEY (resident_id) REFERENCES residents(id) ON DELETE CASCADE,
  CONSTRAINT fk_resident_doc_notifications_document FOREIGN KEY (document_id) REFERENCES resident_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_resident_doc_notifications_recipient FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
