# Module 5: the real AWS provider, pointed at a local emulator. The same resources would create real
# infrastructure if you removed the endpoint overrides and used real credentials, so read before you do that.
provider "aws" {
  region     = var.region
  access_key = var.aws_access_key
  secret_key = var.aws_secret_key

  # A local emulator has no real account behind it: skip the checks that would call real AWS
  skip_credentials_validation = true
  skip_requesting_account_id  = true
  skip_metadata_api_check     = true
  s3_use_path_style           = true # http://localhost:4566/<bucket>/<key>; no wildcard DNS needed

  endpoints {
    s3  = var.aws_endpoint
    iam = var.aws_endpoint
    sts = var.aws_endpoint
  }

  # On real AWS you would add default_tags { tags = { project = "claimflow" } } here, so every resource is
  # tagged for cost reports. The emulator does not return S3 bucket tags, so Terraform would see a difference on
  # every plan ("drift"); docs/learning/05-terraform-aws.md shows it as an exercise.
}
