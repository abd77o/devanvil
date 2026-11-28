#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${DEVANVIL_REPO:-https://github.com/abd77o/devanvil.git}"
INSTALL_DIR="${DEVANVIL_HOME:-$HOME/.local/share/devanvil}"
BIN_DIR="${DEVANVIL_BIN:-$HOME/.local/bin}"

echo "Installing DevAnvil (Zero-Dependency Local Developer Studio & CLI)..."

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 20+ is required. Install from https://nodejs.org" >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js 20+ is required (found v$(node -v))." >&2
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required." >&2
  exit 1
fi

mkdir -p "$(dirname "$INSTALL_DIR")" "$BIN_DIR"

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "Updating existing installation in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

echo "Building TypeScript sources (0 runtime dependencies)..."
(cd "$INSTALL_DIR" && npm install --no-fund --no-audit && npm run build)

cat > "$BIN_DIR/devanvil" <<EOF
#!/usr/bin/env bash
exec node "$INSTALL_DIR/dist/cli.js" "\$@"
EOF
chmod +x "$BIN_DIR/devanvil"

echo ""
echo "DevAnvil installed successfully!"
echo "  Binary: $BIN_DIR/devanvil"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "  Add to PATH: export PATH=\"$BIN_DIR:\$PATH\"" ;;
esac
echo ""
echo "Quickstart:"
echo "  devanvil serve                 # Start 13 Offline Studios on http://127.0.0.1:4321"
echo "  devanvil openapi spec.yaml --serve"
echo "  devanvil --help"
