import { Component, input } from '@angular/core';

/** Grey placeholder rows while a list or page loads, so the layout does not jump when data arrives. */
@Component({
  selector: 'app-skeleton-rows',
  host: { role: 'status', 'aria-label': 'Loading' },
  template: `
    <div class="card skeleton">
      @for (r of rowsArray(); track $index) {
        <div class="row"><span></span><span></span><span></span><span class="short"></span></div>
      }
    </div>
  `,
  styles: `
    .skeleton {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .row {
      display: grid;
      grid-template-columns: 1.2fr 1fr 1fr 0.6fr;
      gap: var(--space-4);
    }
    span {
      height: 12px;
      border-radius: 6px;
      background: linear-gradient(90deg, var(--bg) 0%, var(--border) 50%, var(--bg) 100%);
      background-size: 200% 100%;
      animation: shimmer 1.4s ease-in-out infinite;
    }
    .short {
      width: 60%;
    }
    @keyframes shimmer {
      from {
        background-position: 200% 0;
      }
      to {
        background-position: -200% 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      span {
        animation: none;
      }
    }
  `,
})
export class SkeletonRowsComponent {
  readonly rows = input(4);
  protected rowsArray(): number[] {
    return Array.from({ length: this.rows() });
  }
}
