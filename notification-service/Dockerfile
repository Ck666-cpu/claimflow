# syntax=docker/dockerfile:1
# Build context is the repo root (see docker-compose.yml). Module 3 explains each step: docs/learning/03-docker.md

# ---- build stage: JDK + Maven, thrown away after the build ------------------------------------------------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
# POMs first: the dependency layer is rebuilt only when a POM changes, not on every code change
COPY pom.xml .
COPY claims-service/pom.xml claims-service/
COPY notification-service/pom.xml notification-service/
# The cache mount keeps ~/.m2 between builds without putting it in any image layer
RUN --mount=type=cache,target=/root/.m2 mvn -q -B -pl notification-service -am dependency:go-offline
COPY notification-service/src notification-service/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -B -pl notification-service -am package -DskipTests \
 && java -Djarmode=tools -jar notification-service/target/notification-service-*.jar extract --layers --launcher --destination /layers

# ---- runtime stage: JRE only, non-root -------------------------------------------------------------------------
FROM eclipse-temurin:21-jre
RUN groupadd --system app && useradd --system --gid app --no-create-home app
WORKDIR /app
# One layer per rate of change: libraries rarely change, our classes on every build, so a rebuild ships only the last
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
USER app
EXPOSE 8081
# Size the heap from the container's memory limit, not the host's
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=6 \
  CMD curl -fsS http://localhost:8081/actuator/health/readiness || exit 1
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
