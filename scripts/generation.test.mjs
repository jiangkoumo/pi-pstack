import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, writeFile, rm, symlink, stat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { assertUpstreamManifest, sha256Lf } from './upstream-manifest.mjs';
import { checkSkillReferences } from './check-skill-references.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const blob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
async function fixture(run) {
  const dir = await mkdtemp(resolve(tmpdir(), 'pstack-generation-'));
  try {
    for (const path of ['scripts', 'docs', 'upstream', 'adapters', 'skills', 'agents']) await cp(resolve(root, path), resolve(dir, path), { recursive: true, filter: source => source !== resolve(root, 'skills/system') });
    await run(dir);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
function execute(dir, check = true) {
  const r = spawnSync(process.execPath, [resolve(dir, 'scripts/generate-pi-resources.mjs'), ...(check ? ['--check'] : [])], { cwd: dir, encoding: 'utf8' });
  assert.ifError(r.error);
  return { code: r.status, output: r.stdout + r.stderr };
}
async function mutateJSON(dir, path, change) {
  const value = JSON.parse(await readFile(resolve(dir, path), 'utf8'));
  change(value);
  await writeFile(resolve(dir, path), JSON.stringify(value, null, 2) + '\n');
}
async function rejectInBothModes(dir, pattern) {
  const sentinels = ['skills/correct/SKILL.md', 'agents/comment-sicko.md', 'agents/poteto-agent.md'].map(path => resolve(dir, path));
  const before = await Promise.all(sentinels.map(path => readFile(path)));
  for (const check of [true, false]) {
    const r = execute(dir, check);
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, pattern);
    assert.deepEqual(await Promise.all(sentinels.map(path => readFile(path))), before, 'Validation failure must precede writes');
  }
}

test('B2 generated artifact instructions use the injected run directory instead of the real home', async () => {
  for (const destination of ['skills/architect/SKILL.md', ...['autonomous-run', 'hillclimb', 'multi-phase-plan', 'pause-safely', 'prototype'].map(name => `skills/poteto-mode/playbooks/${name}.md`)]) {
    const content = await readFile(resolve(root, destination), 'utf8');
    assert.doesNotMatch(content, /~\/\.pi\/agent\/pstack-runs/, destination);
    assert.match(content, /pstack run directory (?:given|provided) in the system prompt/i, destination);
    assert.match(content, /<run-id>/, destination);
  }
});

test('autonomous-run template and output document stop as a complete command', async () => {
  for (const path of ['adapters/pi/overrides/skills/poteto-mode/playbooks/autonomous-run.md.template', 'skills/poteto-mode/playbooks/autonomous-run.md']) {
    const content = await readFile(resolve(root, path), 'utf8');
    assert.deepEqual([...content.matchAll(/`(\/loop stop[^`]*)`/g)].map(match => match[1]), ['/loop stop'], path);
  }
});

test('B12 generated writer guidance points to the current skill and principle leaves', async () => {
  const content = await readFile(resolve(root, 'agents/poteto-agent.md'), 'utf8');
  assert.doesNotMatch(content, /generalPurpose|Subagents section|inline Principles index/);
  assert.match(content, /^description: .*code-writing.*handoff/m);
  const link = content.match(/\[poteto-mode skill\]\(([^)]+)\)/);
  assert(link, 'The writer must be told to read the current poteto-mode skill');
  const skill = await readFile(resolve(root, 'agents', link[1]), 'utf8');
  assert.match(skill, /^name: poteto-mode$/m);
  assert.match(content, /principle-\*/);
  assert.match(content, /Read the \[poteto-mode skill\].*in full before doing any work/);
});

test('Pi-specific role agents preserve tool boundaries and are not attributed to upstream', () => fixture(async dir => {
  const map = JSON.parse(await readFile(resolve(dir, 'docs/port-map.json'), 'utf8'));
  assert.deepEqual(map.nativeResources.map(entry => entry.destination).sort(), ['bug-fix-agent', 'hillclimb-agent', 'judgment-agent', 'perf-agent', 'prose-writer', 'strongest-agent', 'verifier'].map(name => `agents/${name}.md`));
  for (const entry of map.nativeResources) {
    assert.equal(entry.origin, 'pi-specific-role');
    assert(!map.entries.some(original => original.source === entry.source));
    assert.equal(await readFile(resolve(dir, entry.destination), 'utf8'), await readFile(resolve(dir, entry.adaptation.override), 'utf8'));
  }
  const verifier = await readFile(resolve(dir, 'agents/verifier.md'), 'utf8');
  assert.match(verifier, /^tools: read, grep, find, ls, verification_exec$/m);
  assert.match(verifier, /^subagentOnlyExtensions: \.\.\/extensions\/pstack\/index\.ts$/m);
  assert.doesNotMatch(verifier, /^extensions:/m, 'Read-only agents must leave extensions unset so ambient provider extensions load');
  assert.match(verifier, /^excludeTools: contact_supervisor$/m);
  const sicko = await readFile(resolve(dir, 'agents/comment-sicko.md'), 'utf8');
  assert.match(sicko, /^tools: read, grep, find, ls, git_read$/m);
  assert.match(sicko, /^subagentOnlyExtensions: \.\.\/extensions\/pstack\/index\.ts$/m);
  assert.doesNotMatch(sicko, /^extensions:/m);
  const writer = await readFile(resolve(dir, 'agents/prose-writer.md'), 'utf8');
  assert.match(writer, /^tools: read, edit, write, grep, find, ls$/m);
  assert.doesNotMatch(writer, /^subagentOnlyExtensions:/m);
  await mutateJSON(dir, 'docs/port-map.json', map => { map.nativeResources[0].destination = 'agents/poteto-agent.md'; });
  await rejectInBothModes(dir, /Destination must match source/);
}));

test('prepared references are generated, checked for drift, and have accepted status', () => fixture(async dir => {
  const map = JSON.parse(await readFile(resolve(dir, 'docs/port-map.json'), 'utf8'));
  const entry = map.preparedResources.find(entry => entry.destination === 'skills/poteto-help/references/prompting.md');
  assert.equal(entry.status, 'accepted');
  assert.equal(map.entries.find(entry => entry.source === 'pstack/skills/poteto-help/SKILL.md').disposition, 'ported');
  const target = resolve(dir, entry.destination);
  const expected = await readFile(resolve(dir, entry.adaptation.override), 'utf8');
  await writeFile(target, expected + '\nmanual drift\n');
  assert.equal(execute(dir).code, 1);
  assert.equal(execute(dir, false).code, 0);
  assert.equal(await readFile(target, 'utf8'), expected);
}));

test('statechart snapshot includes its compiler, test corpus, and rendering guide verified against upstream-manifest.json', async () => {
  const [map, manifest] = await Promise.all([
    readFile(resolve(root, 'docs/port-map.json'), 'utf8').then(JSON.parse),
    readFile(resolve(root, 'docs/upstream-manifest.json'), 'utf8').then(JSON.parse),
  ]);
  const sources = new Set(map.preparedResources.map(resource => resource.destination));
  for (const destination of ["skills/statechart/scripts/statechart.ts","skills/statechart/scripts/run.ts","skills/statechart/scripts/test/corpus/CounterInstance/CounterInstance.tla","skills/statechart/scripts/test/corpus/DieHard/graph.dot","skills/statechart/references/render.md"]) {
    assert(sources.has(destination), 'Missing packaged compiler dependency: ' + destination);
    for (const relPath of [destination, `upstream/pstack/${destination}`]) {
      const expected = manifest.files[relPath];
      assert.ok(expected, `${relPath}: missing from docs/upstream-manifest.json`);
      const actual = sha256Lf(await readFile(resolve(root, relPath)));
      assert.equal(actual, expected, `${relPath}: sha256 mismatch (expected ${expected}, actual ${actual})`);
    }
  }
  await assertUpstreamManifest(root);
});

test('upstream-manifest --check normalizes CRLF, excludes adapted files, and prints file and expected/actual hashes on mismatch', () => fixture(async dir => {
  const manifest = JSON.parse(await readFile(resolve(dir, 'docs/upstream-manifest.json'), 'utf8'));
  for (const adapted of ['skills/tdd/SKILL.md', 'skills/statechart/SKILL.md', 'agents/poteto-agent.md']) {
    assert.equal(Object.hasOwn(manifest.files, adapted), false, `Port-adapted file must not be in manifest: ${adapted}`);
  }
  const runManifestCheck = () => {
    const r = spawnSync(process.execPath, [resolve(dir, 'scripts/upstream-manifest.mjs'), '--check', '--root', dir], { cwd: dir, encoding: 'utf8' });
    assert.ifError(r.error);
    return { code: r.status, output: r.stdout + r.stderr };
  };

  // CRLF line endings normalize to LF before hashing.
  const targetRel = 'skills/statechart/references/render.md';
  const targetAbs = resolve(dir, targetRel);
  const original = await readFile(targetAbs, 'utf8');
  await writeFile(targetAbs, original.replace(/\r?\n/g, '\r\n'), 'utf8');
  assert.equal(runManifestCheck().code, 0, 'CRLF must normalize to LF before hashing');

  // Byte modification fails and reports path, expected sha256, and actual sha256.
  const mutated = original + '\n';
  await writeFile(targetAbs, mutated, 'utf8');
  const expectedHash = manifest.files[targetRel];
  const actualHash = sha256Lf(mutated);
  const failed = runManifestCheck();
  assert.equal(failed.code, 1);
  assert.match(failed.output, new RegExp(`${targetRel.replace(/\//g, '\\/')}.*expected ${expectedHash}.*actual ${actualHash}`));

  // Restoring passes again.
  await writeFile(targetAbs, original, 'utf8');
  assert.equal(runManifestCheck().code, 0);
}));

test('prepared resources cannot escape their source-owned destination', () => fixture(async dir => {
  await mutateJSON(dir, 'docs/port-map.json', map => { map.preparedResources[0].destination = 'docs/escape.md'; });
  await rejectInBothModes(dir, /Destination must match source/);
}));

test('prepared resources must have valid status and cannot duplicate a ported source', () => fixture(async dir => {
  await mutateJSON(dir, 'docs/port-map.json', map => { map.preparedResources[0].status = 'invalid-status'; });
  await rejectInBothModes(dir, /Unknown prepared resource status/);
}));

test('generation is repeatable, no-op generation preserves mtime, preserves source executable bit, and check is read-only', () => fixture(async dir => {
  const path = resolve(dir, 'skills/tdd/SKILL.md');
  const before = await stat(path);
  // Normalize fixture modes first (matching a freshly generated tree) so repeatability check isolates drift.
  assert.equal(execute(dir, false).code, 0);
  for (const check of [true, false, false, true]) assert.equal(execute(dir, check).code, 0);
  assert.equal((await stat(path)).mtimeMs, before.mtimeMs);

  if (process.platform !== 'win32') {
    const execTargets = ['skills/statechart/scripts/statechart', 'skills/statechart/scripts/test/java.ts'].map(rel => resolve(dir, rel));
    const plainTargets = ['skills/statechart/SKILL.md', 'skills/tdd/SKILL.md'].map(rel => resolve(dir, rel));
    for (const target of execTargets) assert.notEqual((await stat(target)).mode & 0o100, 0, target);
    for (const target of plainTargets) assert.equal((await stat(target)).mode & 0o100, 0, target);

    await chmod(execTargets[0], 0o644);
    await chmod(plainTargets[0], 0o755);
    const modeDrift = execute(dir, true);
    assert.equal(modeDrift.code, 1);
    assert.match(modeDrift.output, /Resource mode drift/);
    assert.equal((await stat(execTargets[0])).mode & 0o100, 0);
    assert.notEqual((await stat(plainTargets[0])).mode & 0o100, 0);

    assert.equal(execute(dir, false).code, 0);
    assert.notEqual((await stat(execTargets[0])).mode & 0o100, 0);
    assert.equal((await stat(plainTargets[0])).mode & 0o100, 0);
    assert.equal(execute(dir, true).code, 0);
  }

  const content = await readFile(path, 'utf8');
  await writeFile(path, content + '\nmanual drift\n');
  const r = execute(dir);
  assert.equal(r.code, 1);
  assert.match(r.output, /Resource drift/);
  assert.equal(await readFile(path, 'utf8'), content + '\nmanual drift\n');
  assert.equal(execute(dir, false).code, 0);
  assert.equal(await readFile(path, 'utf8'), content);
}));

for (const destination of ['docs/review-generated-target.md', '../escape.md', '/tmp/escape.md', 'skills/../docs/target.md']) {
  test('reject destination outside source-owned path: ' + destination, () => fixture(async dir => {
    await mutateJSON(dir, 'docs/port-map.json', map => { map.entries.find(e => e.source === 'pstack/skills/tdd/SKILL.md').destination = destination; });
    await rejectInBothModes(dir, /Destination must match source/);
  }));
}

test('reject changed pinned source before generation', () => fixture(async dir => {
  const path = resolve(dir, 'upstream/pstack/skills/tdd/SKILL.md');
  await writeFile(path, await readFile(path, 'utf8') + '\nchanged baseline\n');
  await rejectInBothModes(dir, /Pinned source differs/);
}));

for (const [name, mutation, pattern] of [
  ['unknown field', text => text.replace('disable-model-invocation: true', 'disable-model-invocation: true\nunknown-host-field: false'), /Unmapped frontmatter/],
  ['invocation policy change', text => text.replace('disable-model-invocation: true', 'disable-model-invocation: false'), /Invocation policy needs an explicit override/],
  ['multiline description', text => text.replace(/^description:.*$/m, 'description: >\n  multiline text'), /Unmapped frontmatter|Unsupported multiline/],
]) {
  test('reject reviewed-baseline metadata needing adaptation: ' + name, () => fixture(async dir => {
    const source = 'pstack/skills/tdd/SKILL.md';
    const path = resolve(dir, 'upstream', source);
    const text = mutation(await readFile(path, 'utf8'));
    await writeFile(path, text);
    // Update only the fixture fingerprint to reach field validation independently.
    await mutateJSON(dir, 'docs/source-files.json', manifest => { manifest.files.find(e => e.path === source).blob = blob(Buffer.from(text)); });
    await rejectInBothModes(dir, pattern);
  }));
}

test('external skills/system survives both generation modes while other unowned files are rejected', () => fixture(async dir => {
  const systemSkill = resolve(dir, 'skills/system/run-workflow/SKILL.md');
  const content = '---\nname: run-workflow\ndescription: External client workflow\n---\n\nLocal-only content.\n';
  await mkdir(resolve(dir, 'skills/system/run-workflow'), { recursive: true });
  await writeFile(systemSkill, content);
  for (const check of [true, false]) {
    const result = execute(dir, check);
    assert.equal(result.code, 0, result.output);
    assert.equal(await readFile(systemSkill, 'utf8'), content, 'External skill must remain unchanged');
  }

  const unowned = resolve(dir, 'skills/poteto-mode/unowned.txt');
  await writeFile(unowned, 'must be preserved');
  await rejectInBothModes(dir, /Unmanaged generated file: skills\/poteto-mode\/unowned\.txt/);
  assert.equal(await readFile(unowned, 'utf8'), 'must be preserved');
  assert.equal(await readFile(systemSkill, 'utf8'), content);
}));

test('templates cannot reference external skills/system even when local targets exist', () => fixture(async dir => {
  const systemRoot = resolve(dir, 'skills/system');
  await mkdir(resolve(systemRoot, 'run-workflow'), { recursive: true });
  await writeFile(resolve(systemRoot, 'run-workflow/SKILL.md'), 'External workflow');
  await writeFile(resolve(systemRoot, 'SKILL.md'), 'External skill root');
  const template = resolve(dir, 'adapters/pi/overrides/skills/correct/SKILL.md.template');
  const before = await readFile(template, 'utf8');
  for (const [reference, reason] of [
    ['[workflow](../system/run-workflow/SKILL.md)', 'Excluded local link target'],
    ['[external root](../system)', 'Excluded local link target'],
    ['/skill:system', 'Unknown skill reference'],
  ]) {
    await writeFile(template, before + '\n' + reference + '\n');
    const result = await checkSkillReferences(dir, { includeGenerated: true });
    assert.equal(result.ok, false, reference);
    assert(result.errors.some(error => error.file === 'adapters/pi/overrides/skills/correct/SKILL.md.template' && error.reason === reason), JSON.stringify(result.errors));
  }

  // A similarly named sibling is outside the excluded subtree.
  await mkdir(resolve(dir, 'skills/system-other'));
  await writeFile(resolve(dir, 'skills/system-other/SKILL.md'), 'Package-owned sibling');
  await writeFile(template, before + '\n[sibling](../system-other/SKILL.md)\n');
  const allowed = await checkSkillReferences(dir, { includeGenerated: true });
  assert.equal(allowed.ok, true, JSON.stringify(allowed.errors));
}));

for (const type of ['file', 'symlink']) {
  test('reject skills/system as a ' + type, () => fixture(async dir => {
    const path = resolve(dir, 'skills/system');
    const content = 'must be preserved';
    if (type === 'symlink') {
      const target = resolve(dir, 'external-system-sentinel.txt');
      await writeFile(target, content);
      await symlink(target, path);
    } else {
      await writeFile(path, content);
    }
    await rejectInBothModes(dir, type === 'symlink' ? /Symlink resource path: skills\/system/ : /Unmanaged generated file: skills\/system/);
    assert.equal(await readFile(path, 'utf8'), content);
  }));
}

for (const path of ['skills/poteto-mode/unowned.txt', 'agents/unmanaged.txt', 'adapters/pi/overrides/orphan.template']) {
  test('reject unmanaged file: ' + path, () => fixture(async dir => {
    await writeFile(resolve(dir, path), 'must be preserved');
    await rejectInBothModes(dir, /Unmanaged/);
    assert.equal(await readFile(resolve(dir, path), 'utf8'), 'must be preserved');
  }));
}

test('reject a symlink output without changing its target', () => fixture(async dir => {
  const path = resolve(dir, 'skills/tdd/SKILL.md');
  const target = resolve(dir, 'sentinel.txt');
  await writeFile(target, 'must be preserved');
  await rm(path);
  await symlink(target, path);
  await rejectInBothModes(dir, /Symlink resource/);
  assert.equal(await readFile(target, 'utf8'), 'must be preserved');
}));

test('reject missing declared dependency', () => fixture(async dir => {
  await mutateJSON(dir, 'docs/port-map.json', map => { map.entries.find(e => e.destination === 'skills/correct/SKILL.md').dependencies = []; });
  await rejectInBothModes(dir, /Dependency declaration differs/);
}));

test('reject a skill dependency outside the generated set', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/skills/no-comments/SKILL.md.template');
  await writeFile(path, (await readFile(path, 'utf8')) + '\nSee [missing](../not-generated/SKILL.md).\n');
  await rejectInBothModes(dir, /Dependency is not generated/);
}));

test('report a missing document dependency before writes', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/skills/poteto-mode/SKILL.md.template');
  await writeFile(path, (await readFile(path, 'utf8')).replace('../../docs/port-status.md', '../../docs/missing-dependency.md'));
  await rejectInBothModes(dir, /Missing dependency: docs\/missing-dependency\.md from skills\/poteto-mode\/SKILL\.md/);
}));

test('reject override inputs outside their owned template', () => fixture(async dir => {
  await mutateJSON(dir, 'docs/port-map.json', map => { map.entries.find(e => e.destination === 'skills/correct/SKILL.md').adaptation.override = 'docs/validation-p1.md'; });
  await rejectInBothModes(dir, /Override must match destination/);
}));

test('reject forbidden write tool in read-only agent comment-sicko', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  const text = (await readFile(path, 'utf8')).replace('tools: read, grep, find, ls', 'tools: read, grep, find, ls, edit');
  await writeFile(path, text);
  await rejectInBothModes(dir, /Forbidden tool/);
}));

test('reject missing explicit tool allowlist in agent', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  const text = (await readFile(path, 'utf8')).replace(/^tools:.*$/m, '');
  await writeFile(path, text);
  await rejectInBothModes(dir, /Agent must declare an explicit tool allowlist/);
}));

test('reject invalid package namespace in agent definition', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/poteto-agent.md.template');
  const text = (await readFile(path, 'utf8')).replace('package: pstack', 'package: wrong');
  await writeFile(path, text);
  await rejectInBothModes(dir, /Agent package must be declared as pstack/);
}));

test('reject non-empty extensions in read-only agent', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  const text = (await readFile(path, 'utf8')).replace('systemPromptMode:', 'extensions: ./ext.ts\nsystemPromptMode:');
  await writeFile(path, text);
  await rejectInBothModes(dir, /Read-only agent must not declare extensions/);
}));

test('reject an explicitly empty extensions declaration in read-only agent', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  // An empty list is not neutral: pi-subagents treats the key as "disable ALL
  // ambient extensions", including the provider extension a model may need.
  const text = (await readFile(path, 'utf8')).replace('systemPromptMode:', 'extensions:\nsystemPromptMode:');
  await writeFile(path, text);
  await rejectInBothModes(dir, /Read-only agent must not declare extensions/);
}));

test('reject unauthorized tool in writer agent', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/poteto-agent.md.template');
  const text = (await readFile(path, 'utf8')).replace('tools: read, edit, write, grep, find, ls, bash', 'tools: read, edit, write, grep, find, ls, bash, dangerous_tool');
  await writeFile(path, text);
  await rejectInBothModes(dir, /Unrecognized writer tool/);
}));

test('reject writer empty extensions', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/poteto-agent.md.template');
  await writeFile(path, (await readFile(path, 'utf8')).replace('systemPromptMode:', 'extensions:\nsystemPromptMode:'));
  await rejectInBothModes(dir, /Writer must not declare extensions/);
}));

test('reject missing runtime supervisor exclusion', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  await writeFile(path, (await readFile(path, 'utf8')).replace('excludeTools: contact_supervisor\n', ''));
  await rejectInBothModes(dir, /must exclude runtime supervisor tool/);
}));

test('reject identity role tampering for comment-sicko', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  // Declare a valid writer allowlist so the identity assertion, not the tool
  // whitelist, rejects the tampered acceptance role.
  const text = (await readFile(path, 'utf8'))
    .replace('tools: read, grep, find, ls, git_read', 'tools: read, edit, write, grep, find, ls, bash')
    .replace('acceptanceRole: read-only', 'acceptanceRole: writer');
  await writeFile(path, text);
  await rejectInBothModes(dir, /comment-sicko must be read-only/);
}));

test('reject missing subagentOnlyExtensions in verifier', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/verifier.md.template');
  await writeFile(path, (await readFile(path, 'utf8')).replace('subagentOnlyExtensions: ../extensions/pstack/index.ts\n', ''));
  await rejectInBothModes(dir, /Agents requiring package extension tools must declare subagentOnlyExtensions/);
}));

test('reject missing subagentOnlyExtensions in comment-sicko', () => fixture(async dir => {
  const path = resolve(dir, 'adapters/pi/overrides/agents/comment-sicko.md.template');
  await writeFile(path, (await readFile(path, 'utf8')).replace('subagentOnlyExtensions: ../extensions/pstack/index.ts\n', ''));
  await rejectInBothModes(dir, /Agents requiring package extension tools must declare subagentOnlyExtensions/);
}));

test('reject stale host-instruction replacement and unreviewed replacement source', () => fixture(async dir => {
  const replacements = resolve(dir, 'adapters/pi/no-prose/skill-replacements.json');
  const original = JSON.parse(await readFile(replacements, 'utf8'));
  const stale = original.map((item, index) => index === 0 ? { ...item, from: 'Text that no longer appears in the pinned body.' } : item);
  await writeFile(replacements, JSON.stringify(stale, null, 2) + '\n');
  await rejectInBothModes(dir, /Stale host replacement/);
  await writeFile(replacements, JSON.stringify(original, null, 2) + '\n');

  // A replacement file is a review decision per source: pointing another
  // skill's entry at no-prose's file must fail rather than silently rewriting
  // text that was never reviewed.
  await mutateJSON(dir, 'docs/port-map.json', map => {
    map.entries.find(e => e.destination === 'skills/tdd/SKILL.md').adaptation = {
      strategy: 'inherit-body',
      override: null,
      replacements: 'adapters/pi/no-prose/skill-replacements.json',
    };
  });
  await rejectInBothModes(dir, /Body replacements are limited to reviewed host-instruction sources/);
}));
