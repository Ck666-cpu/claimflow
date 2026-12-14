/**
 * Documents module (learning module 5): files attached to a claim, stored in S3. The browser uploads and
 * downloads directly with short-lived pre-signed URLs; this module only signs URLs, keeps the index and
 * checks who may see which claim (through the claim module's {@code ClaimAccess}).
 * Only active with {@code claimflow.documents.enabled=true}.
 */
package com.claimflow.claims.documents;
