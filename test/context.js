// The parts of n8n's execution context these nodes use, backed by real HTTP to the fake API.
const fake = require('./fake-api');

function context(api, { params = {}, staticData = {}, credentials, continueOnFail = false } = {}) {
  const creds = credentials ?? { apiKey: fake.API_KEY, baseUrl: api.url };
  const warnings = [];
  return {
    staticData,
    warnings,
    logger: { warn: (message) => warnings.push(message) },
    getCredentials: async () => creds,
    getNode: () => ({ name: 'Pollaris', type: 'pollaris', typeVersion: 1, parameters: {} }),
    getNodeParameter: (name, ...rest) => {
      if (name in params) return params[name];
      // IExecuteFunctions passes (itemIndex, fallback); the hook functions pass (fallback).
      return typeof rest[0] === 'number' ? rest[1] : rest[0];
    },
    getWorkflowStaticData: () => staticData,
    getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/abc',
    getInputData: () => [{ json: {} }],
    continueOnFail: () => continueOnFail,
    helpers: {
      // What `authenticate` in the credential adds, then the request options n8n would honour.
      async httpRequestWithAuthentication(type, { method, url, qs, body }) {
        const target = new URL(url);
        for (const [key, value] of Object.entries(qs ?? {})) target.searchParams.set(key, value);
        const response = await fetch(target, {
          method,
          headers: { authorization: `Bearer ${creds.apiKey}`, 'content-type': 'application/json' },
          body: body && JSON.stringify(body),
        });
        const text = await response.text();
        return {
          statusCode: response.status,
          headers: Object.fromEntries(response.headers),
          body: text ? JSON.parse(text) : undefined,
        };
      },
      returnJsonArray: (data) => [data].flat().map((json) => ({ json })),
      constructExecutionMetaData: (items, { itemData }) =>
        items.map((item) => ({ ...item, pairedItem: itemData })),
    },
  };
}

module.exports = { context };
