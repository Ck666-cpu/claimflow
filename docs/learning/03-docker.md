# 3. Docker

## Run the whole stack

```bash
docker compose --profile app up -d --build     # first build takes a few minutes; later ones are quick
docker compose --profile app ps                # every container should say (healthy)
open http://localhost:8088                     # sign in as alice / password
docker compose --profile app logs -f claims-service
docker compose --profile app down              # add -v to also delete the database and Kafka volumes
```

| Container | Image | Port | Notes |
| --- | --- | --- | --- |
| postgres | `postgres:17-alpine` | 5432 | named volume `pg-data` |
| kafka | `apache/kafka:4.1.0` | 9092 | single KRaft broker, volume `kafka-data` |
| keycloak | `keycloak/keycloak:26.4` | 8180 | realm imported from `infra/keycloak` |
| claims-service | `claimflow/claims-service:dev` | 8080 | built from `claims-service/Dockerfile` |
| notification-service | `claimflow/notification-service:dev` | 8081 | built from `notification-service/Dockerfile` |
| web | `claimflow/web:dev` | 8088 | nginx: the Angular build + `/api` proxy |

## What the Dockerfiles teach

**Multi-stage builds.** The `build` stage has the JDK, Maven and all sources; the final stage starts again
from a JRE image and copies in only the result. Compilers and sources never ship.

**Layer caching.** Each instruction is a layer, reused until its inputs change. The POMs are copied and
`dependency:go-offline` runs *before* the sources are copied, so changing a `.java` file does not
re-download dependencies. `RUN --mount=type=cache,target=/root/.m2` keeps the Maven repository between builds
without storing it in any image.

**Spring Boot layered jars.** `java -Djarmode=tools -jar app.jar extract --layers` splits the fat jar into
`dependencies`, `spring-boot-loader`, `snapshot-dependencies` and `application`. They are copied in that
order, slowest-changing first, so a code change rebuilds and pushes only the small last layer. Compare
`docker history claimflow/claims-service:dev` before and after editing one class.

**Non-root.** `USER app` (uid 999): if the process is compromised it cannot write system files. Check with
`docker compose exec claims-service id`.

**Memory.** `-XX:MaxRAMPercentage=75` sizes the heap from the container's memory limit
(`docker run -m 512m …`), not from the host's RAM.

**Healthchecks.** `HEALTHCHECK` calls `/actuator/health/readiness`; Compose waits for `service_healthy`
before starting what depends on it (`depends_on: condition: service_healthy`). Kubernetes uses the same
endpoints as probes in module 4.

**Configuration from the environment.** The same image runs on a laptop, in Compose or in Kubernetes:
`DB_URL`, `KAFKA_BOOTSTRAP`, `JWT_*`, `AUTH_MODE` are environment variables (see the `${VAR:default}` in each
`application.yml`). For the web image, nginx fills `${CLAIMS_API}` into its config from a template, and
`docker/40-write-config-json.sh` writes `/config.json` from `AUTH_*` at start-up.

**Networking.** Containers reach each other by service name (`postgres:5432`, `kafka:29092`,
`keycloak:8080`) on the Compose network; ports under `ports:` are only for your browser and tools. Kafka has
two listeners for exactly this reason: `kafka:29092` inside, `localhost:9092` outside. Keycloak has the same
problem the other way round: the browser uses `localhost:8180`, the services `keycloak:8080`, hence
`JWT_ISSUER` and `JWT_JWK_SET_URI` differ (ADR-15).

## Try it

1. `docker compose --profile app up -d --build claims-service` after changing a log message: watch which
   build steps say `CACHED`.
2. `docker compose --profile app stop kafka`, submit a claim, then `start kafka`: the notification still
   arrives about 30 s later (the transactional outbox, `docs/events.md`).
3. Shrink the runtime image: switch the final stage to `eclipse-temurin:21-jre-alpine` (no `curl` there:
   use `wget -qO-` in the healthcheck, and `addgroup`/`adduser` instead of `groupadd`/`useradd`). Compare
   sizes with `docker images`.
4. Run `docker scout quickview claimflow/claims-service:dev` (free with a Docker account) or `trivy image …`
   to see known vulnerabilities in the base image.
