# Official Homebrew Formula for DevAnvil (published at `abd77o/homebrew-tap`).
# Install: `brew install abd77o/tap/devanvil`
class Devanvil < Formula
  desc "Sovereign zero-dependency offline developer platform (18 Studios, 16 MCP Tools, CLI)"
  homepage "https://github.com/abd77o/devanvil"
  url "https://github.com/abd77o/devanvil/releases/download/v2.1.4/devanvil-2.1.4.tgz"
  sha256 "c70a16a8bb518c2076827775fd260dc76127844d3d721373ff60ff1b9235b936"
  license "MIT"

  depends_on "node"

  def install
    libexec.install "dist", "package.json", "LICENSE", "README.md"
    (bin/"devanvil").write <<~EOS
      #!/bin/bash
      exec "#{Formula["node"].opt_bin}/node" "#{libexec}/dist/cli.js" "$@"
    EOS
    chmod 0755, bin/"devanvil"
  end

  test do
    assert_match "devanvil v2.1.4", shell_output("#{bin}/devanvil --version")
    assert_match(/^[0-9a-f-]{36}$/, shell_output("#{bin}/devanvil id uuidv7 --count 1").strip)
    assert_match "DevAnvil", shell_output("#{bin}/devanvil proto 0896011208446576416e76696c")
  end
end
