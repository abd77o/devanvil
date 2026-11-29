# Official Homebrew Formula for DevAnvil (published at `abd77o/homebrew-tap`).
# Install: `brew install abd77o/tap/devanvil`
class Devanvil < Formula
  desc "Sovereign zero-dependency offline developer platform (18 Studios, 16 MCP Tools, CLI)"
  homepage "https://github.com/abd77o/devanvil"
  url "https://github.com/abd77o/devanvil/releases/download/v2.1.1/devanvil-2.1.1.tgz"
  sha256 "dd34dd0c37aac35812a68daed7a722801460a20b855b9d5c54c186e6d4354d89"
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
    assert_match "devanvil v2.1.1", shell_output("#{bin}/devanvil --version")
    assert_match(/^[0-9a-f-]{36}$/, shell_output("#{bin}/devanvil id uuidv7 --count 1").strip)
    assert_match "DevAnvil", shell_output("#{bin}/devanvil proto 0896011208446576416e76696c")
  end
end
