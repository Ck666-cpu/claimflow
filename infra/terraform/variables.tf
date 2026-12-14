variable "aws_endpoint" {
  description = "Where the AWS APIs are: the local emulator from docker-compose (service \"aws\")."
  type        = string
  default     = "http://localhost:4566"
}

variable "region" {
  type    = string
  default = "ap-southeast-1"
}

variable "aws_access_key" {
  description = "Any value works against the emulator. Never put real keys in a .tf file: use environment variables or a profile."
  type        = string
  default     = "test"
}

variable "aws_secret_key" {
  type      = string
  default   = "test"
  sensitive = true
}

variable "bucket_name" {
  description = "S3 bucket names are global across all of AWS; locally anything unique on the emulator works."
  type        = string
  default     = "claimflow-documents"
}

variable "allowed_origins" {
  description = "Web origins allowed to upload straight to the bucket with pre-signed URLs (CORS)."
  type        = list(string)
  default     = ["http://localhost:4200", "http://localhost:8088"]
}
