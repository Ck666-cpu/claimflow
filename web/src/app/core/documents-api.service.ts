import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { QUIET_STATUSES } from './interceptors';

export interface ClaimDocument {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

interface UploadTicket {
  documentId: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

/**
 * Claim documents (module 5). Files go straight between the browser and S3 with pre-signed URLs;
 * the API only hands out URLs and keeps the list.
 */
@Injectable({ providedIn: 'root' })
export class DocumentsApi {
  private readonly http = inject(HttpClient);

  /** 404 means the feature is off on this backend: no banner, the caller hides the section. */
  list(claimId: string): Promise<ClaimDocument[]> {
    return firstValueFrom(
      this.http.get<ClaimDocument[]>(this.base(claimId), { context: new HttpContext().set(QUIET_STATUSES, [404]) }),
    );
  }

  async upload(claimId: string, file: File): Promise<ClaimDocument> {
    const ticket = await firstValueFrom(
      this.http.post<UploadTicket>(`${this.base(claimId)}/upload-url`, { fileName: file.name, contentType: file.type }),
    );
    // Straight to S3, not through our API (and without our Authorization header: the URL itself is the permission)
    const res = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.headers, body: file });
    if (!res.ok) {
      throw new Error(`Upload to storage failed (${res.status})`);
    }
    return firstValueFrom(this.http.post<ClaimDocument>(`${this.base(claimId)}/${ticket.documentId}/complete`, null));
  }

  async downloadUrl(claimId: string, documentId: string): Promise<string> {
    const link = await firstValueFrom(
      this.http.get<{ url: string }>(`${this.base(claimId)}/${documentId}/download-url`),
    );
    return link.url;
  }

  private base(claimId: string): string {
    return `/api/v1/claims/${claimId}/documents`;
  }
}
