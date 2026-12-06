// The fail-closed source patches for the pinned statechart scripts. Pure string
// work, so the Node load hook and the Bun plugin can share exactly one definition
// of what is replaced and what the result must still contain.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { scriptsRoot } from './paths.mjs';

const runURL = new URL('run.ts', scriptsRoot).href;
const leanRunURL = new URL('lean/run.ts', scriptsRoot).href;
const toolsURL = new URL('./tlc-tools.mjs', import.meta.url).href;
const lakeToolsURL = new URL('./lake-tools.mjs', import.meta.url).href;

const resolver = [
  'async function findTlc(cwd: string) {',
  '  const { TLA2TOOLS, JAVA } = process.env;',
  '  if (TLA2TOOLS) return { jar: TLA2TOOLS, java: JAVA || "java" };',
  '  const mise = (...args: string[]) =>',
  '    runChild("mise", args, { cwd, env: { ...process.env, MISE_CEILING_PATHS: cwd } });',
  '  const where = () =>',
  '    Promise.all([mise("where", TLC_TOOL), mise("which", "java", "--tool", JAVA_TOOL)]);',
  '  let found = await where();',
  '  if (found.some((r) => r.status !== 0)) {',
  '    const r = await mise("install", JAVA_TOOL, TLC_TOOL);',
  '    if (r.status !== 0)',
  '      throw new Error(',
  '        `Cannot find TLC: mise install failed: \${r.error?.message ?? r.stderr.trim()}\\nOr set TLA2TOOLS to the path of tla2tools.jar, and JAVA to a java binary (Java 11 or later).`,',
  '      );',
  '    found = await where();',
  '  }',
  '  return {',
  '    jar: path.join(found[0].stdout.trim(), "tla2tools.jar"),',
  '    java: JAVA || found[1].stdout.trim(),',
  '  };',
  '}',
].join('\n');

// Upstream resolves Lean through LEAN_SYSROOT, then a bare `lean`/`lake` on PATH,
// then a mise http:lean install that downloads Lean 4.34.1. Both of the latter
// paths can install a toolchain: mise explicitly, and elan's PATH proxies by
// selecting and downloading whatever lean-toolchain names. Pi replaces the whole
// resolver with lake-tools.mjs, which never runs a bare lean/lake, never runs
// mise or elan, and verifies both binaries report the wanted version.
const leanResolver = [
  'async function resolveToolchain(input: {',
  '  pkgDir: string;',
  '  pinnedVersion: string | undefined;',
  '  signal: AbortSignal | undefined;',
  '}): Promise<Toolchain> {',
  '  const wanted = input.pinnedVersion ? assertSupportedLean(input.pinnedVersion) : SUPPORTED_LEAN;',
  '  const sysroot = process.env.LEAN_SYSROOT;',
  '  if (sysroot) {',
  '    const binDir = path.join(sysroot, "bin");',
  '    const lean = path.join(binDir, binName("lean"));',
  '    const lake = path.join(binDir, binName("lake"));',
  '    if (!fs.existsSync(lean) || !fs.existsSync(lake)) {',
  '      throw new Error(`LEAN_SYSROOT=\${sysroot} is missing bin/lean or bin/lake.`);',
  '    }',
  '    const env = withBinDir(binDir, process.env);',
  '    await verifyLeanVersion({',
  '      lean,',
  '      env,',
  '      cwd: input.pkgDir,',
  '      wanted,',
  '      source: `LEAN_SYSROOT=\${sysroot}`,',
  '      signal: input.signal,',
  '    });',
  '    return { lean, lake, env };',
  '  }',
  '',
  '  const probe = await runChild({',
  '    file: "lean",',
  '    args: ["--version"],',
  '    cwd: input.pkgDir,',
  '    env: process.env,',
  '    signal: input.signal,',
  '  });',
  '  if (probe.status === 0 && !probe.error) {',
  '    const found = parseLeanVersionOutput(probe.stdout);',
  '    if (found !== wanted) {',
  '      throw new Error(',
  '        `Lean on PATH is \${found ?? "unknown"}, but statechart requires \${wanted}. Set LEAN_SYSROOT to a \${wanted} toolchain.`,',
  '      );',
  '    }',
  '    const lakeProbe = await runChild({',
  '      file: "lake",',
  '      args: ["--version"],',
  '      cwd: input.pkgDir,',
  '      env: process.env,',
  '      signal: input.signal,',
  '    });',
  '    if (lakeProbe.status === 0 && !lakeProbe.error) {',
  '      return { lean: "lean", lake: "lake", env: process.env };',
  '    }',
  '  }',
  '',
  '  const platform = platformKeyOf({ platform: process.platform, arch: process.arch });',
  '  const toolSpec = platform ? miseLeanTool({ version: wanted, platform }) : undefined;',
  '  if (toolSpec) {',
  '    const miseEnv = { ...process.env, MISE_CEILING_PATHS: input.pkgDir };',
  '    let where = await runChild({',
  '      file: "mise",',
  '      args: ["where", toolSpec],',
  '      cwd: input.pkgDir,',
  '      env: miseEnv,',
  '      signal: input.signal,',
  '    });',
  '    if (where.status !== 0 && !where.error) {',
  '      const installed = await runChild({',
  '        file: "mise",',
  '        args: ["install", toolSpec],',
  '        cwd: input.pkgDir,',
  '        env: miseEnv,',
  '        signal: input.signal,',
  '      });',
  '      if (installed.status === 0) {',
  '        where = await runChild({',
  '          file: "mise",',
  '          args: ["where", toolSpec],',
  '          cwd: input.pkgDir,',
  '          env: miseEnv,',
  '          signal: input.signal,',
  '        });',
  '      }',
  '    }',
  '    if (where.status === 0 && !where.error) {',
  '      const root = where.stdout.trim();',
  '      const candidates = [',
  '        path.join(root, "bin"),',
  '        ...fs',
  '          .readdirSync(root, { withFileTypes: true })',
  '          .filter((e) => e.isDirectory())',
  '          .map((e) => path.join(root, e.name, "bin")),',
  '      ];',
  '      for (const binDir of candidates) {',
  '        const lean = path.join(binDir, binName("lean"));',
  '        const lake = path.join(binDir, binName("lake"));',
  '        if (fs.existsSync(lean) && fs.existsSync(lake)) {',
  '          const env = withBinDir(binDir, process.env);',
  '          await verifyLeanVersion({',
  '            lean,',
  '            env,',
  '            cwd: input.pkgDir,',
  '            wanted,',
  '            source: `mise toolchain \${toolSpec}`,',
  '            signal: input.signal,',
  '          });',
  '          return { lean, lake, env };',
  '        }',
  '      }',
  '    }',
  '  }',
  '',
  '  throw new Error(',
  '    [',
  '      `Cannot find Lean \${wanted}.`,',
  '      "Install elan (https://github.com/leanprover/elan) or set LEAN_SYSROOT.",',
  '    ].join("\\n"),',
  '  );',
  '}',
].join('\n');

const leanReplacement = [
  'async function resolveToolchain(input: {',
  '  pkgDir: string;',
  '  pinnedVersion: string | undefined;',
  '  signal: AbortSignal | undefined;',
  '}): Promise<Toolchain> {',
  '  const wanted = input.pinnedVersion ? assertSupportedLean(input.pinnedVersion) : SUPPORTED_LEAN;',
  `  return (await import(${JSON.stringify(lakeToolsURL)})).findLean({ wanted, cwd: input.pkgDir, signal: input.signal });`,
  '}',
].join('\n');

export const tlcReplacement = `async function findTlc(cwd: string) { return (await import(${JSON.stringify(toolsURL)})).findTlc(); }`;

function replaceOnce(source, anchor, replacement, label) {
  assert.equal(source.split(anchor).length, 2,
    `Statechart adapter no longer matches the pinned ${label}; refusing to execute. Review the adapter before updating the snapshot.`);
  return source.replace(anchor, replacement);
}

/**
 * Patch the two pinned resolvers by URL. Returns the patched source, or null when
 * the URL is not one this adapter owns. Throws when a pinned anchor has drifted,
 * so a runtime that cannot patch fails loudly instead of running upstream as-is.
 */
export function patchSource(url, source) {
  if (url === runURL) return replaceOnce(source, resolver, tlcReplacement, 'run.ts');
  if (url !== leanRunURL) return null;
  const patched = replaceOnce(source, leanResolver, leanReplacement, 'lean/run.ts');
  // The substitution must leave no way to install or probe a proxy.
  assert.doesNotMatch(patched, /file: "mise"/,
    'Statechart adapter left a mise call in lean/run.ts; refusing to execute.');
  assert.doesNotMatch(patched, /file: "lean"/,
    'Statechart adapter left a bare lean invocation in lean/run.ts; refusing to execute.');
  assert.doesNotMatch(patched, /file: "lake"/,
    'Statechart adapter left a bare lake invocation in lean/run.ts; refusing to execute.');
  assert.match(patched, /\.findLean\(\{ wanted, cwd: input\.pkgDir/,
    'Statechart adapter lost the Pi Lean resolver; refusing to execute.');
  return patched;
}

export { runURL, leanRunURL };
