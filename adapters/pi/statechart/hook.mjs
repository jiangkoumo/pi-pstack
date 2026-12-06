// Node's registration for the pinned statechart patches. Node-only: it uses
// module.registerHooks, which Bun 1.4 does not provide. Bun loads bun-plugin.mjs
// instead; both runtimes apply the same patchSource().
import { registerHooks } from 'node:module';
import { patchSource, runURL, leanRunURL } from './patch.mjs';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url !== runURL && url !== leanRunURL) return loaded;
    const source = typeof loaded.source === 'string'
      ? loaded.source
      : Buffer.from(loaded.source).toString('utf8');
    const patched = patchSource(url, source);
    return patched === null ? loaded : { ...loaded, source: patched };
  },
});
