# 2. Authentication with OAuth 2, OpenID Connect and JWT

## The big picture

```
 Browser (Angular)                 Keycloak (identity provider)           claims-service / notification-service
 ─────────────────                 ────────────────────────────           ─────────────────────────────────────
 1. "Sign in"  ── redirect ──────▶ login page (username + password)
                                   2. checks the password
 3. /auth/callback?code=… ◀──────  redirect back with a one-time code
 4. code + PKCE verifier ────────▶ token endpoint
 5. ◀──────── ID token + access token (JWT) + refresh token
 6. GET /api/… Authorization: Bearer <access token> ─────────────────▶ 7. verify signature with Keycloak's
                                                                           public keys (JWKS), iss, aud, exp
                                                                        8. sub → app user → role checks
```

- **OAuth 2** is about *delegated access*: the app gets an **access token** to call an API.
- **OpenID Connect (OIDC)** adds *login* on top: an **ID token** says who signed in.
- A **JWT** is `header.payload.signature`, each part base64url. Anyone can read the payload; only the
  identity provider's private key can produce a valid signature. Paste a token into a decoder to look.
- **Authorization Code + PKCE** is the flow for browser apps: no client secret (a browser cannot keep one),
  and PKCE stops a stolen code from being exchanged by anyone but the app that started the login.

## What is in the repo

| Piece | Where | What it does |
| --- | --- | --- |
| Keycloak | `docker-compose.yml`, `infra/keycloak/claimflow-realm.json` | Realm `claimflow`, roles CLAIMANT / OFFICER / LEAD, the 5 demo users (password `password`) with the **same ids** as the seed data, public client `claimflow-web` with PKCE, an audience mapper (`aud: claimflow-api`) and a `roles` claim |
| Resource server | `claims-service/.../shared/SecurityConfig.java`, `notification-service/.../SecurityConfig.java` | Every `/api` call needs a valid Bearer token; `/api/v1/metrics/exposure` needs `ROLE_LEAD` from the token |
| Token → user | `CurrentUserArgumentResolver` | `sub` → row in `users`; the **database** role is what the services check |
| Login in the browser | `web/src/app/core/auth.service.ts` (oidc-client-ts) | Redirect login, callback, silent renewal with the refresh token, sign-out at Keycloak |
| Runtime config | `web/public/config.json` | Which identity provider; change it without rebuilding |
| Old stub | `AUTH_MODE=header` | `X-User-Id` header, used by the slice/integration tests and the Cloudflare demo |

## Run it

```bash
docker compose up -d postgres kafka keycloak     # Keycloak on http://localhost:8180 (admin / admin)
mvn -pl claims-service spring-boot:run           # AUTH_MODE defaults to jwt
mvn -pl notification-service spring-boot:run
cd web && npm start                              # http://localhost:4200 → Sign in → alice / password
```

## Look inside a token

```bash
# In the browser dev tools, Application → Session storage → oidc.user:… → access_token. Then:
TOKEN=eyJ...
echo $TOKEN | cut -d. -f2 | base64 -d 2>/dev/null; echo     # header.PAYLOAD.signature
curl -i -H "Authorization: Bearer $TOKEN" localhost:8080/api/v1/claims/mine       # 200
curl -i -H "Authorization: Bearer $TOKEN" localhost:8080/api/v1/metrics/exposure  # 403 for alice (not LEAD)
curl -i localhost:8080/api/v1/claims/mine                                          # 401 + WWW-Authenticate: Bearer
```

Experiments, each checked while building this module:
- Change one character of the payload (for example `"roles":["LEAD"]`) and send it: **401 Invalid
  signature**. The payload is readable, not writable.
- Wait 5 minutes without the app open (Keycloak's access token lifespan is 300 s) and replay the token:
  **401 Jwt expired**. The app itself renews the token in the background with the refresh token.
- The old `X-User-Id` header is ignored in jwt mode: 401.

## Two layers of authorization

1. **Token claims at the edge** (`SecurityConfig`): cheap, before any database call. Only coarse rules,
   for example "exposure needs LEAD".
2. **The app's own data** (`ClaimService`): "an officer may only settle claims assigned to them" needs the
   claim, so it lives in the service and uses the role stored in `users`. A token can never grant more
   than the database says.

## Tests

- `ClaimControllerJwtTest`, `NotificationControllerJwtTest`: `jwt()` from spring-security-test puts an
  already-verified token in the security context. They check 401 without a token, `sub` → user, a non-UUID
  `sub` (what Auth0 sends) → 401, roles → 403, and that a forged `X-User-Id` header loses to the token.
- Signature, issuer, audience and expiry checks are Spring Security's own; the experiments above exercise
  them against the real Keycloak.

## Optional: Auth0 instead of Keycloak (free plan, cloud)

Auth0's free plan works with the same code; only configuration changes. It is not local: you need an Auth0
account and internet access. (Not run while building this module, so treat the steps as a guide.)

1. **Applications → APIs → Create API**: identifier `claimflow-api`, signing RS256.
2. **Applications → Create Application → Single Page Application**. Allowed callback URLs
   `http://localhost:4200/auth/callback`, logout URLs `http://localhost:4200/login`, web origins
   `http://localhost:4200`.
3. **User Management → Users**: create the users; for each, set *app_metadata* to
   `{"claimflow_id": "00000000-0000-0000-0000-000000000001", "roles": ["CLAIMANT"]}` (ids from the seed).
4. **Actions → Library → Build Custom → Login / Post Login**: Auth0's `sub` looks like `auth0|65f…`, not
   our UUID, and custom claims must be namespaced:
   ```js
   exports.onExecutePostLogin = async (event, api) => {
     const ns = 'https://claimflow.example/';
     const meta = event.user.app_metadata || {};
     for (const set of [api.accessToken, api.idToken]) {
       set.setCustomClaim(ns + 'user_id', meta.claimflow_id);
       set.setCustomClaim(ns + 'roles', meta.roles || []);
     }
   };
   ```
   Deploy it and add it to the Login flow.
5. Backend environment (both services):
   ```bash
   JWT_ISSUER=https://YOUR_TENANT.auth0.com/          # trailing slash: Auth0's iss has one
   JWT_JWK_SET_URI=https://YOUR_TENANT.auth0.com/.well-known/jwks.json
   JWT_AUDIENCE=claimflow-api
   JWT_USER_ID_CLAIM=https://claimflow.example/user_id
   JWT_ROLES_CLAIM=https://claimflow.example/roles
   ```
6. `web/public/config.json`:
   ```json
   { "auth": { "mode": "oidc", "authority": "https://YOUR_TENANT.auth0.com", "clientId": "<SPA client id>",
               "audience": "claimflow-api", "scope": "openid profile email offline_access",
               "userIdClaim": "https://claimflow.example/user_id", "rolesClaim": "https://claimflow.example/roles" } }
   ```
   `audience` matters: without it Auth0 returns an opaque access token instead of a JWT for your API.

## Try it

1. In the Keycloak admin console, give `raj` the `LEAD` role as well, sign in as Raj and open
   `/work/dashboard`. The **token** now says LEAD, but the app still treats Raj as a claimant, because the
   services read the role from the `users` table. Which layer would you change, and why?
2. Set `"accessTokenLifespan": 60` in the realm file, recreate the Keycloak container, and watch the network
   tab: a call to `/token` with `grant_type=refresh_token` appears about every minute.
3. Remove the audience mapper from the client and sign in again: every API call fails with 401
   (`aud` no longer contains `claimflow-api`). That check stops a token issued for another app from
   being replayed against this one.
