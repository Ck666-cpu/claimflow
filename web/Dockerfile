# syntax=docker/dockerfile:1
# The Angular app served by nginx, which also proxies /api to the services (same origin: no CORS).
# Build context: web/. Runtime settings come from environment variables, so one image runs anywhere.

FROM node:22-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.29-alpine
# Where nginx forwards API calls (Docker Compose and Kubernetes service names)
ENV CLAIMS_API=http://claims-service:8080 \
    NOTIFICATIONS_API=http://notification-service:8081 \
    AUTH_MODE=oidc \
    AUTH_AUTHORITY=http://localhost:8180/realms/claimflow \
    AUTH_CLIENT_ID=claimflow-web \
    AUTH_AUDIENCE=""
# nginx's entrypoint fills ${...} in /etc/nginx/templates/*.template and runs /docker-entrypoint.d/*.sh
COPY docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 docker/40-write-config-json.sh /docker-entrypoint.d/40-write-config-json.sh
COPY --from=build /web/dist/web/browser /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1/ || exit 1
