import { HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { ErrorBannerService, ProblemDetail } from './error-banner.service';
import { SessionService } from './session.service';

/**
 * Identifies the caller on /api calls: the access token (OIDC mode, ADR-15) or the selected demo user's
 * X-User-Id (header mode, ADR-9). Never sent to other origins, so the token cannot leak to a third party.
 */
export const userIdInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) {
    return next(req);
  }
  const auth = inject(AuthService);
  if (auth.oidc) {
    const token = auth.accessToken();
    return next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
  }
  const user = inject(SessionService).user();
  return next(user ? req.clone({ setHeaders: { 'X-User-Id': user.id } }) : req);
};

/** Statuses the caller handles itself, without a banner (e.g. 404 = "feature not enabled"). */
export const QUIET_STATUSES = new HttpContextToken<number[]>(() => []);

/**
 * Turns every error response into a ProblemDetail banner, then rethrows so the caller can react
 * (e.g. reload a claim on 409). Errors are never swallowed.
 */
export const problemInterceptor: HttpInterceptorFn = (req, next) => {
  const banners = inject(ErrorBannerService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && !req.context.get(QUIET_STATUSES).includes(err.status)) {
        banners.showProblem(toProblem(err));
      }
      return throwError(() => err);
    }),
  );
};

export function toProblem(err: HttpErrorResponse): ProblemDetail {
  if (err.status === 0) {
    return { status: 0, title: 'Cannot reach the server', detail: `${err.url ?? 'The API'} is not responding. Is the service running?` };
  }
  const body = err.error;
  if (body && typeof body === 'object' && ('title' in body || 'detail' in body)) {
    return body as ProblemDetail;
  }
  return { status: err.status, title: `Error ${err.status}`, detail: err.statusText || err.message };
}
