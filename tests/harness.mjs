import { testBundle } from './bundle.mjs';
import { runInNewContext } from 'node:vm';

export const source = await testBundle();
export function app(fetch, react = {}, globals = {}) {
  const api = {
    React: { Component: class {}, memo: (fn) => fn, ...react },
    libraries: { Bootstrap: { Button: 'button', Form: { Control: 'select' } } },
    components: {},
    register: { route() {} },
    patch: { before() {}, after() {} },
  };
  const ctx = { window: { PluginApi: api, innerHeight: 950 }, fetch, crypto, URLSearchParams, ...globals };
  runInNewContext(source, ctx);
  return { ...ctx.pluginTests, window: ctx.window };
}
