# 4. Kubernetes (local, with kind)

> **Status.** The manifests render with Kustomize and pass strict schema validation (`kubeconform -strict`,
> 17 resources), the images were built and the services were checked with a read-only root filesystem, as
> the manifests require. The cluster itself could not be started in the environment these files were written
> in (nested containers are not supported there), so your first `./k8s/up.sh` is the first real run. If a pod
> does not become ready, the "Debugging" section below is exactly the right exercise.

## Install (free)

- Docker Desktop (free for personal use) or Docker Engine
- [kind](https://kind.sigs.k8s.io/docs/user/quick-start/#installation): Kubernetes nodes as Docker containers
- [kubectl](https://kubernetes.io/docs/tasks/tools/)
- Optional: [k9s](https://k9scli.io/), a terminal UI that makes the next sections much easier to watch

Give Docker at least 6 GB of memory (Docker Desktop → Settings → Resources): Kafka, Keycloak and two JVMs.

## Run

```bash
docker compose --profile app down     # frees ports 8080, 8088, 8180
./k8s/up.sh                           # cluster + build + kind load + apply + wait
open http://localhost:8088            # alice / password
./k8s/down.sh                         # delete the cluster (and its data)
```

`SKIP_BUILD=1 ./k8s/up.sh` re-applies without rebuilding the images.

## What is in `k8s/`

| File | Objects | Concepts |
| --- | --- | --- |
| `kind-config.yaml` | the cluster | one node; `extraPortMappings` expose NodePorts on the host |
| `kustomization.yaml` | ConfigMap and Secret generators | one place for settings; hashed names roll Deployments when content changes |
| `postgres.yaml`, `kafka.yaml` | StatefulSet + Service | stable identity and a PersistentVolumeClaim per pod |
| `keycloak.yaml` | Deployment + NodePort Service | realm JSON mounted from a ConfigMap; startup / readiness probes |
| `claims-service.yaml` | Deployment (2 replicas) + NodePort Service | rolling updates, probes, requests/limits, non-root, read-only root filesystem |
| `notification-service.yaml` | Deployment + ClusterIP Service | internal-only service |
| `web.yaml` | Deployment + NodePort Service | nginx proxies `/api` to the services by DNS name |

How traffic flows: browser → `localhost:8088` → kind node port `30088` → Service `web` → a `web` pod →
nginx → `http://claims-service:8080` (cluster DNS) → one of the two claims-service pods.

## Concepts to look at while it runs

```bash
kubectl config set-context --current --namespace claimflow
kubectl get pods,svc,pvc                       # what is running, how it is exposed, what storage it holds
kubectl describe pod -l app=claims-service     # events: scheduling, image, probes, restarts
kubectl logs -f deploy/claims-service          # logs of one pod of the Deployment
kubectl get endpointslices -l kubernetes.io/service-name=claims-service   # which pod IPs the Service balances to
kubectl exec -it postgres-0 -- psql -U claimflow -c 'select reference_no, status from claims'
```

- **Pods are cattle.** `kubectl delete pod -l app=claims-service --wait=false` and keep using the app: the
  Deployment starts replacements and the Service only routes to pods whose readiness probe passes.
- **Probes.** `startupProbe` gives the JVM up to 3 minutes; `livenessProbe` restarts a hung process;
  `readinessProbe` takes a pod out of the Service while its database or Kafka connection is down. Try
  `kubectl scale statefulset kafka --replicas 0` and watch `kubectl get pods -w`: the services stay alive
  but are they still ready? (Spring Boot's readiness group decides; look at `/actuator/health/readiness`.)
- **Rolling update.** Change a log line, rebuild only that image and run
  `kind load docker-image claimflow/claims-service:dev --name claimflow && kubectl rollout restart deploy/claims-service`,
  then `kubectl rollout status deploy/claims-service`. `maxUnavailable: 0` means there is never fewer than two
  ready pods during the update. `kubectl rollout undo` goes back.
- **Config.** Edit a literal under `configMapGenerator` in `kustomization.yaml` and re-apply: the ConfigMap
  gets a new hashed name, so both Deployments roll out with the new value. Plain ConfigMaps do not do that.
- **Resources.** `requests` are what the scheduler reserves; `limits.memory` is where the kernel kills the
  container (OOMKilled). The JVM heap is 75 % of the limit. Lower the limit to 300Mi and see what happens.
- **Security context.** `runAsNonRoot`, no privilege escalation, and a read-only root filesystem with only
  `/tmp` writable (an `emptyDir` volume).
- **The `KAFKA_PORT` gotcha.** Kubernetes injects `<SERVICE>_PORT=tcp://…` variables for every Service; the
  Kafka image treats any `KAFKA_*` variable as config. `enableServiceLinks: false` in `kafka.yaml` is the fix.

## Debugging checklist

| Symptom | Look at |
| --- | --- |
| `ImagePullBackOff` for `claimflow/*` | The image was not loaded: `kind load docker-image … --name claimflow`; `imagePullPolicy` must not be `Always` |
| `Pending` | `kubectl describe pod`: not enough memory for the requests, or a PVC that is not bound |
| `CrashLoopBackOff` | `kubectl logs <pod> --previous`: the last crash's output |
| `Running` but `0/1 READY` | `kubectl describe pod` → probe failures; `kubectl exec <pod> -- curl -s localhost:8080/actuator/health` |
| 401 on every API call | The services cannot fetch Keycloak's keys: `kubectl logs deploy/claims-service | grep -i jwk`; is the keycloak pod ready? |

## Next steps (free)

- **Ingress / Gateway API** instead of NodePorts. The widely used ingress-nginx controller has been retired;
  use a Gateway API implementation such as Envoy Gateway or Traefik, with `HTTPRoute`s for `/` and `/api`.
- **Helm**: package these manifests as a chart with values per environment.
- **Operators**: Strimzi for Kafka, CloudNativePG for Postgres, the Keycloak operator.
