import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from './harness.mjs';

const flush = () => new Promise(setImmediate);
const standing = { band: 'S', score: 91, lists: 2, rank: 1, total: 12 };

function setup(load) {
  const events = new Map();
  const document = {
    addEventListener: (event, fn) => events.set(event, fn),
    removeEventListener: (event, fn) => {
      if (events.get(event) === fn) events.delete(event);
    },
  };
  const calls = [];
  const fetch = async (_, { body, signal }) => {
    const { args } = JSON.parse(body).variables;
    assert.equal(args.op, 'cardTiers');
    calls.push({ ...args, signal });
    const cards = Object.fromEntries((await load(args, calls.length)).map((id) => [id, standing]));
    return { ok: true, json: async () => ({ data: { runPluginOperation: { ranked: true, cards } } }) };
  };
  const { cardTiers } = app(fetch, {}, { document, AbortController, queueMicrotask });
  return { calls, events, subscribe: cardTiers('scenes') };
}

test('one lookup per group of up to 500 distinct card IDs, including unrated placements', async () => {
  const { events, calls, subscribe } = setup(({ ids }) => ids.filter((id) => id !== '2'));
  const shown = [];
  const cards = ['1', ...Array.from({ length: 501 }, (_, i) => String(i + 1))];
  const remove = cards.map((id) => subscribe({ id, show: (result) => shown.push(result?.band ?? result) }));
  await flush();
  assert.deepEqual(
    calls.map((c) => [c.kind, c.ids.length]),
    [
      ['scenes', 500],
      ['scenes', 1],
    ],
  );
  assert.equal(shown.filter((name) => name === standing.band).length, 501);
  assert.equal(shown.filter((name) => name === 'unranked').length, 1);
  remove.forEach((fn) => fn());
  assert.equal(events.size, 0);
});

test('removed cards do not trigger work or receive stale tiers after navigation', async () => {
  let finish;
  const { calls, subscribe } = setup((_, n) =>
    n === 1
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : [],
  );
  const shown = [];
  const card = { id: '1', show: (value) => shown.push(value) };
  subscribe(card)();
  await flush();
  assert.equal(calls.length, 0);
  const remove = subscribe(card);
  await flush();
  remove();
  assert.equal(calls[0].signal.aborted, true);
  const close = subscribe(card);
  finish(['1']);
  await flush();
  assert.deepEqual(shown, ['unranked']);
  close();
});

test('returning to the tab refreshes mounted cards and clears an unplaced tier', async () => {
  const { calls, events, subscribe } = setup((_, n) => (n === 1 ? ['9'] : []));
  const shown = [];
  const remove = subscribe({ id: '9', show: (value) => shown.push(value?.band ?? value) });
  await flush();
  events.get('visibilitychange')();
  await flush();
  assert.equal(calls.length, 2);
  assert.deepEqual(shown, [standing.band, 'unranked']);
  remove();
});
