import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './harness.mjs';

const reply = (data) => ({ ok: true, json: async () => ({ data }) });
const signal = () => new AbortController().signal;
const subject = { kind: 'scenes', item: '6' };
const noop = () => {};

test('a detail page reads every list an item is on with one lookup', async () => {
  const context = { rev: 2, tiers: [{ id: 'S' }], lists: [{ id: 'all', tier: 'S', rank: 1, population: 4 }], choices: [] };
  const calls = [];
  const ui = app(async (_, init) => {
    calls.push(JSON.parse(init.body).variables.args);
    return reply({ runPluginOperation: context });
  });
  assert.deepEqual(JSON.parse(JSON.stringify(await ui.readRank(subject, signal()))), context);
  assert.deepEqual(calls, [{ op: 'rankContext', kind: 'scenes', item: '6' }]);
});

test('Item fragments apply to stable board URLs only', () => {
  const ui = app();
  const url = (path) => new URL(path, 'https://stash.test');
  for (const view of ['all', '1'.repeat(32)]) {
    const path = ui.rankPath('performers', view, '42');
    assert.equal(path, ui.viewPath('performers', view) + '#item=42');
    assert.equal(ui.readView(url(path)).target, '42');
    for (const invalid of ['0', '00', '-3', '1.2', '2&edit=1', 'x', '1'.repeat(20)])
      assert.equal(ui.readView(url(path.replace('42', invalid))).target, undefined);
  }
  const draft = url(ui.viewPath('scenes', 'draft', { q: 'Title' }) + '&item=42');
  assert.equal(ui.readView(draft).target, undefined);
  assert.equal(ui.readView(draft).filters.q, 'Title');
});

test('Removed lists and changed filters redirect to the global item before opening a candidate session', async () => {
  const view = 'a'.repeat(32);
  for (const removed of [true, false]) {
    let effect, replacement;
    const calls = [];
    const ui = app(
      async (_, init) => {
        const { args } = JSON.parse(init.body).variables;
        calls.push(args?.op ?? 'match');
        if (!args) return reply({ findScenes: { count: 1, scenes: [{ id: '7' }] } });
        const views = removed ? [] : [{ kind: 'scenes', id: view, filters: { q: 'changed' } }];
        return reply({ runPluginOperation: { views, folders: [] } });
      },
      {
        useState: (initial) => [typeof initial === 'function' ? initial() : initial, noop],
        useMemo: (fn) => fn(),
        useRef: (current) => ({ current }),
        useEffect: (fn) => {
          effect ??= fn;
        },
        createElement: noop,
      },
      { AbortController },
    );
    ui.Workspace({
      selection: { kind: 'scenes', view, filters: {}, target: '6' },
      history: { location: {}, replace: (path) => (replacement = path) },
      setLibrary: noop,
    });
    const cleanup = effect();
    await new Promise(setImmediate);
    cleanup();
    assert.equal(replacement, ui.rankPath('scenes', 'all', '6'));
    assert.deepEqual(calls, removed ? ['library'] : ['library', 'match']);
  }
});

test('A jump waits for measurement and matching, finds a virtual tile, then respects later scrolling', () => {
  let highlighted = '',
    timer,
    cleanup;
  const ui = app(
    undefined,
    {
      useState: () => [highlighted, (v) => (highlighted = v)],
      useLayoutEffect: (fn) => fn(),
      useEffect: (fn) => (cleanup = fn()),
    },
    {
      setTimeout: (fn, ms) => {
        timer = { fn, ms };
        return 1;
      },
      clearTimeout: () => (timer = null),
    },
  );
  const ids = Array.from({ length: 50000 }, (_, i) => String(i + 1));
  const grid = ui.layout([{ id: 'A' }, { id: 'B' }], { A: ['a', 'b', 'c', 'd'], B: ids }, 210, 350, 0, 70);
  assert.ok(!grid[1].shown.some((cell) => cell.id === '49888'));
  const pane = { current: { scrollTop: 0 } },
    visited = { current: null };
  const render = (ready, h = 350) =>
    ui.useRankJump('49888', ready, grid, { pane, dim: { w: 210, h }, size: 70, visited });
  render(false);
  render(true, 0);
  assert.equal(pane.current.scrollTop, 0);
  render(true);
  assert.equal(pane.current.scrollTop, 143 + Math.floor(49887 / 3) * 70 - 140);
  assert.equal(highlighted, '49888');
  pane.current.scrollTop = 70;
  render(true);
  assert.equal(pane.current.scrollTop, 70);
  assert.equal(timer.ms, 2000);
  timer.fn();
  assert.equal(highlighted, '');
  cleanup();
  assert.equal(timer, null);
  assert.equal(ui.targetTop(grid, 'unknown', 70, 350), null);
});
