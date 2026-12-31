#!/usr/bin/env bash
# No known high-risk packages, and no secret anywhere in the git history.
set -euo pipefail
cd "$(dirname "$0")/.."
npm audit --audit-level=high
docker run --rm -v "$PWD":/repo:ro ghcr.io/gitleaks/gitleaks:v8.30.1 git /repo --no-banner --redact
