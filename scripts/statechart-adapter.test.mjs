import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertUpstreamManifest, sha256Lf } from './upstream-manifest.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const entry = resolve(root, 'adapters/pi/statechart/entry.mjs');
const hasCommand = name => spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).status === 0;
const tools = resolve(root, 'adapters/pi/statechart/tlc-tools.mjs');

// Exercise exactly the resources a clean checkout and the published package contain.
const defaultSourceRoot = resolve(root, 'skills/statechart');

function findWith(env) {
  const script = `import { findTlc } from ${JSON.stringify(new URL('file://' + tools).href)}; try { console.log(JSON.stringify(findTlc())); } catch (e) { console.error(e.message); process.exitCode = 1; }`;
  return spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: root, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000,
  });
}

async function fakeMise() {
  const bin = await mkdtemp(join(tmpdir(), 'statechart-no-mise-'));
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, 'mise'), '#!/bin/sh\necho "mise ran with $*" >&2\nexit 97\n', { mode: 0o755 });
  return bin;
}

test('generated statechart skill routes executable examples through the Pi entry', async () => {
  const skill = await readFile(resolve(root, 'skills/statechart/SKILL.md'), 'utf8');
  const body = skill.replace(/^---\n[\s\S]*?\n---\n/, '');
  assert.ok(body.includes('### Lean 4 proofs'), 'the upstream Lean 4 section must be preserved');
  assert.ok(!body.includes('`scripts/statechart.ts` is TypeScript, so run it with a runtime that can execute TypeScript.'),
    'generated guidance must not tell agents to run the raw TypeScript compiler');
  assert.doesNotMatch(body, /<skill dir>\/scripts\/statechart(?:\.ts)?/,
    'generated guidance must not tell agents to run upstream scripts directly');
  assert.doesNotMatch(body, /`scripts\/statechart` is a POSIX shell script/,
    'generated guidance must not advertise the upstream POSIX shell launcher');
  assert.doesNotMatch(body, /then a pinned `mise` `http:lean` install/,
    'generated guidance must not describe the upstream mise Lean install as the Pi lookup');
  assert.match(body, /Pi never runs a bare `lean`\/`lake` from `PATH`/,
    'generated guidance must say bare PATH proxies are never run');

  const shellBlocks = [...body.matchAll(/^```(?:sh|bash|shell|zsh|console)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)];
  assert.ok(shellBlocks.length > 0, 'the skill must include an executable shell example');
  const commands = shellBlocks.flatMap(([, block]) => block.split('\n'))
    .map(line => line.trim()).filter(line => line && !line.startsWith('#')).join('\n');
  assert.doesNotMatch(commands, /\bscripts\/statechart(?:\.ts)?(?=$|[\s"'`;|&])/m,
    'shell examples must not execute the upstream compiler or launcher');
  assert.match(commands, /^(?:\$\s*)?node <package>\/adapters\/pi\/statechart\/entry\.mjs\s+SPEC\.tla\b/m,
    'an executable Pi entry example must remain available');
  assert.match(commands, /^(?:\$\s*)?node <package>\/adapters\/pi\/statechart\/entry\.mjs\s+FILE\.lean\b/m,
    'the Lean example must route through the Pi entry');
  assert.doesNotMatch(body, /\b(?:first|initial)[ -]run\s+(?:will\s+)?(?:automatically\s+)?(?:installs?|downloads?|sets?\s+up)\b/i,
    'the skill must not promise installation on the first run');
  assert.doesNotMatch(body, /\b(?:installs?|downloads?|sets?\s+up)\b[^.\n]*\b(?:on|during)\s+(?:the\s+)?(?:first|initial)[ -]run\b/i,
    'the skill must not promise installation on the first run');

  const tail = body.slice(body.indexOf('## Pi execution and authority'));
  assert.match(tail, /in Lean 4 mode it takes `FILE\.lean THEOREM \[--view FILE\] \[--tactics\] \[--out DIR\]`/,
    'the Pi tail must name the Lean entry form');
  assert.match(tail, /it never runs `mise install`, `elan`, or any other downloader/i,
    'the Pi tail must forbid Lean installation');
});

test('Pi adapter never installs TLC through mise and explains how to install it', async () => {
  const bin = await fakeMise();
  try {
    const r = findWith({ TLA2TOOLS: undefined, TLA2TOOLS_JAR: undefined, JAVA: undefined, PATH: bin + ':' + (process.env.PATH ?? '') });
    assert.equal(r.status, 1, r.stdout);
    assert.doesNotMatch(r.stderr, /mise ran with/);
    assert.match(r.stderr, /Pi never installs mise, TLC, or Java automatically/);
    assert.match(r.stderr, /TLA2TOOLS/);
  } finally { await rm(bin, { recursive: true, force: true }); }
});

test('Pi adapter uses one absolute configured jar and refuses conflicts or relative paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-adapter-'));
  try {
    const jar = join(dir, 'tla2tools.jar');
    await writeFile(jar, 'not really a jar');
    const conflict = findWith({ TLA2TOOLS: jar, TLA2TOOLS_JAR: join(dir, 'other.jar'), JAVA: undefined });
    assert.equal(conflict.status, 1);
    assert.match(conflict.stderr, /Conflicting TLA2TOOLS and TLA2TOOLS_JAR paths/);
    const relative = findWith({ TLA2TOOLS: 'tla2tools.jar', TLA2TOOLS_JAR: undefined, JAVA: undefined });
    assert.equal(relative.status, 1);
    assert.match(relative.stderr, /absolute path/);
    const ok = findWith({ TLA2TOOLS: jar, TLA2TOOLS_JAR: undefined, JAVA: '/bin/sh' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).jar, await realpath(jar));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('worker process inherits hook and blocks mise invocation', async () => {
  const bin = await fakeMise();
  const dir = await mkdtemp(join(tmpdir(), 'statechart-worker-'));
  try {
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      PSTACK_STATECHART_SOURCE_ROOT: defaultSourceRoot,
      TLA2TOOLS: '',
      TLA2TOOLS_JAR: '',
      JAVA: '',
    };
    delete env.TLA2TOOLS;
    delete env.TLA2TOOLS_JAR;
    delete env.JAVA;

    const out = join(dir, 'out');
    const r = spawnSync(process.execPath, [
      entry,
      resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.tla'),
      '--config', resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.cfg'),
      '--view', resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.view.mjs'),
      '--out', out,
    ], { cwd: dir, env, encoding: 'utf8', timeout: 30_000 });

    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /Cannot find a configured TLC jar/);
    assert.match(r.stderr, /Pi never installs mise, TLC, or Java automatically/);
    assert.doesNotMatch(r.stderr, /mise ran with/, 'worker must not invoke mise');
  } finally {
    await rm(bin, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('entry.mjs prints usage on --help and -h', () => {
  for (const flag of ['--help', '-h']) {
    const r = spawnSync(process.execPath, [entry, flag], { cwd: root, encoding: 'utf8', timeout: 10_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Usage: node <package>\/adapters\/pi\/statechart\/entry\.mjs SPEC\.tla/);
    assert.match(r.stdout, /node <package>\/adapters\/pi\/statechart\/entry\.mjs FILE\.lean THEOREM \[--view FILE\] \[--tactics\]/);
    assert.match(r.stdout, /TLA\+: writes report\.md, tlc\.out, and chart\.mmd/);
    assert.match(r.stdout, /Lean 4: writes report\.md, facts\.json, lemmas\.mmd, and proof\.mmd/);
    assert.match(r.stdout, /Lean 4 reads LEAN_SYSROOT, or lean and lake on PATH; both must report v4\.34\.1/);
    assert.match(r.stdout, /Nothing is installed for you/);
    assert.match(r.stdout, /Render Mermaid separately as SVG with Pele 1\.9\.0; --png is unavailable/);
  }
});

test('entry.mjs rejects removed commands and legacy options with clear migration guidance', () => {
  const rejected = [
    ['from-spec', 'CoverGap.tla'],
    ['from-chart', 'CoverGap.mmd'],
    ['render', 'CoverGap.mmd'],
    ['CoverGap.tla', '--cover'],
    ['CoverGap.tla', '--fixed=fix.tla'],
    ['CoverGap.tla', '--against=against.tla'],
    ['CoverGap.tla', '--png'],
  ];

  for (const args of rejected) {
    const r = spawnSync(process.execPath, [entry, ...args], { cwd: root, encoding: 'utf8', timeout: 10_000 });
    assert.equal(r.status, 2, `expected exit code 2 for args: ${args.join(' ')}`);
    assert.match(r.stderr, /Statechart CLI changed: from-spec\/from-chart and --cover\/--fixed\/--against\/--png were removed/);
    assert.match(r.stderr, /Use SPEC\.tla --config FILE --view FILE --out DIR, or FILE\.lean THEOREM/);
    assert.match(r.stderr, /summary\.json is replaced by report\.md and tlc\.out, or by report\.md and facts\.json for Lean/);
    assert.match(r.stderr, /Render chart\.mmd, lemmas\.mmd, or proof\.mmd separately as SVG/);
  }
});

test('hook enforces fail-closed protection when upstream run.ts changes', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'fail-closed-'));
  try {
    const scriptsDir = join(temp, 'scripts');
    await mkdir(scriptsDir, { recursive: true });
    if (defaultSourceRoot && existsSync(join(defaultSourceRoot, 'scripts'))) {
      cpSync(join(defaultSourceRoot, 'scripts'), scriptsDir, { recursive: true });
    }
    // Deliberately rename the resolver upstream, keeping the file otherwise valid,
    // so the anchor no longer matches and the hook must refuse before dispatch.
    const runText = await readFile(join(scriptsDir, 'run.ts'), 'utf8');
    await writeFile(join(scriptsDir, 'run.ts'), runText.replace('async function findTlc(cwd: string) {', 'async function resolveTlc(cwd: string) {'));

    const r = spawnSync(process.execPath, [
      entry,
      resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.tla'),
    ], {
      cwd: temp,
      env: { ...process.env, PSTACK_STATECHART_SOURCE_ROOT: temp },
      encoding: 'utf8',
      timeout: 10_000,
    });

    // The parent imports run.ts too, so the refused patch is a tool error (2).
    assert.equal(r.status, 2, `status: ${r.status}, stderr: ${r.stderr}`);
    assert.match(r.stderr, /AssertionError.*Statechart adapter no longer matches the pinned run.ts; refusing to execute/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('hook enforces fail-closed protection when upstream lean/run.ts changes', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'fail-closed-lean-'));
  try {
    const scriptsDir = join(temp, 'scripts');
    await mkdir(join(scriptsDir, 'lean'), { recursive: true });
    cpSync(join(defaultSourceRoot, 'scripts'), scriptsDir, { recursive: true });
    // Replace the mise fallback with unrelated code so the anchor no longer matches.
    const leanRun = await readFile(join(scriptsDir, 'lean/run.ts'), 'utf8');
    const anchorStart = leanRun.indexOf('  const platform = platformKeyOf');
    const anchorEnd = leanRun.indexOf('\n  }\n', anchorStart) + 4;
    await writeFile(join(scriptsDir, 'lean/run.ts'),
      leanRun.slice(0, anchorStart) + '  // resolver rewritten upstream\n' + leanRun.slice(anchorEnd));

    const r = spawnSync(process.execPath, [entry, 'Clean.lean', 'main'], {
      cwd: temp,
      env: { ...process.env, PSTACK_STATECHART_SOURCE_ROOT: temp, STATECHART_LEAN_REPLAY: join(defaultSourceRoot, 'scripts/test/lean-corpus/Clean') },
      encoding: 'utf8',
      timeout: 30_000,
    });

    // lean/run.ts is imported by the detached worker, so a refused patch surfaces
    // as a tool error from the parent rather than the parent's own assertion.
    assert.equal(r.status, 2, `status: ${r.status}, stderr: ${r.stderr}`);
    assert.match(r.stderr, /AssertionError.*Statechart adapter no longer matches the pinned lean\/run\.ts; refusing to execute/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('every packaged Lean entry point refuses to call mise when no Lean is installed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-lean-nomise-'));
  try {
    const bin = join(dir, 'bin');
    await mkdir(bin, { recursive: true });
    const log = join(dir, 'mise.log');
    // Records the invocation and fails, exactly like the review's shim. A real
    // mise would install Lean here, so any recorded call is the regression.
    await writeFile(join(bin, 'mise'), '#!/bin/sh\nprintf "%s\\n" "$1" >> "$MISE_PROBE_LOG"\nexit 1\n', { mode: 0o755 });
    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True := by\n  trivial\n');

    const env = {
      ...process.env,
      PATH: `${bin}${delimiter}${dirname(process.execPath)}${delimiter}/usr/bin${delimiter}/bin`,
      MISE_PROBE_LOG: log,
    };
    for (const key of ['LEAN_SYSROOT', 'STATECHART_LEAN_REPLAY']) delete env[key];

    const launcher = resolve(root, 'skills/statechart/scripts/statechart');
    const entries = [
      ['entry.mjs', [process.execPath, entry]],
      ['packaged launcher', [launcher]],
    ];
    for (const [label, command] of entries) {
      const out = join(dir, `out-${label.replace(/\W+/g, '-')}`);
      const r = spawnSync(command[0], [...command.slice(1), leanFile, 'demo', '--out', out], {
        cwd: dir, env, encoding: 'utf8', timeout: 60_000,
      });
      assert.equal(r.status, 2, `${label}: ${r.stdout}\n${r.stderr}`);
      assert.match(r.stderr, /Cannot find an installed Lean v4\.34\.1/, label);
      assert.match(r.stderr, /Pi never installs Lean, mise, TLC, or Java automatically/, label);
      assert.equal(existsSync(out), false, `${label}: a refused toolchain lookup must write nothing`);
    }
    assert.equal(existsSync(log), false, `mise was invoked:\n${existsSync(log) ? await readFile(log, 'utf8') : ''}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Pi adapter never resolves Lean through mise and reports the pinned version', async () => {
  const bin = await fakeMise();
  const dir = await mkdtemp(join(tmpdir(), 'statechart-lean-'));
  try {
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      PSTACK_STATECHART_SOURCE_ROOT: defaultSourceRoot,
      STATECHART_LEAN_REPLAY: '',
    };
    for (const key of ['LEAN_SYSROOT', 'STATECHART_LEAN_REPLAY']) delete env[key];

    const r = spawnSync(process.execPath, [
      entry,
      resolve(defaultSourceRoot, 'scripts/test/lean-corpus/Clean/Clean.lean'),
      'main',
      '--out', join(dir, 'out'),
    ], { cwd: dir, env, encoding: 'utf8', timeout: 30_000 });

    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /Cannot find an installed Lean v4\.34\.1/);
    assert.match(r.stderr, /Pi never installs Lean, mise, TLC, or Java automatically/);
    assert.doesNotMatch(r.stderr, /mise ran with/, 'Lean resolution must not invoke mise');
    assert.equal(existsSync(join(dir, 'out')), false, 'a failed toolchain lookup must write nothing');
  } finally {
    await rm(bin, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('Pi adapter rejects a LEAN_SYSROOT that is not exactly v4.34.1 before extracting', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-lean-sysroot-'));
  try {
    const binDir = join(dir, 'lean-4.32.2', 'bin');
    await mkdir(binDir, { recursive: true });
    await writeFile(join(binDir, 'lean'), '#!/bin/sh\necho "Lean (version 4.32.2, x86_64-unknown-linux-gnu, Release)"\n', { mode: 0o755 });
    await writeFile(join(binDir, 'lake'), '#!/bin/sh\necho "Lake version 5.0.0 (Lean version 4.32.2)"\n', { mode: 0o755 });

    const r = spawnSync(process.execPath, [
      entry,
      resolve(defaultSourceRoot, 'scripts/test/lean-corpus/Clean/Clean.lean'),
      'main',
      '--out', join(dir, 'out'),
    ], {
      cwd: dir,
      env: { ...process.env, LEAN_SYSROOT: join(dir, 'lean-4.32.2'), STATECHART_LEAN_REPLAY: '' },
      encoding: 'utf8',
      timeout: 30_000,
    });

    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    // The new resolver checks Lean first, so this fixture fails on the lean version.
    assert.match(r.stderr, /is Lean v4\.32\.2, but statechart requires v4\.34\.1/);
    assert.equal(existsSync(join(dir, 'out')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('entry.mjs passes --tactics through to the Lean compiler', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-lean-tactics-'));
  try {
    const corpus = resolve(defaultSourceRoot, 'scripts/test/lean-corpus/Clean');
    const run = extra => spawnSync(process.execPath, [
      entry,
      resolve(corpus, 'Clean.lean'),
      'main',
      ...extra,
      '--out', join(dir, extra.length ? 'with' : 'without'),
    ], {
      cwd: dir,
      env: { ...process.env, STATECHART_LEAN_REPLAY: corpus },
      encoding: 'utf8',
      timeout: 30_000,
    });

    const plain = run([]);
    assert.equal(plain.status, 0, plain.stderr);
    const plainProof = await readFile(join(dir, 'without', 'proof.mmd'), 'utf8');
    assert.doesNotMatch(plainProof, /induction n with/);

    const tactics = run(['--tactics']);
    assert.equal(tactics.status, 0, tactics.stderr);
    const tacticsProof = await readFile(join(dir, 'with', 'proof.mmd'), 'utf8');
    assert.match(tacticsProof, /induction n with/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// A fake toolchain directory: a lean that reports v4.34.1, and a lake that reports
// a different Lean release. Upstream checks only that lake exists (LEAN_SYSROOT)
// or that it exits 0 (PATH), so this pair used to reach `lean --run`.
async function fakeLeanPair(dir, { leanVersion, lakeVersion, log }) {
  const bin = join(dir, 'bin');
  await mkdir(bin, { recursive: true });
  const record = log ? `printf "%s\\n" "$*" >> ${JSON.stringify(log)}\n` : '';
  await writeFile(join(bin, 'lean'), `#!/bin/sh\n${record}[ "$1" = --version ] && echo 'Lean (version ${leanVersion}, x86_64-unknown-linux-gnu, Release)' && exit 0\nexit 47\n`, { mode: 0o755 });
  await writeFile(join(bin, 'lake'), `#!/bin/sh\n${record}echo 'Lake version 5.0.0 (Lean version ${lakeVersion})'\n`, { mode: 0o755 });
  return bin;
}

test('a Lake from another Lean release fails closed before extraction, on both entry points and both lookups', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-lean-lake-'));
  try {
    const sysroot = join(dir, 'sysroot');
    const log = join(dir, 'calls.log');
    await fakeLeanPair(sysroot, { leanVersion: '4.34.1', lakeVersion: '4.32.2', log });
    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True := by\n  trivial\n');
    const launcher = resolve(root, 'skills/statechart/scripts/statechart');
    const base = { ...process.env };
    for (const key of ['LEAN_SYSROOT', 'STATECHART_LEAN_REPLAY', 'STATECHART_LEAN_EXTRACT_CMD']) delete base[key];

    const runs = [
      ['entry, LEAN_SYSROOT', [process.execPath, entry], { LEAN_SYSROOT: sysroot }],
      ['launcher, LEAN_SYSROOT', [launcher], { LEAN_SYSROOT: sysroot }],
      ['entry, PATH', [process.execPath, entry], { PATH: `${join(sysroot, 'bin')}${delimiter}${base.PATH ?? ''}` }],
      ['launcher, PATH', [launcher], { PATH: `${join(sysroot, 'bin')}${delimiter}${base.PATH ?? ''}` }],
    ];
    for (const [label, command, extra] of runs) {
      await writeFile(log, '');
      const r = spawnSync(command[0], [...command.slice(1), leanFile, 'demo', '--out', join(dir, `out-${label.replace(/\W+/g, '-')}`)], {
        cwd: dir, env: { ...base, ...extra }, encoding: 'utf8', timeout: 60_000,
      });
      assert.equal(r.status, 2, `${label}: ${r.stdout}\n${r.stderr}`);
      assert.match(r.stderr, /has lake for Lean v4\.32\.2, but statechart requires v4\.34\.1/, label);
      assert.doesNotMatch(await readFile(log, 'utf8'), /--run/, `${label} must not start extraction`);
      assert.equal(existsSync(join(dir, `out-${label.replace(/\W+/g, '-')}`)), false, `${label} must write nothing`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// elan installs lean/lake in $ELAN_HOME/bin as links to (or copies of) the elan
// executable. Invoking either proxy selects and may download the toolchain named
// by lean-toolchain, so Pi must never run one. This fixture records every call.
async function fakeElan(dir, { log, toolchain }) {
  const home = join(dir, 'elan');
  const bin = join(home, 'bin');
  await mkdir(bin, { recursive: true });
  const record = `printf "%s\\n" "$(basename "$0") $*" >> ${JSON.stringify(log)}\n`;
  await writeFile(join(bin, 'elan'), `#!/bin/sh\n${record}exit 1\n`, { mode: 0o755 });
  await symlinkSync(join(bin, 'elan'), join(bin, 'lean'));
  await symlinkSync(join(bin, 'elan'), join(bin, 'lake'));
  if (toolchain) {
    const toolchainBin = join(home, 'toolchains', 'leanprover--lean4---v4.34.1', 'bin');
    await mkdir(toolchainBin, { recursive: true });
    await writeFile(join(toolchainBin, 'lean'),
      `#!/bin/sh\n${record}[ "$1" = --version ] && echo 'Lean (version 4.34.1, x86_64-unknown-linux-gnu, Release)' && exit 0\nexit 0\n`,
      { mode: 0o755 });
    await writeFile(join(toolchainBin, 'lake'),
      `#!/bin/sh\n${record}echo 'Lake version 5.0.0 (Lean version 4.34.1)'\n`,
      { mode: 0o755 });
  }
  return { home, bin };
}

test('elan PATH proxies are never executed, on either entry point or runtime', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-elan-proxy-'));
  try {
    const log = join(dir, 'calls.log');
    const { home, bin } = await fakeElan(dir, { log });
    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True := by\n  trivial\n');
    await writeFile(join(dir, 'lean-toolchain'), 'leanprover/lean4:v4.34.1\n');
    const launcher = resolve(root, 'skills/statechart/scripts/statechart');
    const base = { ...process.env };
    for (const key of ['LEAN_SYSROOT', 'STATECHART_LEAN_REPLAY', 'STATECHART_LEAN_EXTRACT_CMD', 'ELAN_HOME']) delete base[key];
    const env = { ...base, ELAN_HOME: home, PATH: `${bin}${delimiter}${base.PATH ?? ''}` };

    const entries = [['entry', [process.execPath, entry]], ['launcher', [launcher]]];
    if (hasCommand('bun')) entries.push(['bun', ['bun', entry]]);
    for (const [label, command] of entries) {
      await writeFile(log, '');
      const r = spawnSync(command[0], [...command.slice(1), leanFile, 'demo', '--out', join(dir, `out-${label}`)], {
        cwd: dir, env, encoding: 'utf8', timeout: 120_000,
      });
      assert.equal(r.status, 2, `${label}: ${r.stdout}\n${r.stderr}`);
      assert.match(r.stderr, /Cannot find an installed Lean v4\.34\.1/, label);
      assert.match(r.stderr, /holds elan proxies that may download a toolchain/, label);
      assert.equal(await readFile(log, 'utf8'), '', `${label} must not invoke an elan proxy`);
      assert.equal(existsSync(join(dir, `out-${label}`)), false, `${label} must write nothing`);
    }

    // LEAN_SYSROOT=$HOME/.elan is a natural way to "point at your install", but
    // its bin directory holds the same proxies. Every route must refuse before
    // probing them.
    for (const [label, command] of entries) {
      await writeFile(log, '');
      const r = spawnSync(command[0], [...command.slice(1), leanFile, 'demo', '--out', join(dir, `sysroot-${label}`)], {
        cwd: dir, env: { ...env, LEAN_SYSROOT: home }, encoding: 'utf8', timeout: 120_000,
      });
      assert.equal(r.status, 2, `sysroot ${label}: ${r.stdout}\n${r.stderr}`);
      assert.match(r.stderr, /points at elan proxies that may download a toolchain/, `sysroot ${label}`);
      assert.equal(await readFile(log, 'utf8'), '', `sysroot ${label} must not invoke an elan proxy`);
      assert.equal(existsSync(join(dir, `sysroot-${label}`)), false, `sysroot ${label} must write nothing`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an elan-installed toolchain is used directly, without invoking the proxies', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-elan-installed-'));
  try {
    const log = join(dir, 'calls.log');
    const { home, bin } = await fakeElan(dir, { log, toolchain: true });
    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True := by\n  trivial\n');
    await writeFile(join(dir, 'lean-toolchain'), 'leanprover/lean4:v4.34.1\n');
    const env = { ...process.env, ELAN_HOME: home, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` };
    for (const key of ['LEAN_SYSROOT', 'STATECHART_LEAN_REPLAY', 'STATECHART_LEAN_EXTRACT_CMD']) delete env[key];

    const r = spawnSync(process.execPath, [entry, leanFile, 'demo', '--out', join(dir, 'out')], {
      cwd: dir, env, encoding: 'utf8', timeout: 120_000,
    });
    // The fake toolchain's lean exits 0 for --run but writes no facts, so the run
    // must fail after extraction; what matters is which binaries were called.
    const calls = await readFile(log, 'utf8');
    assert.match(calls, /^lean --version$/m, 'the toolchain lean must be probed');
    assert.match(calls, /^lake --version$/m, 'the toolchain lake must be probed');
    assert.doesNotMatch(calls, /^elan /m, 'the elan executable must not run');
    assert.notEqual(r.status, 0, 'a fake toolchain cannot produce a clean proof');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a matching Lean v4.34.1 and Lake reach extraction', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-lean-lake-ok-'));
  try {
    const sysroot = join(dir, 'sysroot');
    const log = join(dir, 'calls.log');
    await fakeLeanPair(sysroot, { leanVersion: '4.34.1', lakeVersion: '4.34.1', log });
    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True := by\n  trivial\n');
    const env = { ...process.env, LEAN_SYSROOT: sysroot };
    for (const key of ['STATECHART_LEAN_REPLAY', 'STATECHART_LEAN_EXTRACT_CMD']) delete env[key];
    const r = spawnSync(process.execPath, [entry, leanFile, 'demo', '--out', join(dir, 'out')], {
      cwd: dir, env, encoding: 'utf8', timeout: 60_000,
    });
    // The fake lean exits 47 for --run, so reaching extraction is the assertion.
    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /Extract\.lean failed with exit 47|exit 47/);
    assert.match(await readFile(log, 'utf8'), /--run/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Bun applies the same boundary: replay works and mise is never called', { skip: !hasCommand('bun') }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-bun-'));
  try {
    const bin = join(dir, 'bin');
    await mkdir(bin, { recursive: true });
    const bunPath = spawnSync('sh', ['-c', 'command -v bun'], { encoding: 'utf8' }).stdout.trim();
    await symlinkSync(bunPath, join(bin, 'bun'));
    const log = join(dir, 'mise.log');
    await writeFile(join(bin, 'mise'), '#!/bin/sh\nprintf "%s\\n" "$1" >> "$MISE_PROBE_LOG"\nexit 1\n', { mode: 0o755 });
    const corpus = resolve(defaultSourceRoot, 'scripts/test/lean-corpus/Clean');
    const launcher = resolve(root, 'skills/statechart/scripts/statechart');
    // Bun only: no node on PATH, so the launcher must take its Bun branch.
    const env = {
      ...process.env,
      PATH: `${bin}${delimiter}/usr/bin${delimiter}/bin`,
      MISE_PROBE_LOG: log,
    };
    for (const key of ['LEAN_SYSROOT', 'STATECHART_LEAN_REPLAY']) delete env[key];

    const replay = spawnSync(launcher, [resolve(corpus, 'Clean.lean'), 'main', '--tactics', '--out', join(dir, 'replay')], {
      cwd: dir, env: { ...env, STATECHART_LEAN_REPLAY: corpus }, encoding: 'utf8', timeout: 120_000,
    });
    assert.equal(replay.status, 0, `${replay.stdout}\n${replay.stderr}`);
    assert.match(await readFile(join(dir, 'replay', 'proof.mmd'), 'utf8'), /induction n with/);

    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True :=\n  trivial\n');
    const refused = spawnSync(launcher, [leanFile, 'demo', '--out', join(dir, 'refused')], {
      cwd: dir, env, encoding: 'utf8', timeout: 120_000,
    });
    assert.equal(refused.status, 2, `${refused.stdout}\n${refused.stderr}`);
    assert.match(refused.stderr, /Cannot find an installed Lean v4\.34\.1/);
    assert.match(refused.stderr, /Pi never installs Lean, mise, TLC, or Java automatically/);
    assert.equal(existsSync(log), false, 'Bun must not invoke mise');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Deno refuses a run it cannot patch instead of falling back to the upstream installer', { skip: !hasCommand('deno') }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'statechart-deno-'));
  try {
    const leanFile = join(dir, 'demo.lean');
    await writeFile(leanFile, 'theorem demo : True := by\n  trivial\n');
    const r = spawnSync('deno', ['run', '--quiet', '--no-prompt', '--allow-read', '--allow-write', '--allow-run', '--allow-env', entry, leanFile, 'demo', '--out', join(dir, 'out')], {
      cwd: dir, encoding: 'utf8', timeout: 120_000,
    });
    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /cannot patch the pinned scripts on Deno/);
    assert.equal(existsSync(join(dir, 'out')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CoverGap runs with real TLC 1.8.0 and generates report, tlc.out, and chart.mmd', async (t) => {
  const jar = process.env.TLA2TOOLS || process.env.TLA2TOOLS_JAR;

  if (!jar) {
    t.skip('No TLC 1.8.0 jar configured or found');
    return;
  }

  const dir = await mkdtemp(join(tmpdir(), 'statechart-covergap-'));
  try {
    const out = join(dir, 'out');
    const env = {
      ...process.env,
      TLA2TOOLS: jar,
      JAVA: process.env.JAVA,
      PSTACK_STATECHART_SOURCE_ROOT: defaultSourceRoot,
    };

    const r = spawnSync(process.execPath, [
      entry,
      resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.tla'),
      '--config', resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.cfg'),
      '--view', resolve(root, 'scripts/fixtures/statechart-sync/CoverGap.view.mjs'),
      '--out', out,
    ], { cwd: dir, env, encoding: 'utf8', timeout: 60_000 });

    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const report = await readFile(join(out, 'report.md'), 'utf8');
    assert.match(report, /# CoverGap/);
    assert.match(report, /TLC reached 4 states and 4 steps/);
    assert.match(report, /StatesKnown/);

    const chart = await readFile(join(out, 'chart.mmd'), 'utf8');
    assert.match(chart, /title: "Cover gap"/);
    assert.match(chart, /s0: queued/);
    assert.match(chart, /s1: review/);
    assert.match(chart, /s2: done/);
    assert.match(chart, /s3: waiting/);
    assert.match(chart, /s3 --> s2: Approve/);

    const tlcOut = await readFile(join(out, 'tlc.out'), 'utf8');
    assert.match(tlcOut, /No error has been found/);
    assert.match(tlcOut, /4 distinct states found/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Pele 1.9.0 renders chart.mmd to themeable SVG', async (t) => {
  const cacheDir = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'statechart/pele-1.9.0');
  const peleDist = join(cacheDir, 'node_modules/pele/dist/pele.js');
  if (!existsSync(peleDist)) {
    t.skip('Pele 1.9.0 not in cache');
    return;
  }

  const { render } = await import(pathToFileURL(peleDist).href);
  const sampleMmd = [
    '---',
    'title: "Cover gap"',
    '---',
    'stateDiagram-v2',
    '  s0: queued',
    '  s1: review',
    '  s2: done',
    '  s3: waiting',
    '  [*] --> s0',
    '  s0 --> s1: Start',
    '  s1 --> s2: Direct',
    '  s1 --> s3: Ask',
    '  s3 --> s2: Approve',
  ].join('\n');

  const { svg } = render(sampleMmd, { limit: 1_000_000, outputLimit: 8_000_000, maxEdges: 10_000 });
  assert.ok(svg.startsWith('<svg'), 'SVG must start with <svg');
  assert.ok(svg.includes('class="pele pele-state"'), 'SVG must include pele classes');
  assert.ok(svg.includes('s0') && svg.includes('s1') && svg.includes('s2') && svg.includes('s3'), 'SVG must include states');
});

test('adapter keeps the pinned upstream scripts and render reference matching the sha256 manifest', async () => {
  const [map, manifest] = await Promise.all([
    readFile(resolve(root, 'docs/port-map.json'), 'utf8').then(JSON.parse),
    readFile(resolve(root, 'docs/upstream-manifest.json'), 'utf8').then(JSON.parse),
  ]);
  assert.equal(manifest.upstreamSha, map.commit);
  assert.equal(Object.hasOwn(manifest.files, 'skills/statechart/SKILL.md'), false, 'Port-adapted SKILL.md must stay out of upstream-manifest.json');
  for (const resource of map.preparedResources.filter(entry => entry.adaptation.strategy === 'verbatim')) {
    for (const relPath of [resource.destination, `upstream/${resource.source}`]) {
      const expected = manifest.files[relPath];
      assert.ok(expected, `${relPath}: missing from docs/upstream-manifest.json`);
      const actual = sha256Lf(await readFile(resolve(root, relPath)));
      assert.equal(actual, expected, `${relPath}: sha256 mismatch (expected ${expected}, actual ${actual})`);
    }
  }
  await assertUpstreamManifest(root);
});
