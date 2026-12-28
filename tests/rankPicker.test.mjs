import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from './harness.mjs';

test('an item page offers only the tier lists whose filters match it', async () => {
  const choices = [
    { id: 'general', name: 'General', filters: {} },
    { id: 'in', name: 'Matches', filters: { q: 'yes' } },
    { id: 'out', name: 'Other', filters: { q: 'no' } },
    { id: 'rest', name: 'Unsorted', filters: {}, rest: true },
  ];
  const wheres = [];
  const fetch = async (_, { body }) => {
    const { variables } = JSON.parse(body);
    if (variables.args)
      return { ok: true, json: async () => ({ data: { runPluginOperation: { lists: [], choices } } }) };
    wheres.push(variables.where);
    const scenes = variables.f.q === 'yes' ? [{ id: '7' }] : [];
    return { ok: true, json: async () => ({ data: { findScenes: { count: scenes.length, scenes } } }) };
  };
  const { readRank } = app(fetch, {}, { AbortController });
  const placement = await readRank({ kind: 'scenes', item: '7' }, new AbortController().signal);
  assert.deepEqual(
    [...placement.choices].map((x) => x.id),
    ['general', 'in'],
  );
  assert.equal(wheres.length, 2);
  assert.equal(wheres[0].AND.id.value, 7);
});

test('Unsorted takes what no other list matches', async () => {
  const choices = [
    { id: 'out', name: 'Other', filters: { q: 'no' } },
    { id: 'rest', name: 'Unsorted', filters: {}, rest: true },
  ];
  const fetch = async (_, { body }) => {
    const { variables } = JSON.parse(body);
    const data = variables.args
      ? { runPluginOperation: { lists: [], choices } }
      : { findScenes: { count: 0, scenes: [] } };
    return { ok: true, json: async () => ({ data }) };
  };
  const { readRank } = app(fetch, {}, { AbortController });
  const placement = await readRank({ kind: 'scenes', item: '7' }, new AbortController().signal);
  assert.deepEqual(
    [...placement.choices].map((x) => x.id),
    ['rest'],
  );
});

test('the Unsorted pool is every item minus what the saved lists match', async () => {
  const found = { '': ['1', '2', '3'], a: ['1'], b: ['3'] };
  const fetch = async (_, { body }) => {
    const scenes = found[JSON.parse(body).variables.f.q].map((id) => ({ id }));
    return { ok: true, json: async () => ({ data: { findScenes: { count: scenes.length, scenes } } }) };
  };
  const { matching } = app(fetch, {}, { AbortController });
  const pool = await matching('scenes', { rest: [{ q: 'a' }, { q: 'b' }] });
  assert.deepEqual([...pool.ids], ['2']);
});
