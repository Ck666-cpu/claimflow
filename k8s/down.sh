#!/usr/bin/env bash
# Deletes the whole kind cluster, data included.
set -euo pipefail
kind delete cluster --name claimflow
