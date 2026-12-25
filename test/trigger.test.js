const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const { PollarisTrigger } = require('../dist/nodes/PollarisTrigger/PollarisTrigger.node');
const fake = require('./fake-api');
const { context } = require('./context');

const trigger = new PollarisTrigger();
const hooks = trigger.webhookMethods.default;
const params = { formId: fake.FORM_ID, events: ['response.completed', 'response.deleted'] };
let api;

before(async () => {
  api = await fake.startFakeApi();
});
after(() => api.close());
beforeEach(() => api.reset());

const setup = async () => {
  const ctx = context(api, { params: { ...params } });
  await hooks.create.call(ctx);
  return ctx;
};
const methodsSent = () => api.state.requests.map((r) => r.method);

describe('webhook methods and static data', () => {
  it('creates a webhook and remembers its id, secret and form', async () => {
    const ctx = await setup();
    assert.deepEqual(ctx.staticData, {
      webhookId: ctx.staticData.webhookId,
      secret: fake.SECRET,
      formId: fake.FORM_ID,
    });
    assert.deepEqual(api.state.requests[0].body, {
      url: 'https://n8n.example.com/webhook/abc',
      events: params.events,
      name: 'n8n',
    });
  });

  it('reports no webhook before one is created, without calling the API', async () => {
    assert.equal(await hooks.checkExists.call(context(api, { params })), false);
    assert.equal(api.state.requests.length, 0);
  });

  it('keeps a webhook that still matches', async () => {
    const ctx = await setup();
    assert.equal(await hooks.checkExists.call(ctx), true);
  });

  it('removes a webhook that no longer matches the settings', async () => {
    const ctx = await setup();
    const changed = context(api, {
      params: { ...params, events: ['response.updated'] },
      staticData: ctx.staticData,
    });
    assert.equal(await hooks.checkExists.call(changed), false);
    assert.deepEqual(ctx.staticData, {});
    assert.equal(api.state.webhooks.length, 0);
  });

  it('forgets a webhook deleted on the server', async () => {
    const ctx = await setup();
    api.state.webhooks = [];
    assert.equal(await hooks.checkExists.call(ctx), false);
    assert.deepEqual(ctx.staticData, {});
  });

  it('deletes, and treats 404 as success', async () => {
    const ctx = await setup();
    assert.equal(await hooks.delete.call(ctx), true);
    assert.deepEqual(ctx.staticData, {});
    ctx.staticData.webhookId = 'gone';
    assert.equal(await hooks.delete.call(ctx), true);
    assert.deepEqual(methodsSent(), ['POST', 'DELETE', 'DELETE']);
  });

  it('keeps the data when delete fails, so it can be retried', async () => {
    const ctx = await setup();
    api.state.fail = { status: 500, code: 'internal_error', message: 'Broken' };
    assert.equal(await hooks.delete.call(ctx), false);
    assert.ok(ctx.staticData.webhookId);
    assert.match(ctx.warnings[0], /Broken/);
  });
});

describe('receiving', () => {
  const event = (type, response = fake.RESPONSE) => ({
    id: 'evt-1',
    type,
    data: { form: { id: fake.FORM_ID, title: 'Feedback' }, response },
  });

  async function receive(body, { tamper = false, secret = fake.SECRET, headers } = {}) {
    const rawBody = Buffer.from(JSON.stringify(body));
    const stamp = Math.floor(Date.now() / 1000);
    const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
    const signature = createHmac('sha256', key)
      .update(`${body.id}.${stamp}.`)
      .update(rawBody)
      .digest('base64');
    const sent = headers ?? {
      'webhook-id': body.id,
      'webhook-timestamp': String(stamp),
      'webhook-signature': `v1,${signature}`,
    };
    const reply = {};
    const res = {
      status: (code) => ((reply.status = code), res),
      send: () => res,
      end: () => res,
    };
    const ctx = context(api, { params: { ...params }, staticData: { secret: fake.SECRET } });
    Object.assign(ctx, {
      getRequestObject: () => ({
        rawBody: tamper ? Buffer.concat([rawBody, Buffer.from(' ')]) : rawBody,
      }),
      getResponseObject: () => res,
      getHeaderData: () => sent,
      getBodyData: () => body,
    });
    return { result: await trigger.webhook.call(ctx), status: reply.status };
  }

  it('starts the workflow with the response, form and event id', async () => {
    const { result } = await receive(event('response.completed'));
    const [[item]] = result.workflowData;
    assert.equal(item.json.event_id, 'evt-1');
    assert.equal(item.json.id, fake.RESPONSE_ID);
    assert.equal(item.json.form.title, 'Feedback');
    assert.equal(item.json.fields.email_q, 'ada@example.com');
  });

  it('passes on a deleted response, which only has an id', async () => {
    const { result } = await receive(event('response.deleted', { id: fake.RESPONSE_ID }));
    assert.equal(result.workflowData[0][0].json.event, 'response.deleted');
  });

  it('answers 401 to a bad signature', async () => {
    for (const bad of [{ tamper: true }, { headers: {} }]) {
      const { result, status } = await receive(event('response.completed'), bad);
      assert.equal(status, 401);
      assert.deepEqual(result, { noWebhookResponse: true });
    }
  });

  it('accepts but ignores a ping and events that were not chosen', async () => {
    for (const type of ['ping', 'response.updated']) {
      const { result, status } = await receive(event(type));
      assert.deepEqual(result, {});
      assert.equal(status, undefined);
    }
  });
});
