#!/bin/sh
# Writes /config.json from AUTH_* environment variables, so the same image can point at any identity provider.
set -eu
audience=""
if [ -n "${AUTH_AUDIENCE:-}" ]; then audience=", \"audience\": \"${AUTH_AUDIENCE}\""; fi
cat > /usr/share/nginx/html/config.json <<JSON
{ "auth": { "mode": "${AUTH_MODE}", "authority": "${AUTH_AUTHORITY}", "clientId": "${AUTH_CLIENT_ID}",
            "scope": "openid profile email"${audience} } }
JSON
echo "config.json: mode=${AUTH_MODE} authority=${AUTH_AUTHORITY}"
