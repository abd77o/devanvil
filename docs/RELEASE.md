# DevAnvil Release Runbook

This runbook is for maintainers cutting a DevAnvil release. The release workflow is intentionally idempotent where practical, but npm and Homebrew are the easy places to get out of sync.

## 1. Prepare the version bump

```bash
npm ci
npm version <X.Y.Z> --no-git-tag-version
node scripts/sync-version.mjs <X.Y.Z>
```

Then update the release-specific docs and assets together:

- `CHANGELOG.md` — user-facing release notes (Keep a Changelog style)
- `docs/ROADMAP.md` — mark the shipped slice complete and move future work under the next version
- `SECURITY.md` — supported-version table if the minimum supported release changes
- `README.md` / `README.ar.md` — badges, test counts, install pins and highlights
- `docs/LAUNCH_KIT.md` — current version, package size, test count and social-card copy
- `docs/social-preview.png` — keep the 1280×640 card current and upload it in GitHub → Settings → General → Social Preview
- `docs/homebrew/devanvil.rb` — update `url`, `sha256`, and `--version` assertion after the release tarball exists
- Studio screenshots under `docs/` if visible UI/version tags changed
- GitHub Action pins in `action.yml`, `docs/github-action/action.yml`, `docs/github-actions-release.yml` and `.github/workflows/release.yml`

## 2. Run the release quality gates

```bash
npm run typecheck
npm test
node scripts/sync-version.mjs --check
node dist/cli.js scan . --fail-on-findings --fail-on-incomplete
```

See [QUALITY_GATES.md](QUALITY_GATES.md) for the complete definition of done.

## 3. Commit, tag and push

```bash
git add -A
git -c user.name='abd77o' -c user.email='abd77o@users.noreply.github.com' \
  commit -m 'release: DevAnvil v<X.Y.Z> — <summary>'
git push origin main
git -c user.name='abd77o' -c user.email='abd77o@users.noreply.github.com' tag -a v<X.Y.Z> -m 'DevAnvil v<X.Y.Z> — <summary>'
git push origin v<X.Y.Z>
```

The `DevAnvil Release` workflow runs on tags matching `v*` or via `workflow_dispatch`.

## 4. npm publishing: prefer OIDC Trusted Publisher

Preferred: configure npm **Trusted Publisher** for this repository and workflow instead of storing long-lived tokens.

Required npm-side settings for `devanvil`:

- Provider: GitHub Actions
- Repository: `abd77o/devanvil`
- Workflow filename: `release.yml`
- Environment: not required unless the workflow is changed to use one
- Package permission: allow publishing

The workflow requests `id-token: write` and publishes with provenance. If npm publish still fails with `401`/`404`, do **not** assume the tag or tests failed — inspect the publish step. A `404` on `PUT /devanvil` commonly means the token/OIDC identity is not authorized to publish this package.

Fallback: set a dedicated, short-lived npm automation/granular token as the repository secret `NPM_TOKEN`. Use a token with publish permission only, delete it after the release, and rotate any token that was ever pasted into chat, logs or issues.

## 5. GitHub Release assets and Homebrew

`release.yml` uploads `devanvil-<X.Y.Z>.tgz` and standalone SEA binaries (`linux-x64`, `linux-arm64`, `macos-arm64`, `win-x64.exe`) plus SHA-256 files.

For Homebrew:

- If the repository secret `HOMEBREW_TAP_TOKEN` is available with write access to `abd77o/homebrew-tap`, the workflow updates `Formula/devanvil.rb` automatically.
- Otherwise compute the release tarball hash and update both `docs/homebrew/devanvil.rb` and the tap formula:

```bash
curl -sSL https://github.com/abd77o/devanvil/releases/download/v<X.Y.Z>/devanvil-<X.Y.Z>.tgz | sha256sum
```

The formula must use the exact release tarball URL and SHA-256. Do not reuse an old hash.

## 6. Post-release verification

```bash
npm view devanvil version dist-tags
curl -sS https://api.github.com/repos/abd77o/devanvil/releases/tags/v<X.Y.Z>
git ls-remote --tags origin v<X.Y.Z>
```

Also verify:

- GitHub Release is public and not draft/prerelease.
- `devanvil-<X.Y.Z>.tgz` and binary assets exist; macOS SEA job can lag behind Linux/Windows and may be queued briefly.
- `ghcr.io/abd77o/devanvil:<X.Y.Z>` and `:latest` are updated.
- Homebrew tap formula points at the new tarball and hash.
- GitHub Pages demo and `docs/index.html` show the new version.
- Social preview was uploaded in repository settings if it changed.

## 7. Incidents and rollback

If a release is broken, do not overwrite the existing tag silently. Prefer publishing a patch (`<X.Y.Z+1>`). Only yank/delete a release or npm version when there is a security or legal reason; document the reason in `SECURITY.md` / `CHANGELOG.md` and rotate any exposed credentials immediately.
