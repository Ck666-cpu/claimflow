# 1. Testing with JUnit and JPA

## The test pyramid in this repo

| Kind | Example | Starts | Speed | Run with |
| --- | --- | --- | --- | --- |
| Plain unit test | `ClaimTest`, `ClaimStatusTest` | Nothing: `new Claim(...)` | ms | `mvn test` |
| Unit test with mocks | `ClaimServiceTest` | Mockito mocks for repositories | ms | `mvn test` |
| Web slice | `ClaimControllerTest` (`@WebMvcTest`) | MVC only: controller, exception handler, argument resolver | ~3 s | `mvn test` |
| JPA slice | `ClaimRepositoryIT` (`@DataJpaTest`) | Entities, repositories, Flyway, real Postgres container | ~8 s | `mvn verify` |
| Full integration | `MetricsIT`, `ClaimEventsKafkaIT`, `NotificationFlowIT` (`@SpringBootTest`) | Whole app, Postgres and Kafka containers | 10–25 s | `mvn verify` |

Classes ending in `Test` run in `mvn test` (Surefire). Classes ending in `IT` need Docker and run in
`mvn verify` (Failsafe). Run one class: `mvn -pl claims-service test -Dtest=ClaimControllerTest`, or
`mvn -pl claims-service verify -Dit.test=ClaimRepositoryIT -Dtest=NONE -Dsurefire.failIfNoSpecifiedTests=false`.

## JPA: `ClaimRepositoryIT`

- `@DataJpaTest` starts only persistence: entities, Spring Data repositories, Flyway, `TestEntityManager`.
  Every test runs in a transaction that is **rolled back**, so each one sees the same seed data.
- `@AutoConfigureTestDatabase(replace = NONE)` keeps the real Postgres. The default would swap in an
  in-memory database, which would not have our `claim_reference_seq` sequence or Postgres types.
- `@Testcontainers` + `@Container` + `@ServiceConnection` start `postgres:17-alpine` once for the class and
  point the datasource at it; no URL or password in the test.
- What it checks: the derived queries (`findByStatusAndAssigneeIdIsNullOrderBySubmittedAtAsc` → correct rows
  and order), the native `nextval` query, that saving a `Claim` **cascades** its history and information
  requests, that `@Version` goes up on update, and that a stale copy fails with
  `ObjectOptimisticLockingFailureException` (the SQL is `UPDATE … WHERE id = ? AND version = ?`).
- `em.clear()` before re-reading matters: without it, `findById` returns the object already in memory and
  you would not be testing the database at all.

## JUnit + MockMvc: `ClaimControllerTest`

- `@WebMvcTest(ClaimController.class)` starts the MVC layer for one controller. Services are replaced by
  `@MockitoBean` mocks, so the test is about HTTP only: 201 + `Location` vs 200 on an idempotent replay,
  401/403/404/409 problem details, and bean validation errors listed per field.
- Pattern: *arrange* (`when(service.settle(...)).thenThrow(new StaleClaimException(3, 4))`), *act*
  (`mvc.perform(post(...))`), *assert* (`status().isConflict()`, `jsonPath("$.detail")`).
- `verifyNoInteractions(service)` proves invalid input is rejected **before** the service is called.

## Messaging: `NotificationFlowIT`

- Real Kafka (`apache/kafka:4.1.0`) and Postgres containers, the real listener and error handler.
- Sends the same event twice → exactly one notification (dedupe on `event_id`).
- Sends a non-JSON record → it lands on `claims.events.DLT`, and the next valid record on the same
  partition is still processed.
- Listeners run on their own thread, so the test **polls** until the result appears rather than asserting
  straight away. A fixed `sleep` alone makes tests slow and flaky.

## Try it

1. Break something on purpose: remove `OrderBySubmittedAtAsc` from a repository method and run
   `ClaimRepositoryIT`. Read the failure message.
2. Add a test to `ClaimControllerTest` for `POST /claims/{id}/withdraw` returning 403 when the service throws
   `ForbiddenException`.
3. Comment out `addNotRetryableExceptions` in `KafkaConfig` and time `NotificationFlowIT`: the poison record is
   now retried 3 times before reaching the DLT.
