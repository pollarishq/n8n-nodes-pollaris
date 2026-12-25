const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const { verifySignature } = require('../dist/nodes/shared/signature');

const secretOf = (name) => 'whsec_' + Buffer.from(name).toString('base64');
const SECRET = secretOf('current');
const NOW = 1_800_000_000;
const BODY = Buffer.from('{"id":"evt-1",  "text":"spacing matters"}');

const sign = (secret, id, stamp, body) => {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  return 'v1,' + createHmac('sha256', key).update(`${id}.${stamp}.`).update(body).digest('base64');
};
const headers = ({ stamp = NOW, signature = sign(SECRET, 'evt-1', stamp, BODY) } = {}) => ({
  'webhook-id': 'evt-1',
  'webhook-timestamp': String(stamp),
  'webhook-signature': signature,
});
const verify = (given, body = BODY) => verifySignature(SECRET, given, body, NOW);

describe('verifySignature', () => {
  it('accepts a good signature', () => assert.equal(verify(headers()), true));

  it('rejects a changed body, id or secret', () => {
    assert.equal(verify(headers(), Buffer.from('{"id":"evt-1"}')), false);
    assert.equal(verify({ ...headers(), 'webhook-id': 'evt-2' }), false);
    assert.equal(verifySignature(secretOf('other'), headers(), BODY, NOW), false);
  });

  it('allows five minutes of clock difference and no more', () => {
    assert.equal(verify(headers({ stamp: NOW - 300 })), true);
    assert.equal(verify(headers({ stamp: NOW - 301 })), false);
    assert.equal(verify(headers({ stamp: NOW + 301 })), false);
  });

  it('accepts either of two signatures during a rotation', () => {
    const old = sign(secretOf('old'), 'evt-1', NOW, BODY);
    const current = sign(SECRET, 'evt-1', NOW, BODY);
    assert.equal(verify(headers({ signature: `${current} ${old}` })), true);
    assert.equal(verify(headers({ signature: `${old} ${current}` })), true);
    assert.equal(verify(headers({ signature: old })), false);
  });

  it('rejects malformed input without throwing', () => {
    const good = headers();
    for (const signature of ['', 'v1,', 'v1,short', good['webhook-signature'].slice(3), 'v2,x y z']) {
      assert.equal(verify(headers({ signature })), false, signature);
    }
    assert.equal(verify({}), false);
    assert.equal(verify({ ...good, 'webhook-timestamp': 'soon' }), false);
    assert.equal(verify({ ...good, 'webhook-signature': ['a', 'b'] }), false);
    assert.equal(verifySignature('', good, BODY, NOW), false);
  });
});
