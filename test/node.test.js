const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { Pollaris } = require('../dist/nodes/Pollaris/Pollaris.node');
const fake = require('./fake-api');
const { context } = require('./context');

const node = new Pollaris();
let api;

before(async () => {
  api = await fake.startFakeApi();
});
after(() => api.close());
beforeEach(() => api.reset());

const run = async (params, options) => {
  const [items] = await node.execute.call(context(api, { params, ...options }));
  return items.map((item) => item.json);
};
const getForm = { resource: 'form', operation: 'get', formId: fake.FORM_ID };

describe('actions', () => {
  it('gets many forms across pages, up to the limit', async () => {
    const all = await run({ resource: 'form', operation: 'getAll', returnAll: true });
    assert.deepEqual(all.map((f) => f.title), ['Feedback', 'Signup', 'Quiz']);
    const some = await run({ resource: 'form', operation: 'getAll', returnAll: false, limit: 2 });
    assert.equal(some.length, 2);
  });

  it('gets a form, and responses', async () => {
    assert.equal((await run(getForm))[0].title, 'Feedback');
    const list = { resource: 'response', operation: 'getAll', formId: fake.FORM_ID, returnAll: true };
    assert.equal((await run(list))[0].id, fake.RESPONSE_ID);
    const one = { resource: 'response', operation: 'get', formId: fake.FORM_ID };
    assert.equal((await run({ ...one, responseId: fake.RESPONSE_ID }))[0].id, fake.RESPONSE_ID);
    assert.deepEqual(await run({ ...one, responseId: 'nope' }), []);
  });

  it('searches the form list page by page', async () => {
    const search = node.methods.listSearch.searchForms;
    const first = await search.call(context(api));
    assert.deepEqual(first.results[0], { name: 'Feedback', value: fake.FORM_ID });
    const second = await search.call(context(api), undefined, first.paginationToken);
    assert.equal(second.results[0].name, 'Quiz');
    assert.equal(second.paginationToken, undefined);
    assert.equal((await search.call(context(api), 'qui')).results.length, 1);
  });
});

describe('errors', () => {
  const cases = [
    [401, 'The API key is not valid.', /Reconnect your Pollaris account/],
    [403, 'Missing scope: responses.read', /responses\.read/],
    [500, 'Something went wrong.', /Something went wrong/],
  ];
  for (const [status, message, expected] of cases) {
    it(`maps ${status} without leaking the key`, async () => {
      api.state.fail = { status, code: 'x', message };
      await assert.rejects(run(getForm), (error) => {
        assert.match(error.message, expected);
        assert.ok(!JSON.stringify(error, Object.getOwnPropertyNames(error)).includes(fake.API_KEY));
        return true;
      });
    });
  }

  it('waits out a 429 as told by Retry-After and tries again', async () => {
    api.state.fail = { status: 429, code: 'r', message: 'Slow down', retryAfter: 0, times: 2 };
    assert.equal((await run(getForm))[0].title, 'Feedback');
    assert.equal(api.state.requests.length, 3);
  });

  it('gives up when the wait is too long or keeps coming', async () => {
    api.state.fail = { status: 429, code: 'r', message: 'Slow down', retryAfter: 3600 };
    await assert.rejects(run(getForm), /Slow down/);
    assert.equal(api.state.requests.length, 1);
    api.state.fail = { status: 429, code: 'r', message: 'Slow down', retryAfter: 0 };
    await assert.rejects(run(getForm), /Slow down/);
    assert.equal(api.state.requests.length, 4);
  });

  it('can continue on failure', async () => {
    api.state.fail = { status: 500, code: 'x', message: 'Broken' };
    assert.match((await run(getForm, { continueOnFail: true }))[0].error, /Broken/);
  });

  it('refuses plain http to a remote host', async () => {
    const credentials = { apiKey: fake.API_KEY, baseUrl: 'http://api.example.com' };
    await assert.rejects(run(getForm, { credentials }), /must start with https/);
  });
});

// n8n itself decides which fields exist, and a hidden one cannot be read.
describe('fields shown', () => {
  const { NodeHelpers } = require('n8n-workflow');
  const names = (resource, operation) => {
    const parameters = { resource, operation, returnAll: false };
    return node.description.properties
      .filter((p) => NodeHelpers.displayParameter(parameters, p, null, node.description))
      .map((p) => p.name)
      .filter((name) => !['resource', 'operation'].includes(name));
  };

  it('asks for exactly what each operation needs', () => {
    assert.deepEqual(names('form', 'get'), ['formId']);
    assert.deepEqual(names('form', 'getAll'), ['returnAll', 'limit']);
    assert.deepEqual(names('response', 'get'), ['formId', 'responseId']);
    assert.deepEqual(names('response', 'getAll'), ['formId', 'returnAll', 'limit']);
  });
});
