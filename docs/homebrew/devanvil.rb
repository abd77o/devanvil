# Homebrew Formula template for publishing to a tap (e.g. `abd77o/homebrew-tap`).
# Install: `brew install abd77o/tap/devanvil`
class Devanvil < Formula
  desc "Sovereign zero-dependency offline developer platform (18 Studios, 16 MCP Tools, CLI)"
  homepage "https://github.com/abd77o/devanvil"
  url "https://github.com/abd77o/devanvil/archive/refs/tags/v2.1.0.tar.gz"
  license "MIT"
  head "https://github.com/abd77o/devanvil.git", branch: "main"

  depends_on "node@20"

  def install
    system "npm", "ci"
    system "npm", "run", "build"
    libexec.install "dist", "package.json", "LICENSE", "README.md"
    (bin/"devanvil").write_env_script Formula["node@20"].opt_bin/"node",
                                       libexec/"dist/cli.js",
                                       NODE_ENV: "production"
  end

  test do
    assert_match "devanvil v2.1.0", shell_output("#{bin}/devanvil --version")
    assert_match(/^[0-9a-f-]{36}$/, shell_output("#{bin}/devanvil id uuidv7 --count 1").strip)
  end
end
