import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, Script } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const file = new URL('../dist/stash-tier-maker/ui/tier-maker.js', import.meta.url);
const bundle = new Script(readFileSync(file, 'utf8'), { filename: file.pathname });

test('the minified script tolerates an absent or incomplete host', () => {
  for (const PluginApi of [undefined, {}, { React }]) bundle.runInNewContext({ window: { PluginApi } });
});

test('the package includes its own theme without overriding Stash variables', () => {
  const css = readFileSync(new URL('../dist/stash-tier-maker/ui/tier-maker.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /--(?:primary|secondary|dark|light|danger|success|warning|bs-[\w-]+)\s*:/);
  assert.match(css, /var\(--primary\b/);
  const defined = new Set(Array.from(css.matchAll(/(--uw-[\w-]+)\s*:/g), (match) => match[1]));
  const sampled = ['--uw-page', '--uw-ink', '--uw-card', '--uw-button', '--uw-button-text', '--uw-secondary'];
  for (const [, token] of css.matchAll(/var\((--uw-[\w-]+)/g)) {
    assert.ok(defined.has(token) || sampled.includes(token), 'missing ' + token);
  }
});

test('Tier Maker loads all detail links on mount without a popover or a second request', async () => {
  const view = 'a'.repeat(32);
  for (const [kind, matches] of [
    ['scenes', true],
    ['performers', true],
    ['studios', true],
    ['scenes', false],
  ]) {
    const patches = new Map(),
      effects = [],
      state = [],
      calls = [];
    let cursor = 0;
    const PluginApi = {
      React: {
        ...React,
        useState(initial) {
          const index = cursor++;
          if (!(index in state)) state[index] = initial;
          return [state[index], (value) => (state[index] = value)];
        },
        useEffect: (fn) => effects.push(fn),
      },
      register: { route() {} },
      patch: { before: (name, fn) => patches.set(name, fn), after: (name, fn) => patches.set(name, fn) },
      libraries: {
        ReactRouterDOM: { Link: ({ to, children }) => React.createElement('a', { href: to }, children) },
      },
    };
    const all = { id: 'all', tier: 'S', rank: 2, population: 2 };
    const listed = { id: view, tier: 'S', rank: 1, population: 1, name: 'My list', folder: '' };
    const snapshot = { rev: 5, tiers: [{ id: 'S' }], lists: matches ? [all, listed] : [all], choices: [] };
    bundle.runInNewContext({
      window: { PluginApi },
      AbortController,
      document: { addEventListener() {}, removeEventListener() {} },
      fetch: async (_, init) => {
        calls.push(JSON.parse(init.body).variables.args);
        return { ok: true, json: async () => ({ data: { runPluginOperation: snapshot } }) };
      },
    });
    const pane = React.createElement('section', { eventKey: 'scene-details-panel' });
    const detail =
      kind === 'scenes'
        ? patches.get('ScenePage.TabContent')({ scene: { id: '2' }, children: [pane] })[0].children[0].props
            .children[0]
        : kind === 'studios'
          ? patches.get('StudioDetailsPanel')({ studio: { id: '2' } }, pane).props.children[0]
          : patches.get('PerformerDetailsPanel.DetailGroup')({ performer: { id: '2' } })[0].children[0];
    assert.equal(renderToStaticMarkup(detail), '');
    const cleanup = effects.map((effect) => effect());
    await new Promise(setImmediate);
    cursor = 0;
    const html = renderToStaticMarkup(detail);
    for (const fn of cleanup) fn?.();
    assert.deepEqual(calls, [{ op: 'rankContext', kind, item: '2' }]);
    assert.doesNotMatch(html, /<button|<dialog|aria-haspopup/);
    assert.ok(html.includes('/plugins/stash-tier-maker/' + kind + '#item=2'));
    if (!matches) {
      assert.equal(html.replace(/<[^>]+>/g, ''), '#2 of 2All scenes');
      continue;
    }
    assert.ok(html.includes('/plugins/stash-tier-maker/' + kind + '/' + view + '#item=2'));
    assert.match(html, /#2.*All (scenes|performers|studios).*#1.*My list/);
  }
});

test('release routes and navigation work', () => {
    const routes = new Map(),
      details = new Map(),
      cards = new Map(),
      patches = [];
    const location = new URL('http://localhost/');
    const PluginApi = {
      // Server rendering has no DOM to measure. Effects run only in the browser.
      React: { ...React, useLayoutEffect: React.useEffect },
      register: { route: (path, component) => routes.set(path, component) },
      patch: {
        before(name, patch) {
          if (name === 'MainNavBar.MenuItems') patches.push(patch);
          else details.set(name, patch);
        },
        after(name, patch) {
          assert.ok(!['SceneList', 'PerformerList', 'StudioList'].includes(name), 'Unexpected Stash list patch: ' + name);
          if (name === 'StudioDetailsPanel') details.set(name, patch);
          else cards.set(name, patch);
        },
      },
      libraries: {
        ReactRouterDOM: { useHistory: () => ({ location }), useLocation: () => location },
        Bootstrap: { Nav: { Link: 'div' }, Button: 'button' },
        ReactFontAwesome: { FontAwesomeIcon: 'svg' },
        FontAwesomeSolid: {},
      },
    };
    const context = createContext({
      window: { PluginApi, location, innerWidth: 1280 },
      URLSearchParams,
      console,
    });
    bundle.runInContext(context);
    assert.deepEqual([...routes.keys()], ['/plugins/stash-tier-maker']);
    assert.equal(patches.length, 1);
    assert.deepEqual(
      [...details.keys()],
      ['ScenePage.TabContent', 'PerformerDetailsPanel.DetailGroup', 'StudioDetailsPanel'],
    );
    assert.deepEqual(
      [...cards.keys()],
      ['SceneCard.Image', 'PerformerCard.Overlays', 'StudioCard'],
    );
    for (const [hook, patch] of cards) {
      const original = React.createElement('span', null, 'Native overlay');
      const studio = hook === 'StudioCard';
      const props = { [studio ? 'studio' : hook === 'SceneCard.Image' ? 'scene' : 'performer']: { id: '32' } };
      const native = studio ? React.createElement('div', { overlays: original }) : original;
      assert.equal(patch({}, {}, native), native);
      const card = patch(props, {}, native);
      const result = studio ? card.props.overlays : card;
      assert.equal(result.props.children[0], original);
      assert.equal(result.props.children[1].props.id, '32');
      assert.equal(renderToStaticMarkup(result), '<span>Native overlay</span>');
      location.pathname = '/plugins/stash-tier-maker/scenes';
      assert.equal(patch(props, {}, native), native);
      location.pathname = '/';
    }
    {
      const pane = React.createElement('section', { eventKey: 'scene-details-panel' }, 'Details');
      const other = React.createElement('section', { eventKey: 'scene-history-panel' }, 'History');
      const [scene] = details.get('ScenePage.TabContent')({ scene: { id: '3' }, children: [pane, other] });
      assert.equal(scene.children[1], other);
      assert.equal(scene.children[0].props.children[0].props.item, '3');
      assert.equal(scene.children[0].props.children[1], 'Details');
      const [performer] = details.get('PerformerDetailsPanel.DetailGroup')({
        performer: { id: '42' },
        children: 'Bio',
      });
      assert.equal(performer.children[0].props.item, '42');
      assert.equal(performer.children[1], 'Bio');
    }
    assert.equal(context.pluginTests, undefined);
    let menu = { children: [] };
    for (let pass = 0; pass < 2; pass++) {
      for (const patch of patches) [menu] = patch(menu);
    }
    assert.equal(menu.children.length, 1);
    for (const [path, App] of routes) {
      location.pathname = path;
      const html = renderToStaticMarkup(React.createElement(App));
      assert.match(html, /<aside\b/);
      assert.match(html, /<\/aside>.*<main\b/);
      assert.match(html, /Loading library/);
    }
  });

test('Tier Maker finds the scene details pane inside another plugin’s fragment', () => {
  const patches = new Map();
  const PluginApi = {
    React,
    register: { route() {} },
    patch: { before: (name, fn) => patches.set(name, fn), after() {} },
    libraries: {},
  };
  bundle.runInNewContext({ window: { PluginApi } });
  const pane = React.createElement('section', { key: 'details', eventKey: 'scene-details-panel' });
  const extra = React.createElement('section', { key: 'extra', eventKey: 'other' });
  const wrapped = React.createElement(React.Fragment, null, [pane], extra);
  const [{ children }] = patches.get('ScenePage.TabContent')({ scene: { id: '2' }, children: wrapped });
  const [[details], other] = children.props.children;
  assert.equal(details.props.children[0].props.item, '2');
  assert.equal(other.props.eventKey, 'other');
});
