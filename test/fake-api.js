// A local stand-in for the Pollaris public API, for tests only.
const http = require('node:http');

// Built at run time so no credential-shaped literal is committed.
const API_KEY = ['test', 'api', 'key'].join('-');
const SECRET = 'whsec_' + Buffer.from('test-secret').toString('base64');

const FORM_ID = '11111111-1111-4111-8111-111111111111';
const RESPONSE_ID = '22222222-2222-4222-8222-222222222222';

// One of each question type that collects an answer, then one without a key.
const SAMPLE_VALUES = {
  yesno: 'Yes',
  single: 'Blue',
  multi: ['Blue', 'Green'],
  rating: 4,
  nps: 9,
  text: 'Hello',
  star: 5,
  contact: { name: 'Ada', email: 'ada@example.com' },
  date: '2026-01-15',
  time: '09:30',
  email: 'ada@example.com',
  number: 42,
  phone: '+15550100',
  url: 'https://example.com',
  dropdown: 'Blue',
  consent: true,
  matrix: { Speed: 'Good' },
  file: ['33333333-3333-4333-8333-333333333333'],
  ranking: ['B', 'A'],
  slider: 70,
  signature: { upload_id: '44444444-4444-4444-8444-444444444444' },
  address: { city: 'Pune', country: 'IN' },
};

const QUESTIONS = [
  ...Object.keys(SAMPLE_VALUES).map((type, i) => ({
    id: `q${i}`,
    key: `${type}_q`,
    type,
    prompt: `The ${type} question?`,
    required: false,
    options: null,
  })),
  { id: 'qx', key: null, type: 'text', prompt: 'No key here', required: false, options: null },
];

const RESPONSE = {
  id: RESPONSE_ID,
  version: 1,
  language: 'en',
  started_at: '2026-01-15T09:28:10+00:00',
  submitted_at: '2026-01-15T09:30:00+00:00',
  score: null,
  outcome: null,
  answers: [],
  fields: Object.fromEntries(Object.entries(SAMPLE_VALUES).map(([t, v]) => [`${t}_q`, v])),
  hidden: {},
  variables: {},
  source: { utm_source: null, utm_medium: null, utm_campaign: null, referrer_host: null },
  url: `https://app.example.com/forms/${FORM_ID}/results?response=${RESPONSE_ID}`,
};

const FORMS = ['Feedback', 'Signup', 'Quiz'].map((title, i) => ({
  id: i === 0 ? FORM_ID : `0000000${i}-0000-4000-8000-000000000000`,
  title,
  status: 'published',
}));

/**
 * `state.fail` = { status, code, message, retryAfter, times } answers the next `times` requests
 * with that error. `state.requests` records what arrived.
 */
async function startFakeApi() {
  const state = { requests: [], webhooks: [], fail: null, pageSize: 2, notPublished: false };
  let nextHook = 1;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const path = url.pathname.replace('/api/v1', '');
    state.requests.push({ method: req.method, path, query: Object.fromEntries(url.searchParams), body });

    const send = (status, data, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(status === 204 ? undefined : JSON.stringify(data));
    };
    const error = (status, code, message, headers) =>
      send(status, { error: { code, message } }, headers);

    if (state.fail && state.fail.times !== 0) {
      const { status, code, message, retryAfter } = state.fail;
      if (state.fail.times) state.fail.times -= 1;
      return error(status, code, message,
        retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) });
    }
    if (req.headers.authorization !== `Bearer ${API_KEY}`) {
      return error(401, 'invalid_key', 'The API key is not valid.');
    }

    const page = (items) => {
      const start = Number(url.searchParams.get('cursor') || 0);
      const size = Math.min(state.pageSize, Number(url.searchParams.get('limit') || 50));
      const next = start + size < items.length ? String(start + size) : null;
      return send(200, { items: items.slice(start, start + size), next_cursor: next });
    };
    const notFound = () => error(404, 'not_found', 'Not found.');

    if (path === '/me') {
      return send(200, {
        workspace: { id: 'w1', name: 'Acme' },
        key: { name: 'Automation', scopes: ['forms.read'], expires_at: null },
      });
    }
    if (path === '/forms') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      return page(FORMS.filter((f) => f.title.toLowerCase().includes(q)));
    }

    const [, formId, resource, itemId] = path.match(/^\/forms\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?$/) || [];
    const form = FORMS.find((f) => f.id === formId);
    if (!form) return notFound();
    if (!resource) return send(200, form);
    if (resource === 'questions') return send(200, { items: QUESTIONS });
    if (resource === 'sample-response') {
      if (state.notPublished) return error(409, 'not_published', 'Publish the form first.');
      return send(200, RESPONSE);
    }
    if (resource === 'responses') {
      if (!itemId) return page([RESPONSE]);
      return itemId === RESPONSE_ID ? send(200, RESPONSE) : notFound();
    }
    if (resource === 'webhooks') {
      if (req.method === 'GET') {
        return send(200, { items: state.webhooks.filter((w) => w.form_id === formId) });
      }
      if (req.method === 'POST') {
        const hook = { id: `hook-${nextHook++}`, form_id: formId, status: 'active', ...body };
        state.webhooks.push(hook);
        return send(201, { ...hook, secret: SECRET });
      }
      const at = state.webhooks.findIndex((w) => w.id === itemId);
      if (at < 0) return notFound();
      state.webhooks.splice(at, 1);
      return send(204);
    }
    return notFound();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    state,
    url: `http://127.0.0.1:${server.address().port}`,
    reset() {
      Object.assign(state, { requests: [], webhooks: [], fail: null, pageSize: 2, notPublished: false });
    },
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

module.exports = {
  startFakeApi, API_KEY, SECRET, FORM_ID, RESPONSE_ID, FORMS, QUESTIONS, RESPONSE, SAMPLE_VALUES,
};
