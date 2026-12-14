output "bucket" {
  value = aws_s3_bucket.documents.bucket
}

output "bucket_arn" {
  value = aws_s3_bucket.documents.arn
}

output "claims_service_access_key_id" {
  value = aws_iam_access_key.claims_service.id
}

output "claims_service_secret_access_key" {
  value     = aws_iam_access_key.claims_service.secret
  sensitive = true # hidden in plan/apply output; `terraform output -raw claims_service_secret_access_key` shows it
}

# Settings for claims-service, written where docker compose picks them up (see docker-compose.yml, env_file).
# The file is git-ignored: it contains a secret.
resource "local_sensitive_file" "claims_service_env" {
  filename        = "${path.module}/generated/documents.env"
  file_permission = "0600"
  content         = <<-EOT
    DOCUMENTS_ENABLED=true
    DOCUMENTS_BUCKET=${aws_s3_bucket.documents.bucket}
    AWS_REGION=${var.region}
    AWS_ACCESS_KEY_ID=${aws_iam_access_key.claims_service.id}
    AWS_SECRET_ACCESS_KEY=${aws_iam_access_key.claims_service.secret}
  EOT
}
