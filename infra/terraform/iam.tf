# Least privilege: claims-service may read and write objects under claims/ in this one bucket, and nothing else.
# (The emulator accepts any credentials and does not enforce IAM by default; on real AWS this policy is the
# only thing standing between a leaked key and every other bucket in the account.)

resource "aws_iam_user" "claims_service" {
  name = "claimflow-claims-service"
  path = "/services/"
}

data "aws_iam_policy_document" "documents_rw" {
  statement {
    sid       = "ReadWriteClaimDocuments"
    actions   = ["s3:PutObject", "s3:GetObject"]
    resources = ["${aws_s3_bucket.documents.arn}/claims/*"]
  }
  statement {
    sid       = "ListClaimPrefixOnly"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.documents.arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["claims/*"]
    }
  }
}

resource "aws_iam_policy" "documents_rw" {
  name        = "claimflow-documents-rw"
  description = "claims-service: read and write claim documents"
  policy      = data.aws_iam_policy_document.documents_rw.json
}

resource "aws_iam_user_policy_attachment" "claims_service_documents" {
  user       = aws_iam_user.claims_service.name
  policy_arn = aws_iam_policy.documents_rw.arn
}

# Long-lived keys keep the example simple. On EKS you would use IRSA / Pod Identity instead: no keys at all.
resource "aws_iam_access_key" "claims_service" {
  user = aws_iam_user.claims_service.name
}
