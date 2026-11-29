# Official Homebrew Formula for DevAnvil (published at `abd77o/homebrew-tap`).
# Install: `brew install abd77o/tap/devanvil`
class Devanvil < Formula
  desc "Sovereign zero-dependency offline developer platform (18 Studios, 16 MCP Tools, CLI)"
  homepage "https://github.com/abd77o/devanvil"
  url "https://github.com/abd77o/devanvil/releases/download/v2.1.0/devanvil-2.1.0.tgz"
  sha256 "c09a60c3feef5ed8d70a3c6d2ed80dd178d66724719da998415f790d7f9cb35f"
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
    assert_match "devanvil v2.1.0", shell_output("#{bin}/devanvil --version")
    assert_match(/^[0-9a-f-]{36}$/, shell_output("#{bin}/devanvil id uuidv7 --count 1").strip)
    assert_match "DevAnvil", shell_output("#{bin}/devanvil proto 0896011208446576416e76696c")
  end
end
