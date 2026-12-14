package com.claimflow.claims.documents;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/** One file attached to a claim. PENDING from the moment an upload URL is issued until S3 confirms the object. */
@Entity
@Table(name = "claim_documents")
class ClaimDocument {

    enum Status { PENDING, UPLOADED }

    @Id
    private UUID id;
    @Column(name = "claim_id", nullable = false)
    private UUID claimId;
    @Column(name = "file_name", nullable = false)
    private String fileName;
    @Column(name = "content_type", nullable = false)
    private String contentType;
    @Column(name = "s3_key", nullable = false, unique = true)
    private String s3Key;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status;
    @Column(name = "size_bytes")
    private Long sizeBytes;
    @Column(name = "uploaded_by", nullable = false)
    private UUID uploadedBy;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "uploaded_at")
    private Instant uploadedAt;

    protected ClaimDocument() {
    }

    ClaimDocument(UUID id, UUID claimId, String fileName, String contentType, String s3Key, UUID uploadedBy, Instant now) {
        this.id = id;
        this.claimId = claimId;
        this.fileName = fileName;
        this.contentType = contentType;
        this.s3Key = s3Key;
        this.status = Status.PENDING;
        this.uploadedBy = uploadedBy;
        this.createdAt = now;
    }

    void markUploaded(long size, Instant now) {
        this.status = Status.UPLOADED;
        this.sizeBytes = size;
        this.uploadedAt = now;
    }

    UUID getId() { return id; }
    UUID getClaimId() { return claimId; }
    String getFileName() { return fileName; }
    String getContentType() { return contentType; }
    String getS3Key() { return s3Key; }
    Status getStatus() { return status; }
    Long getSizeBytes() { return sizeBytes; }
    UUID getUploadedBy() { return uploadedBy; }
    Instant getUploadedAt() { return uploadedAt; }
}
