package com.claimflow.claims.documents;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

interface ClaimDocumentRepository extends JpaRepository<ClaimDocument, UUID> {

    List<ClaimDocument> findByClaimIdAndStatusOrderByUploadedAtAsc(UUID claimId, ClaimDocument.Status status);

    Optional<ClaimDocument> findByIdAndClaimId(UUID id, UUID claimId);
}
