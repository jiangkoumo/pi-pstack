// Where the pinned statechart scripts live. Kept free of node:module so the entry
// can be imported on Node, Bun, and Deno; only the Node hook registers load hooks.
import { realpathSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sourceRoot = process.env.PSTACK_STATECHART_SOURCE_ROOT;
if (sourceRoot && !isAbsolute(sourceRoot)) throw new Error('PSTACK_STATECHART_SOURCE_ROOT must be absolute');

export const scriptsRoot = sourceRoot
  ? pathToFileURL(realpathSync(resolve(sourceRoot, 'scripts')) + '/')
  : new URL('../../../skills/statechart/scripts/', import.meta.url);
