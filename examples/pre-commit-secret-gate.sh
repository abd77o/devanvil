#!/usr/bin/env bash
# Drop-in Git pre-commit secret leak gate powered by DevAnvil (0 runtime deps)
# Install: cp examples/pre-commit-secret-gate.sh .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
set -euo pipefail

STAGED_DIFF="$(git diff --cached --unified=0 --no-color)"
if [ -z "$STAGED_DIFF" ]; then
  exit 0
fi

if ! printf '%s' "$STAGED_DIFF" | devanvil scan >/dev/null; then
  echo "BLOCKED: DevAnvil Secret Guard detected potential secrets in staged changes!" >&2
  echo "Run: git diff --cached | devanvil scan" >&2
  exit 1
fi
