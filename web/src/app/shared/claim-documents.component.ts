import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ClaimDocument, DocumentsApi } from '../core/documents-api.service';
import { ErrorBannerService } from '../core/error-banner.service';
import { userName } from '../core/users';

const ACCEPT = 'image/jpeg,image/png,application/pdf';

/**
 * Photos and reports attached to a claim. Renders nothing when the backend has documents switched off
 * (the list call answers 404), so the app works the same with or without S3.
 */
@Component({
  selector: 'app-claim-documents',
  imports: [DatePipe],
  template: `
    @if (available()) {
      <div class="card">
        <div class="head">
          <h2>Documents</h2>
          @if (canUpload()) {
            <label class="button secondary upload" [class.busy]="uploading()">
              {{ uploading() ? 'Uploading…' : 'Attach a file' }}
              <input type="file" [accept]="accept" (change)="upload($event)" [disabled]="uploading()" />
            </label>
          }
        </div>
        @for (d of documents(); track d.id) {
          <div class="doc">
            <button type="button" class="link name" (click)="download(d)">{{ d.fileName }}</button>
            <span class="muted small">
              {{ size(d.sizeBytes) }} · {{ who(d.uploadedBy) }} · {{ d.uploadedAt | date: 'd MMM y, HH:mm' }}
            </span>
          </div>
        } @empty {
          <p class="muted small">No documents yet. JPEG, PNG or PDF, up to 10 MB.</p>
        }
      </div>
    }
  `,
  styles: `
    .head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); }
    .head h2 { margin: 0; }
    .upload { position: relative; overflow: hidden; }
    .upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .upload.busy { opacity: 0.6; }
    .doc { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
    .doc:last-child { border-bottom: none; }
    .name { color: var(--accent); padding: 0; text-align: left; }
    .small { font-size: 0.85rem; }
    p { margin: var(--space-3) 0 0; }
  `,
})
export class ClaimDocumentsComponent {
  private readonly api = inject(DocumentsApi);
  private readonly banners = inject(ErrorBannerService);

  readonly claimId = input.required<string>();
  readonly canUpload = input(true);

  protected readonly available = signal(false);
  protected readonly documents = signal<ClaimDocument[]>([]);
  protected readonly uploading = signal(false);
  protected readonly accept = ACCEPT;
  protected readonly who = userName;

  protected size(bytes: number): string {
    return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  constructor() {
    effect(() => {
      const id = this.claimId();
      untracked(() => this.load(id));
    });
  }

  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    if (!ACCEPT.split(',').includes(file.type)) {
      this.banners.showProblem({ title: 'File type not supported', detail: 'Attach a JPEG, PNG or PDF file.' });
      return;
    }
    this.uploading.set(true);
    try {
      await this.api.upload(this.claimId(), file);
      this.banners.success(`${file.name} attached`);
      await this.load(this.claimId());
    } catch (e) {
      if (!(e instanceof HttpErrorResponse)) {
        this.banners.showProblem({ title: 'Upload failed', detail: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      this.uploading.set(false);
    }
  }

  protected async download(d: ClaimDocument): Promise<void> {
    try {
      // Not window.open: after an await the browser no longer counts this as the user's click and blocks the popup.
      // S3 answers with Content-Disposition: attachment, so the file downloads and this page stays where it is.
      location.assign(await this.api.downloadUrl(this.claimId(), d.id));
    } catch {
      // the interceptor shows the problem
    }
  }

  private async load(claimId: string): Promise<void> {
    try {
      this.documents.set(await this.api.list(claimId));
      this.available.set(true);
    } catch {
      this.available.set(false); // 404: documents are not enabled on this backend
    }
  }
}
