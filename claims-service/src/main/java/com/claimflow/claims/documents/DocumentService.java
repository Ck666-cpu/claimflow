package com.claimflow.claims.documents;

import com.claimflow.claims.claim.ClaimAccess;
import com.claimflow.claims.shared.BadRequestException;
import com.claimflow.claims.shared.ConflictException;
import com.claimflow.claims.shared.CurrentUser;
import com.claimflow.claims.shared.NotFoundException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Pre-signed upload in three steps:
 * <ol>
 *   <li>{@link #requestUpload}: check access and the file type, record a PENDING row, return a PUT URL that is
 *       valid for a few minutes, for exactly this key and content type.</li>
 *   <li>The browser PUTs the file straight to S3. Our service never handles the bytes.</li>
 *   <li>{@link #complete}: HEAD the object to prove it is really there and within the size limit, then UPLOADED.</li>
 * </ol>
 */
@Service
@Transactional
@ConditionalOnProperty(name = "claimflow.documents.enabled", havingValue = "true")
class DocumentService {

    static final Set<String> ALLOWED_TYPES = Set.of("image/jpeg", "image/png", "application/pdf");

    private final ClaimDocumentRepository documents;
    private final ClaimAccess claimAccess;
    private final S3Client s3;
    private final S3Presigner presigner;
    private final DocumentsProperties props;
    private final Clock clock;

    DocumentService(ClaimDocumentRepository documents, ClaimAccess claimAccess, S3Client s3, S3Presigner presigner,
                    DocumentsProperties props, Clock clock) {
        this.documents = documents;
        this.claimAccess = claimAccess;
        this.s3 = s3;
        this.presigner = presigner;
        this.props = props;
        this.clock = clock;
    }

    record UploadTicket(UUID documentId, String uploadUrl, String method, Map<String, String> headers, Instant expiresAt) {
    }

    record DocumentView(UUID id, String fileName, String contentType, Long sizeBytes, UUID uploadedBy, Instant uploadedAt) {
    }

    record DownloadLink(String url, Instant expiresAt) {
    }

    UploadTicket requestUpload(CurrentUser user, UUID claimId, String fileName, String contentType) {
        claimAccess.requireVisible(user, claimId);
        if (contentType == null || !ALLOWED_TYPES.contains(contentType)) {
            throw new BadRequestException("Only JPEG, PNG and PDF files can be attached");
        }
        String safeName = safeFileName(fileName);
        UUID id = UUID.randomUUID();
        // The key is chosen here, never by the client: a caller cannot overwrite another claim's files
        String key = "claims/%s/%s/%s".formatted(claimId, id, safeName);
        Instant now = clock.instant();
        documents.save(new ClaimDocument(id, claimId, safeName, contentType, key, user.id(), now));

        var presigned = presigner.presignPutObject(r -> r
                .signatureDuration(props.urlTtl())
                .putObjectRequest(o -> o.bucket(props.bucket()).key(key).contentType(contentType)));
        return new UploadTicket(id, presigned.url().toString(), "PUT", Map.of("Content-Type", contentType),
                now.plus(props.urlTtl()));
    }

    DocumentView complete(CurrentUser user, UUID claimId, UUID documentId) {
        claimAccess.requireVisible(user, claimId);
        ClaimDocument doc = load(claimId, documentId);
        if (doc.getStatus() == ClaimDocument.Status.UPLOADED) {
            return view(doc); // idempotent: a retried "complete" is fine
        }
        HeadObjectResponse head;
        try {
            head = s3.headObject(r -> r.bucket(props.bucket()).key(doc.getS3Key()));
        } catch (NoSuchKeyException e) {
            throw new ConflictException("The file has not been uploaded yet");
        } catch (S3Exception e) {
            if (e.statusCode() == 404) {
                throw new ConflictException("The file has not been uploaded yet");
            }
            throw e;
        }
        if (head.contentLength() > props.maxSizeBytes()) {
            s3.deleteObject(r -> r.bucket(props.bucket()).key(doc.getS3Key()));
            throw new BadRequestException("The file is larger than " + props.maxSizeBytes() / (1024 * 1024) + " MB");
        }
        doc.markUploaded(head.contentLength(), clock.instant());
        return view(doc);
    }

    @Transactional(readOnly = true)
    List<DocumentView> list(CurrentUser user, UUID claimId) {
        claimAccess.requireVisible(user, claimId);
        return documents.findByClaimIdAndStatusOrderByUploadedAtAsc(claimId, ClaimDocument.Status.UPLOADED).stream()
                .map(DocumentService::view).toList();
    }

    @Transactional(readOnly = true)
    DownloadLink downloadUrl(CurrentUser user, UUID claimId, UUID documentId) {
        claimAccess.requireVisible(user, claimId);
        ClaimDocument doc = load(claimId, documentId);
        if (doc.getStatus() != ClaimDocument.Status.UPLOADED) {
            throw new NotFoundException("Document " + documentId + " not found");
        }
        var presigned = presigner.presignGetObject(r -> r
                .signatureDuration(props.urlTtl())
                .getObjectRequest(o -> o.bucket(props.bucket()).key(doc.getS3Key())
                        .responseContentDisposition("attachment; filename=\"" + doc.getFileName() + "\"")));
        return new DownloadLink(presigned.url().toString(), clock.instant().plus(props.urlTtl()));
    }

    private ClaimDocument load(UUID claimId, UUID documentId) {
        return documents.findByIdAndClaimId(documentId, claimId)
                .orElseThrow(() -> new NotFoundException("Document " + documentId + " not found"));
    }

    /** Keeps letters, digits, dot, dash and underscore; drops any path the browser sent. */
    static String safeFileName(String name) {
        if (name == null || name.isBlank()) {
            throw new BadRequestException("fileName is required");
        }
        String base = name.replace('\\', '/');
        base = base.substring(base.lastIndexOf('/') + 1);
        String safe = base.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.length() > 120) {
            safe = safe.substring(safe.length() - 120);
        }
        if (safe.isBlank() || safe.chars().allMatch(c -> c == '.')) {
            throw new BadRequestException("fileName is not usable");
        }
        return safe;
    }

    private static DocumentView view(ClaimDocument d) {
        return new DocumentView(d.getId(), d.getFileName(), d.getContentType(), d.getSizeBytes(), d.getUploadedBy(),
                d.getUploadedAt());
    }
}
