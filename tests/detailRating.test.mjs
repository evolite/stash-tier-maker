import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from './harness.mjs';

const placement = { rev: 6, tiers: [{ id: 'best' }, { id: 'next' }], lists: [] };

function fixture({
  kind = 'scenes',
  score = 83,
  baseline = 95,
  current = baseline,
  rev = 7,
  fail = false,
} = {}) {
  const calls = [],
    writes = [];
  const { placeFromDetail } = app(async (_, { body }) => {
    const { variables: v } = JSON.parse(body);
    calls.push(v);
    let data;
    if (v.args?.op === 'setTier') {
      data = { runPluginOperation: { tier: v.args.tier, rev: v.args.tier === 'best' ? 6 : 7, score } };
    } else if (v.args?.op === 'revision') data = { runPluginOperation: { rev } };
    else if (v.ids) {
      const key = 'find' + kind[0].toUpperCase() + kind.slice(1);
      data = { [key]: { [kind]: [{ id: '22', rating100: current }] } };
    } else {
      writes.push(v);
      if (fail) throw Error('Unavailable');
      current = (v.input?.[0] ?? v.g0).rating100;
      data = {};
    }
    return { ok: true, json: async () => ({ data }) };
  });
  const pick = (tier) => placeFromDetail({ kind, item: '22', rating100: baseline }, placement, 'all', tier);
  return { calls, writes, pick };
}

test('a detail placement writes the combined score the server returns', async () => {
  for (const kind of ['scenes', 'performers', 'studios']) {
    const { calls, writes, pick } = fixture({ kind });
    assert.deepEqual({ ...(await pick('next')) }, { value: 83 });
    assert.deepEqual(calls[0].args, { op: 'setTier', kind, item: '22', view: 'all', tier: 'next', rev: 6 });
    assert.deepEqual(writes, [
      kind === 'scenes' ? { input: [{ id: '22', rating100: 83 }] } : { g0: { ids: ['22'], rating100: 83 } },
    ]);
  }
});

test('removing a placement or keeping the current tier never touches Stash ratings', async () => {
  for (const target of [null, 'best']) {
    const { pick, calls } = fixture();
    await pick(target);
    assert.equal(calls.length, 1);
  }
});

test('a concurrent rating or board edit prevents an overwrite after placement', async () => {
  for (const options of [{ current: 13 }, { rev: 8 }]) {
    const { pick, writes } = fixture(options);
    const { warning, value } = await pick('next');
    assert.match(warning, /Tier saved/);
    assert.equal(value, undefined);
    assert.equal(writes.length, 0);
  }
});

test('an unconfirmed score leaves the new tier in place and never retries the mutation', async () => {
  const { pick, writes } = fixture({ fail: true });
  const { warning, value } = await pick('next');
  assert.equal(value, undefined);
  assert.match(warning, /Review ratings/);
  assert.equal(writes.length, 1);
});
