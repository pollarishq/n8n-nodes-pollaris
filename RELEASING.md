# Releasing

GitHub Actions publishes to npm, with provenance, when a version tag is pushed.

## Before the first release

- The Pollaris public API must be live at `https://api.pollaris.cc`.
- On npmjs.com (2FA on), create a granular access token that may publish `n8n-nodes-pollaris`.
- In this repository, create an environment called `npm` and add the token as its `NPM_TOKEN`
  secret.

## Each release

1. Set `version` in `package.json` and `package-lock.json` (`npm version --no-git-tag-version X.Y.Z`) and merge to `main`.
2. Tag that commit and push the tag: `git tag v0.1.0 && git push origin v0.1.0`.

## After the first release

1. On npmjs.com, package **Settings → Trusted publisher**: add GitHub Actions with this
   repository, workflow `release.yml` and environment `npm`. Then delete the token and the secret.
2. Remove "Not yet published to npm" from the README.
3. Run `npx @n8n/scan-community-package n8n-nodes-pollaris`.
4. Submit the package in the
   [n8n Creator Portal](https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes)
   to have it [verified](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines),
   which makes it installable on n8n Cloud.
