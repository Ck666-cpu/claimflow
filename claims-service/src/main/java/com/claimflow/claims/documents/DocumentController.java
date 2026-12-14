package com.claimflow.claims.documents;

import com.claimflow.claims.documents.DocumentService.DocumentView;
import com.claimflow.claims.documents.DocumentService.DownloadLink;
import com.claimflow.claims.documents.DocumentService.UploadTicket;
import com.claimflow.claims.shared.CurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Claim documents. Absent (404) unless claimflow.documents.enabled=true; the web app then hides the section. */
@RestController
@RequestMapping("/api/v1/claims/{claimId}/documents")
@Tag(name = "Documents")
@ConditionalOnProperty(name = "claimflow.documents.enabled", havingValue = "true")
class DocumentController {

    private final DocumentService service;

    DocumentController(DocumentService service) {
        this.service = service;
    }

    record UploadRequest(@NotBlank @Size(max = 255) String fileName, @NotBlank @Size(max = 100) String contentType) {
    }

    @GetMapping
    @Operation(summary = "Uploaded documents of a claim (staff, owning claimant)")
    public List<DocumentView> list(CurrentUser user, @PathVariable UUID claimId) {
        return service.list(user, claimId);
    }

    @PostMapping("/upload-url")
    @Operation(summary = "Get a pre-signed URL to PUT one file straight to S3 (JPEG, PNG or PDF)")
    public UploadTicket uploadUrl(CurrentUser user, @PathVariable UUID claimId, @Valid @RequestBody UploadRequest request) {
        return service.requestUpload(user, claimId, request.fileName(), request.contentType());
    }

    @PostMapping("/{documentId}/complete")
    @Operation(summary = "Confirm an upload: the service checks the object exists in S3 and is within the size limit")
    public DocumentView complete(CurrentUser user, @PathVariable UUID claimId, @PathVariable UUID documentId) {
        return service.complete(user, claimId, documentId);
    }

    @GetMapping("/{documentId}/download-url")
    @Operation(summary = "Get a pre-signed URL to download one file")
    public DownloadLink downloadUrl(CurrentUser user, @PathVariable UUID claimId, @PathVariable UUID documentId) {
        return service.downloadUrl(user, claimId, documentId);
    }
}
