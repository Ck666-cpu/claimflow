#!/usr/bin/env bash
# Module 4: run ClaimFlow on a local kind cluster. Needs Docker, kind and kubectl (docs/learning/04-kubernetes.md).
# Stop the Docker Compose stack first (docker compose --profile app down): both use ports 8080, 8088 and 8180.
set -euo pipefail
cd "$(dirname "$0")/.."

CLUSTER=claimflow
IMAGES=(claimflow/claims-service:dev claimflow/notification-service:dev claimflow/web:dev)

if ! kind get clusters | grep -qx "$CLUSTER"; then
  echo "==> Creating kind cluster '$CLUSTER'"
  kind create cluster --config k8s/kind-config.yaml
fi

if [[ "${SKIP_BUILD:-}" != "1" ]]; then
  echo "==> Building images (Docker Compose builds them with the tags the manifests use)"
  docker compose --profile app build claims-service notification-service web
fi

echo "==> Loading images into the cluster's node (no registry needed)"
kind load docker-image --name "$CLUSTER" "${IMAGES[@]}"

echo "==> Applying manifests"
kubectl kustomize --load-restrictor LoadRestrictionsNone k8s | kubectl apply -f -

echo "==> Waiting for everything to be ready (first start pulls Postgres, Kafka and Keycloak images)"
kubectl -n claimflow rollout status statefulset/postgres --timeout=5m
kubectl -n claimflow rollout status statefulset/kafka --timeout=5m
kubectl -n claimflow rollout status deployment/keycloak --timeout=10m
kubectl -n claimflow rollout status deployment/claims-service --timeout=10m
kubectl -n claimflow rollout status deployment/notification-service --timeout=10m
kubectl -n claimflow rollout status deployment/web --timeout=5m

kubectl -n claimflow get pods -o wide
echo
echo "Open http://localhost:8088 and sign in as alice / password.  Keycloak admin: http://localhost:8180 (admin / admin)"
