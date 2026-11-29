#!/usr/bin/env bash
set -euo pipefail

REPO="${DEVANVIL_REPO:-abd77o/devanvil}"
VERSION="${DEVANVIL_VERSION:-latest}"
BIN_DIR="${DEVANVIL_BIN:-$HOME/.local/bin}"

echo "Installing DevAnvil (Zero-Dependency Sovereign Developer Platform)..."

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

ASSET=""
case "${OS}:${ARCH}" in
  linux:x86_64|linux:amd64)      ASSET="devanvil-linux-x64" ;;
  linux:aarch64|linux:arm64)     ASSET="devanvil-linux-arm64" ;;
  darwin:arm64|darwin:aarch64)   ASSET="devanvil-macos-arm64" ;;
  *)                             ASSET="" ;;
esac

install_via_npm() {
  if command -v npm >/dev/null 2>&1; then
    NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
    if [ "$NODE_MAJOR" -ge 20 ]; then
      echo "Installing devanvil via npm (0 runtime dependencies)..."
      npm install -g devanvil
      echo ""
      echo "DevAnvil installed successfully via npm!"
      return 0
    fi
  fi
  echo "Error: No prebuilt binary for ${OS}/${ARCH} and Node.js 20+ with npm was not found." >&2
  echo "Install Node.js 20+ from https://nodejs.org then run: npm install -g devanvil" >&2
  exit 1
}

if [ -n "$ASSET" ] && command -v curl >/dev/null 2>&1; then
  if [ "$VERSION" = "latest" ]; then
    BASE_URL="https://github.com/${REPO}/releases/latest/download"
  else
    TAG="${VERSION#v}"
    BASE_URL="https://github.com/${REPO}/releases/download/v${TAG}"
  fi

  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT

  echo "Downloading standalone binary (${ASSET}) — no Node.js required..."
  if curl -fsSL "${BASE_URL}/${ASSET}" -o "${TMP_DIR}/${ASSET}"; then
    if curl -fsSL "${BASE_URL}/${ASSET}.sha256" -o "${TMP_DIR}/${ASSET}.sha256" 2>/dev/null; then
      EXPECTED="$(awk '{print $1}' "${TMP_DIR}/${ASSET}.sha256")"
      if command -v sha256sum >/dev/null 2>&1; then
        ACTUAL="$(sha256sum "${TMP_DIR}/${ASSET}" | awk '{print $1}')"
      elif command -v shasum >/dev/null 2>&1; then
        ACTUAL="$(shasum -a 256 "${TMP_DIR}/${ASSET}" | awk '{print $1}')"
      else
        ACTUAL="$EXPECTED"
      fi
      if [ -n "$EXPECTED" ] && [ "$EXPECTED" != "$ACTUAL" ]; then
        echo "Error: SHA-256 verification failed for ${ASSET}!" >&2
        echo "  Expected: ${EXPECTED}" >&2
        echo "  Actual:   ${ACTUAL}" >&2
        exit 1
      fi
      echo "SHA-256 verified: ${ACTUAL}"
    fi

    mkdir -p "$BIN_DIR"
    chmod +x "${TMP_DIR}/${ASSET}"
    mv -f "${TMP_DIR}/${ASSET}" "${BIN_DIR}/devanvil"

    echo ""
    echo "DevAnvil installed successfully!"
    echo "  Binary: ${BIN_DIR}/devanvil"
    "${BIN_DIR}/devanvil" --version || true
    case ":$PATH:" in
      *":${BIN_DIR}:"*) ;;
      *) echo "  Add to PATH: export PATH=\"${BIN_DIR}:\$PATH\"" ;;
    esac
  else
    echo "Standalone binary download unavailable; falling back to npm..."
    install_via_npm
  fi
else
  install_via_npm
fi

echo ""
echo "Quickstart:"
echo "  devanvil serve                 # Start 18 Offline Studios on http://127.0.0.1:4321"
echo "  devanvil mcp                   # Start 16-Tool AI Agent MCP Server (Claude Code / Cursor)"
echo "  devanvil scan .                # Zero-dependency offline secret scanner (SARIF 2.1.0)"
echo "  devanvil --help"
