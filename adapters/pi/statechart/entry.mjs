#!/usr/bin/env node
// Pi boundary for the byte-preserved TS compiler. The upstream parent owns cancellation.
import { scriptsRoot } from './paths.mjs';

const usage = `Usage: node <package>/adapters/pi/statechart/entry.mjs SPEC.tla [--config FILE] [--view FILE] [--out DIR]
       node <package>/adapters/pi/statechart/entry.mjs FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR]
TLA+: writes report.md, tlc.out, and chart.mmd when there is a chart. Above 500 states only
counterexamples are drawn; a model with no broken rule may have no chart.
Lean 4: writes report.md, facts.json, lemmas.mmd, and proof.mmd when the theorem has steps.
Exit: 0 all rules hold or the proof is clean, 1 a rule broke or the proof has an audit
finding, 2 tool error, 130 SIGINT, 143 SIGTERM.
Read report.md: "not checked" is never a formal pass.
TLA+ reads TLA2TOOLS (or TLA2TOOLS_JAR) and JAVA from the environment.
Lean 4 reads LEAN_SYSROOT, or lean and lake on PATH; both must report v4.34.1.
Nothing is installed for you.
Render Mermaid separately as SVG with Pele 1.9.0; --png is unavailable.`;

const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log(usage);
} else if (['from-spec', 'from-chart', 'render'].includes(args[0]) ||
    args.some(arg => ['--cover', '--fixed', '--against', '--png'].includes(arg.split('=')[0]))) {
  console.error(`Statechart CLI changed: from-spec/from-chart and --cover/--fixed/--against/--png were removed.
Use SPEC.tla --config FILE --view FILE --out DIR, or FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR].
Replace the old map with a view module.
summary.json is replaced by report.md and tlc.out, or by report.md and facts.json for Lean.
Render chart.mmd, lemmas.mmd, or proof.mmd separately as SVG.
\n${usage}`);
  process.exitCode = 2;
} else {
  // The boundary is a source patch over the pinned scripts. Node applies it with
  // module.registerHooks and Bun with a plugin; both are registered here and again
  // in the detached worker through execArgv. A runtime that cannot apply it must
  // refuse a real run instead of falling back to upstream's mise installer.
  const registry = typeof Bun !== 'undefined' && typeof Bun.plugin === 'function'
    ? './bun-plugin.mjs'
    : './hook.mjs';
  if (registry === './hook.mjs' && typeof process.versions.deno === 'string') {
    // Deno's registerHooks accepts a hook but never rewrites the loaded source, so
    // the patches would be inert and upstream's mise installer would run. Refuse.
    console.error('The Pi statechart boundary cannot patch the pinned scripts on Deno, so it refuses this run. Use Node 22.18 to 22.x, Node 23.6 or later, or Bun 1.1.5 or later.');
    process.exitCode = 2;
  } else {
    if (registry === './bun-plugin.mjs') {
      process.execArgv.push('--preload', new URL(registry, import.meta.url).href);
    } else {
      // registerHooks is process-local. --import repeats registration in the detached worker.
      process.execArgv.push('--import', new URL(registry, import.meta.url).href);
    }
    await import(new URL('statechart.ts', scriptsRoot).href);
  }
}
