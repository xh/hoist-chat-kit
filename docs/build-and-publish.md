# Build and Publish

Hoist Chat Kit uses [GitHub Actions](https://docs.github.com/en/actions) for continuous
integration and npm publishing. All workflow definitions live in `.github/workflows/`. They
follow hoist-react's workflows step for step, and the multi-step pieces - snapshot versioning,
release version checks, and tagging - come from shared actions in
[`xh/hoist-dev-utils`](https://github.com/xh/hoist-dev-utils/tree/master/.github/actions), pinned
by commit SHA. Dependabot bumps the pins.

The kit ships as source, so it has no compile step. Its "build" is the packed tarball, which
`pnpm build` checks. See [Published as source](../AGENTS.md#published-as-source) for what that
means for the package.

## CI (`ci.yml`)

Runs on pushes and pull requests to `develop`, and CodeQL also runs on a weekly schedule. Two
independent jobs:

- **Lint** - installs with `pnpm install --frozen-lockfile`, then runs `pnpm lint`,
  `pnpm typecheck`, `pnpm test` and `pnpm build` as distinct steps. It ends with a
  production-dependency audit, `pnpm audit --prod --audit-level high`, which fails the job on any
  high or critical advisory that `auditConfig` in `pnpm-workspace.yaml` does not accept. Skipped
  on scheduled runs.
- **CodeQL** - GitHub's security analysis for JavaScript and TypeScript. It runs only while the
  repository is public, since code scanning needs GitHub Code Security.

## Deploy Snapshot (`deploySnapshot.yml`)

Publishes a SNAPSHOT build to npm on every push to `develop`. The version comes from
`package.json`, such as `1.0.0-SNAPSHOT`, with a timestamp appended so that each snapshot is
unique. Snapshots publish under the `next` dist-tag, so `latest` does not move. Lint, type check,
tests and the package check run first, and a failure in any of them blocks the publish.

Before it publishes, the job runs `pnpm changelog snapshot`. It writes the unreleased fragments in
`changelog.d/` under the snapshot heading of the published `CHANGELOG.md`, so a snapshot lists what
it holds. The change is never committed.

The workflow can also run by hand for any branch, with two optional inputs:

- **Version** - overrides the version from `package.json`. `-SNAPSHOT` is appended if missing.
- **Dist-tag** - the npm dist-tag, default `next`. Use another, such as `beta`, to let an app try
  a feature branch without moving `next`:

```bash
gh workflow run deploySnapshot.yml --ref my-branch -f version=1.0.0-my-branch -f dist-tag=beta
```

The app then installs the exact version shown in the run's job summary. Remove the extra dist-tag
once the branch merges, with `npm dist-tag rm @xh/hoist-chat-kit beta`.

Publishing authenticates with npm through OIDC trusted publishing, with no stored npm token.
npm attaches a provenance attestation to each published tarball.

After it publishes, the job polls npm until the dist-tag resolves to the new version and its
tarball downloads. npm can list a version before it serves the tarball, and it can take 10 minutes
or more to make a version available. A green run means apps can install it. For the
`next` dist-tag, the job then triggers a Toolbox snapshot build, which installs the new kit. If npm
has not caught up within 30 minutes, the job warns and skips the trigger, but it does not fail.

## Deploy Release (`deployRelease.yml`)

Publishes a numbered release to npm. **Run by hand** from the `main` branch. It takes two
inputs:

- **Release Version** - a semver string, such as `1.1.0`. It must be exactly one increment -
  major, minor or patch - from the latest release tag.
- **Is Hotfix** - check when releasing a hotfix to a version other than the latest. The workflow
  must then run from a branch other than `main` or `develop`.

The workflow refuses to run from `develop`, validates the version against the existing `v*` tags,
and runs lint, type check, tests and the package check. Then it:

1. Sets the version in `package.json`, in the runner only.
2. Publishes to npm with the `latest` dist-tag, or `hotfix` for a hotfix.
3. Creates and pushes a `vX.Y.Z` git tag.
4. Creates a GitHub Release. Its notes lead with the version's `CHANGELOG.md` entry, followed by
   GitHub's auto-generated notes. A hotfix is marked as not the latest release, so it does not
   supplant the most recent mainline release.
5. Polls npm until the release resolves and its tarball downloads. A release is not done until an
   app can install it. After 30 minutes, the run warns but does not fail.

The tag points at a commit whose `package.json` still reads `-SNAPSHOT`. The workflow does not
commit the version back, which avoids paired set-and-reset commits on every release. The
published tarball carries the release version.

Release publishing authenticates through OIDC trusted publishing, as snapshots do. A publish
that fails there stops the run before the tag and the GitHub Release are created, so the run can
be repeated once the configuration is fixed.

### Cut a release

`develop` always holds the next major version as a snapshot, in the Maven style that all XH
libraries use. Each major release moves `develop` to the major after it. A release without
breaking changes goes out as the next minor or patch version, and `develop` stays on the same
snapshot. For example, once 1.0.0 ships, `package.json` reads `2.0.0-SNAPSHOT`. A later 1.1.0
leaves it there, and 2.0.0 moves it to `3.0.0-SNAPSHOT`.

1. Make sure `develop` is green in CI and holds everything the release needs.
2. Pick the version. A release with breaking changes is the major version that `develop` holds.
   Any other release is the next minor or patch from the latest `v*` tag, such as `1.1.0`.
   If the `@xh/hoist` peer still names a snapshot, as `^93.0.0-SNAPSHOT` would, release that
   Hoist version first, then set the peer to `^93.0.0`. The peer is capped at one Hoist major. A
   later release widens it, as `^93.0.0 || ^94.0.0`, once the kit works on the new major.
   `develop` can also allow snapshots of the next Hoist major, as `|| ^94.0.0-SNAPSHOT` does, so
   that Toolbox installs with no peer warning. That part is for development only, and promises no
   support. Settle it before you release the kit: a published range that holds it accepts every
   94.x release. Remove it, unless that major is out and the kit works on it. Then write it as
   `^94.0.0`.
3. On `develop`, run `pnpm changelog release <version>`, as in `pnpm changelog release 1.1.0`. It
   assembles the fragments in `changelog.d/` into a new `## 1.1.0 - <today>` block in
   `CHANGELOG.md`. Run the `/xh:curate-changelog` skill in Claude Code to curate the block in
   place, then review it. For a major release, also set the `Released` date in that version's
   upgrade notes. Commit and push. Deploy Release fails if `CHANGELOG.md` lacks the version or
   fragments are left over.
4. Fast-forward `main` to `develop` and push it:
   ```bash
   git switch main && git merge --ff-only develop && git push
   ```
5. Run **Deploy Release** from `main` with the version. The Actions page offers the form, or:
   ```bash
   gh workflow run deployRelease.yml --ref main -f version=1.1.0 -f is-hotfix=false
   ```
6. After a major release, bump `package.json` on `develop` to the next major `-SNAPSHOT` version,
   then push. A minor or patch release leaves it alone.

The hoist-dev-utils README section
[Release](https://github.com/xh/hoist-dev-utils/blob/master/README.md#release) describes how
`release` orders entries, rolls the snapshot heading forward, blocks breaking changes in a minor,
and handles hotfixes.

### Cut a hotfix

A hotfix patches a release that is no longer the latest.

1. Branch from the release tag: `git switch -c hotfix/1.0.x v1.0.0`.
2. Cherry-pick or make the fix, add its fragment, run `pnpm changelog release 1.0.1`, and push
   the branch.
3. Run **Deploy Release** from the hotfix branch with the patch version and **Is Hotfix** checked.
   It publishes under the `hotfix` dist-tag, so `latest` does not move.
4. Merge the fix forward into `develop`. If the same fix landed on `develop`, delete its matching
   fragment there, or the next release lists it twice.

A hotfix branch cut from v3.0.0 or an earlier tag has no `changelog.d/`. Edit `CHANGELOG.md` there
directly, as before.

A patch to the latest release is an ordinary release, cut from `main`. Deploy Release refuses it
as a hotfix. When `develop` already holds work for the next major, make the fix on a branch from
the release tag, fast-forward `main` to it, and release from `main`. Then merge `main` into
`develop`, so `main` can still fast-forward to `develop` at the next release.

## Dependabot (`dependabot.yml`)

Dependabot opens weekly PRs against `develop` for GitHub Actions and npm dependencies. Minor and
patch bumps are grouped. Major bumps get a PR each. It leaves three packages alone:

- `@xh/hoist`, which moves by hand with each Hoist release.
- `rxjs`, which must match the version `@ag-ui/client` pins.
- `@openuidev/lang-core`, whose exact pin moves only after the review that
  [`/genui/openui/`](../genui/openui/README.md#the-pin-on-lang-core) describes.

## Required Secrets and Variables

| Name | Type | Used By | Purpose |
|------|------|---------|---------|
| `FONTAWESOME_PACKAGE_TOKEN` | Secret | CI, Snapshot, Release, Dependabot | Auth token for the Font Awesome Pro npm registry, which `@xh/hoist` depends on. Dependabot needs it in its own secrets. |
| `GITHUB_TOKEN` | Secret | Release | Provided by GitHub Actions. Used to create the tag and the GitHub Release. |
| `XH_BUILD_BOT_CLIENT_ID` | Variable (org) | Snapshot | Client ID of the "XH Build Bot" GitHub App, which triggers the Toolbox snapshot build. |
| `XH_BUILD_BOT_PRIVATE_KEY` | Secret (org) | Snapshot | Private key of the "XH Build Bot" GitHub App. Kept in the team 1Password vault. |

Font Awesome Pro packages come from the official registry at `npm.fontawesome.com`, configured in
`.npmrc`. The workflows append the token to `.npmrc` at build time. It is never checked in.

No npm token is stored. Both publish workflows authenticate through
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers), which the package on npm
configures with this repository and each workflow's file name. The `id-token: write` permission
on each publish job lets it mint the OIDC token that npm exchanges for a scoped publish token.

## Branch Protection

A repository ruleset blocks deletion and force-pushes on `develop` and `main`. PRs target
`develop` and are squash-merged. See [Git Workflow](../AGENTS.md#git-workflow) for the branching
rules.
