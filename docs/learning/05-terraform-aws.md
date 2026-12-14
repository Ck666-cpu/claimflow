# 5. Terraform and AWS basics (locally)

Real AWS APIs, no AWS account, no bill: Terraform's official AWS provider talks to **Moto**, an open-source
(Apache-2.0) AWS emulator running in Docker. The feature it powers is real: **claim documents**, photos and
PDFs attached to a claim, stored in S3.

> Alternatives: LocalStack is the best-known emulator and covers more services, but check its current
> free-plan terms (account, auth token) before you rely on it. MinIO is S3-only.

## Install (free)

- [Terraform](https://developer.hashicorp.com/terraform/install) (or [OpenTofu](https://opentofu.org/), the
  open-source fork; the same files work)
- Optional: the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), to look
  around: `aws --endpoint-url http://localhost:4566 s3 ls`

## Run

```bash
docker compose up -d aws                       # the emulator on http://localhost:4566
cd infra/terraform
terraform init                                 # downloads the providers, writes .terraform.lock.hcl (commit it)
terraform plan                                 # 11 to add
terraform apply                                # type yes
terraform output                               # bucket, ARN, access key id (the secret is hidden)
cd ../..
docker compose --profile app up -d --build     # claims-service reads infra/terraform/generated/documents.env
```

Open a claim as alice → **Documents** → *Attach a file*. Running the services with `mvn spring-boot:run`
instead? Load the same settings first: `set -a; . infra/terraform/generated/documents.env; set +a`.

## What Terraform creates (`infra/terraform/`)

| File | Resources | AWS concept |
| --- | --- | --- |
| `providers.tf` | the `aws` provider with `endpoints { s3, iam, sts }` | one provider, any AWS-compatible API |
| `s3.tf` | bucket, versioning, SSE-S3 encryption, public access block, CORS, lifecycle | S3 is private by default; every feature is a separate resource |
| `iam.tf` | IAM user, a policy from `aws_iam_policy_document`, attachment, access key | least privilege: `s3:PutObject`/`GetObject` on `claims/*` only |
| `outputs.tf` | outputs, and `generated/documents.env` via the `local` provider | sensitive outputs; handing values to another tool |

## How the feature uses S3: pre-signed URLs

```
Browser                          claims-service                         S3 (bucket claimflow-documents)
1. POST …/documents/upload-url ─▶ checks access + type, saves PENDING,
                                  signs a PUT URL (5 min, one key) ──┐
2. ◀── { uploadUrl } ─────────────────────────────────────────────────┘
3. PUT <file> ───────────────────────────────────────────────────────▶ stores claims/<claim>/<doc>/<name>
4. POST …/documents/{id}/complete ▶ HEAD the object: exists? ≤ 10 MB? ─▶
                                  marks UPLOADED
5. GET …/download-url ──────────▶ signs a GET URL ──▶ browser downloads straight from S3
```

- The file bytes never pass through claims-service: it scales with no extra memory or bandwidth.
- The URL *is* the permission: it is signed with the service's IAM key, names one bucket, one key, one method,
  one content type, and expires after 5 minutes. The app's own access rules run before anything is signed.
- **CORS** (`aws_s3_bucket_cors_configuration`) is what lets a page on `localhost:4200`/`8088` PUT to
  `localhost:4566`. Remove it, `terraform apply`, and watch the browser console when uploading.
- Code: `claims-service/.../documents/` (AWS SDK for Java v2: `S3Client`, `S3Presigner`), tested end to end
  in `DocumentsIT` against Moto in Testcontainers; UI in `web/src/app/shared/claim-documents.component.ts`.

## Terraform concepts to try

1. **Plan before apply.** Change `noncurrent_days` to 30 and run `terraform plan`: `~ update in-place`, only
   that resource. Change `bucket_name`: `-/+ destroy and then create replacement`. Read plans carefully.
2. **State.** `terraform state list`, `terraform state show aws_s3_bucket.documents`. The state file maps your
   code to real resource ids. It is git-ignored here; teams keep it remotely (an S3 bucket with locking).
3. **Drift.** The emulator keeps everything in memory. `docker compose restart aws`, then `terraform plan`:
   *"Objects have changed outside of Terraform … has been deleted"*. `terraform apply` puts it all back.
   (Then restart claims-service: the IAM access key is new.)
4. **Another drift.** Add `default_tags { tags = { project = "claimflow" } }` to the provider, apply, and plan
   again: the emulator does not return S3 bucket tags, so Terraform wants to "fix" them on every plan. Real AWS
   would not. Knowing whether drift is real or a quirk is a large part of operating Terraform.
5. **Variables.** `terraform apply -var 'allowed_origins=["http://localhost:4200"]'`, or a `terraform.tfvars`.
6. **Destroy.** `terraform destroy` removes all 11 resources (`force_destroy` lets it delete a non-empty bucket).

## AWS basics this covers

- **S3**: buckets and keys (no real folders: `claims/…/` is just a key prefix), versioning, encryption at rest,
  blocking public access, lifecycle rules, CORS, pre-signed URLs.
- **IAM**: users, policies, attachments, access keys; actions, resources (ARNs) and conditions
  (`s3:prefix`). The emulator does not enforce IAM by default, so this policy is a lesson for real AWS, where it
  is the only thing between a leaked key and every other bucket in the account.
- **Credentials**: the SDK's default chain reads `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`. On AWS itself you
  would use no keys at all: an IAM role for the EC2 instance, ECS task or EKS pod (IRSA / Pod Identity).

## Going to real AWS later (not free beyond the free tier)

Remove the `endpoints` block and the `skip_*` flags, use your own credentials (`aws configure`), pick a globally
unique `bucket_name`, set `DOCUMENTS_ENDPOINT=` and `DOCUMENTS_PUBLIC_ENDPOINT=` empty, and set a billing alarm
first. Small S3 usage fits AWS's free tier, but check its current terms.
