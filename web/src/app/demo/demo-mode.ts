import { HttpErrorResponse, HttpHeaders, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, delay, from, mergeMap, of, throwError } from 'rxjs';
import type { DemoBackend, DemoState } from './demo-backend';

/** Set by angular.json `define`: true in the `demo` build, false in the others, absent in unit tests. */
declare const CLAIMFLOW_DEMO: boolean | undefined;
export const DEMO_MODE = typeof CLAIMFLOW_DEMO !== 'undefined' && CLAIMFLOW_DEMO === true;

const STORAGE_KEY = 'claimflow.demo.v1';
/** A short pause so loading states and double-click guards behave as they do against the real API. */
const LATENCY_MS = 120;

/**
 * The demo backend and its state, kept in this browser's localStorage. The backend is imported
 * lazily, so builds that talk to the real services never download it.
 */
@Injectable({ providedIn: 'root' })
export class DemoStore {
  private backend?: Promise<DemoBackend>;

  get(): Promise<DemoBackend> {
    this.backend ??= import('./demo-backend').then((m) => new m.DemoBackend(DemoStore.load() ?? m.seedState()));
    return this.backend;
  }

  save(backend: DemoBackend): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(backend.snapshot));
    } catch {
      // storage blocked or full: the demo still works until the page reloads
    }
  }

  /** Back to the seed data, as if the services had just started. */
  reset(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // nothing stored
    }
    location.reload();
  }

  private static load(): DemoState | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as DemoState) : null;
    } catch {
      return null; // unreadable: start again from the seed
    }
  }
}

/**
 * Answers /api calls from the in-browser demo backend instead of the network. Registered last, so
 * X-User-Id is already set and errors still pass through the problem interceptor (banners, 409 reloads).
 */
export const demoBackendInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) {
    return next(req);
  }
  const store = inject(DemoStore);
  const url = new URL(req.urlWithParams, location.origin);
  return from(store.get()).pipe(
    delay(LATENCY_MS),
    mergeMap((backend): Observable<HttpResponse<unknown>> => {
      const res = backend.handle({
        method: req.method,
        path: url.pathname,
        params: url.searchParams,
        body: req.body,
        userId: req.headers.get('X-User-Id'),
        idempotencyKey: req.headers.get('Idempotency-Key'),
      });
      if (req.method !== 'GET') {
        store.save(backend);
      }
      const headers = new HttpHeaders({ 'Content-Type': 'application/json' });
      if (res.status >= 400) {
        return throwError(() => new HttpErrorResponse({ error: res.body, status: res.status, headers, url: req.url }));
      }
      return of(new HttpResponse({ body: res.body, status: res.status, headers, url: req.url }));
    }),
  );
};
