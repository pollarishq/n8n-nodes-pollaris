# n8n-nodes-pollaris

[n8n](https://n8n.io) community nodes for [Pollaris](https://pollaris.cc) forms.

## Install

In n8n, **Settings → Community nodes → Install**, then enter `n8n-nodes-pollaris`.

n8n 3 and newer only installs packages n8n has verified, and this one is not verified yet. Until
then, set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` on your own n8n server. It is not available on
n8n Cloud yet.

## Nodes

**Pollaris Trigger** starts a workflow when a response of one form is completed, updated or
deleted. Activating the workflow creates the webhook in Pollaris; deactivating removes it. Every
request's signature and timestamp are checked, and anything else gets a 401. A delivery can
arrive more than once: use `event_id` to skip repeats.

Output: the response (`answers`, `fields` by question key, `score`, `url` and so on) plus `form`,
`event_id` and `event`. A deleted response has only its `id`.

**Pollaris** reads data: **Form** (Get, Get Many) and **Response** (Get, Get Many). Getting a
response that does not exist returns no items.

Example: *Pollaris Trigger* (Response Completed) → *Google Sheets* (Append Row), mapping
`{{ $json.fields.email }}`.

## Credentials

Create an API key in Pollaris under **Settings → API keys** with the scopes `forms.read`,
`responses.read` and `webhooks.manage`. In n8n add a **Pollaris API** credential with the key.
Change **Base URL** only if you host Pollaris yourself; it must be `https` (plain `http` is
accepted for `localhost`).

## Develop

```bash
npm ci
npm run lint
npm test        # builds, then tests against a fake API
npx n8n-node dev   # try the nodes in a local n8n
```

Releases: see [RELEASING.md](RELEASING.md).

## Support

Open an [issue](https://github.com/pollarishq/n8n-nodes-pollaris/issues) or write to support@pollaris.cc. Please report security
problems by email, not in an issue.

## License

[MIT](LICENSE)
