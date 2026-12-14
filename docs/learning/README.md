# Learning track

ClaimFlow doubles as a hands-on project for backend and platform basics. Each module adds one topic to the
real code, runs entirely on your own machine, and uses only free tools.

| # | Module | You learn | Free tools |
| --- | --- | --- | --- |
| 1 | [Testing with JUnit and JPA](01-testing.md) | Unit, slice and integration tests; Testcontainers | JUnit 5, Mockito, Spring test slices, Testcontainers |
| 2 | [Authentication with OAuth 2 / OIDC and JWT](02-auth.md) | Tokens, issuers, signature checks, roles from claims | Keycloak (local), Auth0 free plan (optional) |
| 3 | [Docker](03-docker.md) | Images, layers, non-root, healthchecks, compose | Docker Engine / Docker Desktop (personal use) |
| 4 | [Kubernetes](04-kubernetes.md) | Deployments, Services, probes, ConfigMaps, Secrets, Ingress | kind, kubectl |
| 5 | [Terraform and AWS basics](05-terraform-aws.md) | Infrastructure as code, plan/apply, state, drift; S3, IAM, pre-signed URLs | Terraform, Moto (local AWS emulator) |

Modules build on each other in order. Each page says what changed in the code, how to run it, and what to try.
