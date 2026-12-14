package com.claimflow.claims.documents;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * {@code claimflow.documents.*}. Two endpoints because the service and the browser may reach S3 by different
 * names (inside Docker: aws:5000; the browser: localhost:4566). A pre-signed URL is signed for one host, so it
 * must be signed with the browser's. Both empty = real AWS, where everyone uses the same public endpoint.
 */
@ConfigurationProperties("claimflow.documents")
record DocumentsProperties(
        boolean enabled,
        String bucket,
        String region,
        String endpoint,
        String publicEndpoint,
        Duration urlTtl,
        long maxSizeBytes) {
}
