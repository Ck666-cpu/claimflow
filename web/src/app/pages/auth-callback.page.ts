import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';

/** Where the identity provider sends the browser back after login, with ?code=…&state=… in the URL. */
@Component({
  selector: 'app-auth-callback-page',
  imports: [RouterLink],
  template: `
    @if (error(); as e) {
      <div class="card empty-state">
        <strong>Sign-in did not complete.</strong>
        <span class="muted">{{ e }}</span>
        <a routerLink="/login">Try again</a>
      </div>
    } @else {
      <p class="muted">Signing you in…</p>
    }
  `,
})
export class AuthCallbackPage {
  protected readonly error = signal<string | null>(null);

  constructor() {
    const router = inject(Router);
    inject(AuthService)
      .completeLogin()
      .then((next) => router.navigateByUrl(next, { replaceUrl: true }))
      .catch((e: unknown) => this.error.set(e instanceof Error ? e.message : String(e)));
  }
}
