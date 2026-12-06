// Pi's Lean toolchain boundary for the pinned lean/run.ts.
//
// Upstream resolves `lean` and `lake` by bare name on PATH and probes them with
// `--version`. Under elan, PATH holds proxies that select and, if needed, download
// the toolchain named by lean-toolchain; invoking either one is exactly the
// auto-install Pi forbids. So this module never runs a bare `lean` or `lake`.
//
// Resolution order, all without executing anything until an already-installed
// toolchain is located:
//   1. PATH entries that are real, regular files (not elan proxies, not symlinks
//      into an elan bin directory). Version probes run on those absolute paths.
//   2. Lean installed by elan for the wanted version: $ELAN_HOME/toolchains (or
//      ~/.elan/toolchains) with elan's directory name for the toolchain.
//   3. An explicit refusal that names the two safe ways to point Pi at a toolchain.
//
// Lean and Lake are both required to report the wanted version, so a Lean v4.34.1
// paired with a Lake from another release is refused before extraction.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LEAN_VERSION_HINT =
  'Pi never installs Lean, mise, TLC, or Java automatically. Install Lean v4.34.1 yourself, put its real bin directory on PATH, or set LEAN_SYSROOT to it.';

const binName = name => (process.platform === 'win32' ? `${name}.exe` : name);

function withBinDir(binDir, baseEnv) {
  const sep = process.platform === 'win32' ? ';' : ':';
  const prev = baseEnv.PATH ?? '';
  return { ...baseEnv, PATH: prev ? `${binDir}${sep}${prev}` : binDir };
}

function probe(file, env, cwd, signal) {
  return spawnSync(file, ['--version'], { cwd, env, encoding: 'utf8', windowsHide: true, signal });
}

function leanVersionOf(text) {
  const match = String(text).match(/version\s+(\d+\.\d+\.\d+(?:-[A-Za-z0-9._-]+)?)/);
  return match ? `v${match[1]}` : undefined;
}

function lakeVersionOf(text) {
  // Real lake prints "Lake version 5.0.0-src+5045d00 (Lean version 4.34.1)".
  const match = String(text).match(/Lean version\s+(\d+\.\d+\.\d+(?:-[A-Za-z0-9._-]+)?)/);
  return match ? `v${match[1]}` : undefined;
}

const fail = detail => new Error(`${detail}\n${LEAN_VERSION_HINT}`);

function verify(lean, lake, env, cwd, wanted, source, signal) {
  const leanProbe = probe(lean, env, cwd, signal);
  if (leanProbe.error) throw fail(`${source} failed \`lean --version\`: ${leanProbe.error.message}`);
  if (leanProbe.status !== 0) {
    throw fail(`${source} failed \`lean --version\`: ${String(leanProbe.stderr).trim() || `exit ${leanProbe.status}`}`);
  }
  const foundLean = leanVersionOf(leanProbe.stdout);
  if (foundLean !== wanted) {
    throw fail(`${source} is Lean ${foundLean ?? 'unknown'}, but statechart requires ${wanted}.`);
  }
  const lakeProbe = probe(lake, env, cwd, signal);
  if (lakeProbe.error) throw fail(`${source} failed \`lake --version\`: ${lakeProbe.error.message}`);
  if (lakeProbe.status !== 0) {
    throw fail(`${source} failed \`lake --version\`: ${String(lakeProbe.stderr).trim() || `exit ${lakeProbe.status}`}`);
  }
  const foundLake = lakeVersionOf(lakeProbe.stdout);
  if (foundLake !== wanted) {
    throw fail(`${source} has lake for Lean ${foundLake ?? 'unknown'}, but statechart requires ${wanted}.`);
  }
}

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function elanHome() {
  return process.env.ELAN_HOME || path.join(os.homedir(), '.elan');
}

// elan's own bin directory holds the proxies: on POSIX they are hard links or
// symlinks to the elan executable, and on Windows they are copies. Any PATH entry
// that resolves into this directory is a proxy, not an installed compiler.
function elanBinDir() {
  const dir = path.join(elanHome(), 'bin');
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

function isElanProxy(file) {
  const elanBin = elanBinDir();
  const dir = path.dirname(file);
  const resolved = (() => {
    try {
      return realpathSync(file);
    } catch {
      return undefined;
    }
  })();
  if (resolved && path.dirname(resolved) === elanBin) return true;
  // elan installs lean/lake as hard links to (or copies of) its own executable,
  // and keeps an elan binary beside them. A toolchain bin directory never does.
  if (existsSync(path.join(dir, binName('elan')))) return true;
  if (existsSync(path.join(dir, 'elan'))) return true;
  if (resolved && ['elan', 'elan.exe'].includes(path.basename(resolved))) return true;
  try {
    if (lstatSync(file).isSymbolicLink()) {
      const target = realpathSync(file);
      return path.dirname(target) === elanBin || path.basename(target).startsWith('elan');
    }
  } catch {
    return false;
  }
  return false;
}

// elan's toolchain directory name replaces "/" with "--" and ":" with "---".
// v4.34.1 has neither, so the directory is simply "leanprover--lean4---v4.34.1".
function elanToolchainDirs(wanted) {
  const home = elanHome();
  const tag = wanted.startsWith('leanprover/lean4:') ? wanted.slice('leanprover/lean4:'.length) : wanted;
  const candidates = [path.join(home, 'toolchains', `leanprover--lean4---${tag}`)];
  const toolchains = path.join(home, 'toolchains');
  if (existsSync(toolchains)) {
    for (const name of readdirSync(toolchains)) candidates.push(path.join(toolchains, name));
  }
  return [...new Set(candidates)];
}

// Find an already-installed elan toolchain by reading elan's directories. This
// never runs elan, lean, or lake, so it cannot trigger a download.
function findInstalledElanToolchain(wanted, cwd, signal) {
  for (const dir of elanToolchainDirs(wanted)) {
    const bin = path.join(dir, 'bin');
    const lean = path.join(bin, binName('lean'));
    const lake = path.join(bin, binName('lake'));
    if (!isFile(lean) || !isFile(lake)) continue;
    if (isElanProxy(lean) || isElanProxy(lake)) continue;
    const env = withBinDir(bin, process.env);
    verify(lean, lake, env, cwd, wanted, `elan toolchain ${dir}`, signal);
    return { lean, lake, env };
  }
  return undefined;
}

export function findLean(input) {
  const { wanted, cwd, signal } = input;
  let lastError;

  const sysroot = process.env.LEAN_SYSROOT;
  if (sysroot) {
    const binDir = path.join(sysroot, 'bin');
    const lean = path.join(binDir, binName('lean'));
    const lake = path.join(binDir, binName('lake'));
    if (!isFile(lean) || !isFile(lake)) {
      throw fail(`LEAN_SYSROOT=${sysroot} is missing bin/lean or bin/lake.`);
    }
    // LEAN_SYSROOT=$HOME/.elan is a natural reading of "point it at your install",
    // but that bin directory holds elan's proxies. Refuse before probing them.
    if (isElanProxy(lean) || isElanProxy(lake)) {
      throw fail(`LEAN_SYSROOT=${sysroot} points at elan proxies that may download a toolchain when run, so Pi does not run them. Set LEAN_SYSROOT to an installed toolchain's own bin directory, or leave it unset to use elan's installed toolchains.`);
    }
    const env = withBinDir(binDir, process.env);
    verify(lean, lake, env, cwd, wanted, `LEAN_SYSROOT=${sysroot}`, signal);
    return { lean, lake, env };
  }

  // PATH first, but only entries that are real compiler binaries. A bare name is
  // never executed: that is the elan proxy path Pi must not take.
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const lean = path.resolve(dir, binName('lean'));
    const lake = path.resolve(dir, binName('lake'));
    if (!isFile(lean) || !isFile(lake)) continue;
    if (isElanProxy(lean) || isElanProxy(lake)) continue;
    try {
      verify(lean, lake, process.env, cwd, wanted, `PATH ${dir}`, signal);
    } catch (error) {
      // A real but wrong toolchain earlier on PATH must not hide an installed
      // elan toolchain, so keep looking and only report it if nothing matches.
      lastError = error;
      continue;
    }
    return { lean, lake, env: process.env };
  }

  const installed = findInstalledElanToolchain(wanted, cwd, signal);
  if (installed) return installed;

  throw lastError ?? fail(
    `Cannot find an installed Lean ${wanted}. ${path.join(elanHome(), 'bin')} holds elan proxies that may download a toolchain when run, so Pi does not run them.`,
  );
}
