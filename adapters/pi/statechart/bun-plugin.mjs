// Bun's registration for the pinned statechart patches. Bun 1.4 has no
// module.registerHooks, so the same patchSource() is applied through Bun's plugin
// onLoad hook. The launcher and entry preload this file with `--preload`; Bun
// forwards process.execArgv to the detached worker, so the worker is patched too.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { patchSource, runURL, leanRunURL } from './patch.mjs';

const escaped = path => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

if (typeof Bun === 'undefined' || typeof Bun.plugin !== 'function') {
  throw new Error('bun-plugin.mjs must be preloaded by Bun; use entry.mjs on Node or Deno.');
}

Bun.plugin({
  name: 'pstatechart-pi-boundary',
  setup(build) {
    // The two files patchSource() owns. Anything else is left to Bun's loader.
    const filter = new RegExp(`(?:${[runURL, leanRunURL].map(url => escaped(fileURLToPath(url))).join('|')})$`);
    build.onLoad({ filter }, args => {
      const source = readFileSync(args.path, 'utf8');
      const patched = patchSource(pathToFileURL(args.path).href, source);
      if (patched === null) throw new Error(`Statechart adapter does not own ${args.path}.`);
      return { contents: patched, loader: 'ts' };
    });
  },
});

// Fail at startup, not after the worker starts, when the pinned run.ts no longer
// matches. The Bun adapter test is what proves onLoad itself fires.
{
  const probe = readFileSync(fileURLToPath(runURL), 'utf8');
  if (patchSource(runURL, probe) === null) throw new Error('Statechart adapter failed to patch run.ts under Bun.');
}
