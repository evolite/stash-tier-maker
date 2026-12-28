import { build } from 'esbuild-wasm';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function uiOptions(output = 'dist') {
  return {
    absWorkingDir: root,
    entryPoints: { 'tier-maker': './ui/index' },
    outdir: join(output, 'stash-tier-maker', 'ui'),
    bundle: true,
    format: 'iife',
    target: 'es2022',
    define: { __PLUGIN_ID__: JSON.stringify('stash-tier-maker') },
    // Guard module initialization too. Stash owns React, including its hooks and memo.
    banner: { js: 'if (window.PluginApi?.React && window.PluginApi?.register) {' },
    footer: { js: '}' },
  };
}

if (import.meta.main) await build({ ...uiOptions(process.argv[2]), minify: true });
