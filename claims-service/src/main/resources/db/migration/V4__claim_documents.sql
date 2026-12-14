-- Module 5: files attached to a claim. The bytes live in S3; this table is the index and the audit trail.
CREATE TABLE claim_documents (
    id            UUID          PRIMARY KEY,
    claim_id      UUID          NOT NULL REFERENCES claims (id),
    file_name     VARCHAR(255)  NOT NULL,
    content_type  VARCHAR(100)  NOT NULL,
    s3_key        VARCHAR(600)  NOT NULL UNIQUE,
    status        VARCHAR(20)   NOT NULL,          -- PENDING until the upload is confirmed, then UPLOADED
    size_bytes    BIGINT,
    uploaded_by   UUID          NOT NULL REFERENCES users (id),
    created_at    TIMESTAMPTZ   NOT NULL,
    uploaded_at   TIMESTAMPTZ
);

CREATE INDEX idx_claim_documents_claim ON claim_documents (claim_id, created_at);
