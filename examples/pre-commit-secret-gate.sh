#!/usr/bin/env bash
# Drop-in Git pre-commit secret leak gate powered by DevAnvil v1.3 (0 runtime deps)
# Install: cp examples/pre-commit-secret-gate.sh .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
set -euo pipefail

if ! devanvil scan --staged --fail-on-incomplete >/dev/null; then
  echo "BLOCKED: DevAnvil Secret Guard detected potential secrets or incomplete scan in staged files!" >&2
  echo "Run: devanvil scan --staged --fail-on-incomplete  (or add '// devanvil-ignore' / '.devanvilignore' for verified safe fixtures)" >&2
  exit 1
fi
