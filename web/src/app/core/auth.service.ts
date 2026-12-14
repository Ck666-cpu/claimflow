import { Injectable, inject } from '@angular/core';
import { User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { DEMO_MODE } from '../demo/demo-mode';
import { SessionService } from './session.service';
import { DemoUser, Role } from './users';

/**
 * Runtime settings from /config.json, so one build works against any identity provider: Docker and
 * Kubernetes replace the file instead of rebuilding the app.
 *   mode "oidc":   sign in at the identity provider (Keycloak locally, or Auth0), send its access token.
 *   mode "header": pick a demo user, send X-User-Id (the backend must run with AUTH_MODE=header).
 */
export interface AuthConfig {
  mode: 'oidc' | 'header';
  authority?: string;
  clientId?: string;
  scope?: string;
  /** Auth0 only: the API identifier, so Auth0 issues a JWT access token for it. */
  audience?: string;
  /** Claim holding the role names (default "roles"; Auth0 needs a namespaced custom claim). */
  rolesClaim?: string;
  /** Claim holding the app's user id (default "sub"). */
  userIdClaim?: string;
}

const HEADER_MODE: AuthConfig = { mode: 'header' };
const ROLES: Role[] = ['CLAIMANT', 'OFFICER', 'LEAD'];

/**
 * OpenID Connect sign-in with the Authorization Code flow and PKCE, through oidc-client-ts.
 * The browser is redirected to the identity provider's login page and comes back to /auth/callback with a
 * one-time code; the library swaps it (plus the PKCE verifier) for an ID token and an access token, keeps
 * them in sessionStorage, and renews the access token with the refresh token before it expires.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly session = inject(SessionService);
  private manager: UserManager | null = null;
  private user: User | null = null;
  private _config: AuthConfig = HEADER_MODE;

  get config(): AuthConfig {
    return this._config;
  }

  get oidc(): boolean {
    return this._config.mode === 'oidc';
  }

  /** Called once before the first route is resolved (provideAppInitializer). */
  async init(): Promise<void> {
    this._config = DEMO_MODE ? HEADER_MODE : await loadConfig();
    if (!this.oidc) {
      return;
    }
    const c = this._config;
    this.manager = new UserManager({
      authority: c.authority!,
      client_id: c.clientId!,
      redirect_uri: `${location.origin}/auth/callback`,
      post_logout_redirect_uri: `${location.origin}/login`,
      response_type: 'code', // Authorization Code flow; oidc-client-ts always adds PKCE
      scope: c.scope ?? 'openid profile email',
      extraQueryParams: c.audience ? { audience: c.audience } : {},
      automaticSilentRenew: true,
      userStore: new WebStorageStateStore({ store: sessionStorage }),
    });
    this.manager.events.addUserLoaded((u) => this.setUser(u));
    this.manager.events.addUserSignedOut(() => this.setUser(null));
    this.manager.events.addAccessTokenExpired(() => this.setUser(null));
    const stored = await this.manager.getUser();
    this.setUser(stored && !stored.expired ? stored : null);
  }

  /** Off to the identity provider's login page; it comes back to /auth/callback. */
  login(returnUrl = '/'): Promise<void> {
    return this.manager!.signinRedirect({ state: { returnUrl } });
  }

  /** On /auth/callback: exchange the code for tokens. Returns where to go next. */
  async completeLogin(): Promise<string> {
    const user = await this.manager!.signinRedirectCallback();
    this.setUser(user);
    const returnUrl = (user.state as { returnUrl?: string } | undefined)?.returnUrl;
    return returnUrl && returnUrl !== '/' ? returnUrl : this.session.home();
  }

  /** Ends the session at the identity provider too, so the next login asks for a password again. */
  async logout(): Promise<void> {
    if (!this.manager) {
      return;
    }
    const idToken = this.user?.id_token;
    await this.manager.removeUser();
    this.setUser(null);
    await this.manager.signoutRedirect({ id_token_hint: idToken });
  }

  /** The current access token, for the Authorization header. */
  accessToken(): string | null {
    return this.user && !this.user.expired ? this.user.access_token : null;
  }

  private setUser(user: User | null): void {
    this.user = user;
    this.session.setSignedIn(user ? toAppUser(user, this._config) : null);
  }
}

/** Reads who the token says this is. The backend never trusts this: it re-reads the verified token. */
function toAppUser(user: User, config: AuthConfig): DemoUser | null {
  const claims = user.profile as Record<string, unknown>;
  const id = String(claims[config.userIdClaim ?? 'sub'] ?? '');
  const roleClaim = claims[config.rolesClaim ?? 'roles'];
  const roles = Array.isArray(roleClaim) ? roleClaim.map(String) : [];
  const role = ROLES.find((r) => roles.includes(r));
  if (!id || !role) {
    return null; // signed in, but not a ClaimFlow user: the login page explains
  }
  const name = String(claims['name'] ?? claims['preferred_username'] ?? claims['email'] ?? 'Signed in');
  return { id, name, role };
}

async function loadConfig(): Promise<AuthConfig> {
  try {
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (res.ok) {
      const body = (await res.json()) as { auth?: AuthConfig };
      if (body.auth?.mode === 'oidc' && body.auth.authority && body.auth.clientId) {
        return body.auth;
      }
    }
  } catch {
    // no config: fall back to the demo-user picker
  }
  return HEADER_MODE;
}
