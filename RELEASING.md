# Releasing

Pushing a version tag makes GitHub Actions upload that version to npm, with provenance. It goes
live when a maintainer approves it with 2FA.

## Before the first release

- The Pollaris public API must be live at `https://api.pollaris.cc`.
- On npmjs.com (2FA on), create a granular access token with **Read and write (stage only)** and
  **Bypass 2FA**, for all packages.
- In this repository, create an environment called `npm` and add the token as its `NPM_TOKEN`
  secret.

## Each release

1. Set `version` in `package.json` and `package-lock.json` (`npm version --no-git-tag-version X.Y.Z`) and merge to `main`.
2. Tag that commit and push the tag: `git tag v0.1.0 && git push origin v0.1.0`.
3. When the workflow is done, approve the version on npmjs.com under **Staged Packages**, or run
   `npm stage list n8n-nodes-pollaris` and `npm stage approve <stage-id>`.

## After the first release

1. On npmjs.com, package **Settings → Trusted publisher**: add GitHub Actions with this
   repository, workflow `release.yml` and environment `npm`, allowed to stage. Then delete the token and the secret.
2. Run `npx @n8n/scan-community-package n8n-nodes-pollaris`.
3. Submit the package in the
   [n8n Creator Portal](https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes)
   to have it [verified](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines),
   which makes it installable on n8n Cloud.
