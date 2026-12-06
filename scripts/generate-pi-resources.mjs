#!/usr/bin/env node

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir, lstat, realpath, chmod } from 'node:fs/promises';
import { dirname, resolve, relative, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('..', import.meta.url)));
const isCheck = process.argv.includes('--check');
assert(process.argv.slice(2).every(arg => arg === '--check'), 'Usage: node scripts/generate-pi-resources.mjs [--check]');

// Reject links even within the package: generation must not follow a stale output
// symlink into another resource. Validate every input and output before any write.
async function pathInPackage(path, prefix = '') {
  assert(typeof path === 'string' && path && !path.includes('\\') && !path.includes('\0') && !posix.isAbsolute(path), 'Invalid resource path: ' + path);
  assert(path === posix.normalize(path) && !path.split('/').includes('..'), 'Non-canonical resource path: ' + path);
  assert(!prefix || path.startsWith(prefix), 'Path outside managed scope: ' + path);
  let current = root;
  for (const part of path.split('/')) {
    current = resolve(current, part);
    const info = await lstat(current).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    assert(!info?.isSymbolicLink(), 'Symlink resource path: ' + path);
  }
  return resolve(root, path);
}
const json = async path => JSON.parse(await readFile(await pathInPackage(path), 'utf8'));
// Body replacements rewrite Cursor host instructions in place. The list is a
// review gate: a new source needs its own replacements file reviewed, not a
// copy of another skill's.
const HOST_REPLACEMENT_SOURCES = ['pstack/skills/no-prose/SKILL.md', 'pstack/skills/statechart/SKILL.md'];
const map = await json('docs/port-map.json');
const sources = await json('docs/source-files.json');
const inventory = await json('docs/upstream-inventory.json');
assert.equal(map.commit, sources.commit, 'Source manifest revision mismatch');
assert.equal(map.commit, inventory.commit, 'Inventory revision mismatch');
assert.deepEqual(map.sourceOverrides, sources.sourceOverrides, 'Source override revision mismatch');
assert.deepEqual(map.sourceOverrides, inventory.sourceOverrides, 'Inventory override revision mismatch');
for (const pin of map.sourceOverrides ?? []) {
  assert(['pstack/skills/statechart/', 'pstack/skills/ketchup-video/'].includes(pin.path), 'Unknown partial upstream update');
  assert(/^[a-f0-9]{40}$/.test(pin.commit), 'Source override must pin a full Git SHA');
  assert(pin.reason, 'Source override needs a reason');
}
assert.equal(map.generator, 'scripts/generate-pi-resources.mjs');
assert.equal(map.harness, 'adapters/pi/harness.md');
assert.deepEqual(map.entries.map(e => e.source).sort(), [...inventory.skills, ...inventory.playbooks, ...inventory.agents].sort(), 'Inventory coverage differs');

const originals = new Map();
for (const source of sources.files) {
  assert(!originals.has(source.path), 'Duplicate source fingerprint: ' + source.path);
  const bytes = await readFile(await pathInPackage('upstream/' + source.path, 'upstream/'));
  const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.equal(hash, source.blob, 'Pinned source differs: ' + source.path);
  originals.set(source.path, bytes.toString('utf8'));
}

function frontmatter(text, allowed, label) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert(match, 'Missing frontmatter: ' + label);
  const fields = {};
  for (const line of match[1].split('\n')) {
    if (!line.trim()) continue;
    const field = line.match(/^([a-zA-Z][a-zA-Z0-9-]*): ?(.*)$/);
    assert(field && allowed.includes(field[1]), 'Unmapped frontmatter field or syntax in ' + label + ': ' + line);
    assert(!Object.hasOwn(fields, field[1]), 'Duplicate frontmatter field: ' + label + ': ' + field[1]);
    assert(!['|', '>'].includes(field[2]), 'Unsupported multiline frontmatter: ' + label);
    fields[field[1]] = field[2];
  }
  return { fields, body: match[2].trim() };
}

async function filesUnder(path) {
  const full = await pathInPackage(path);
  const entries = await readdir(full, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const files = [];
  for (const entry of entries) {
    const child = path + '/' + entry.name;
    assert(!entry.isSymbolicLink(), 'Symlink resource path: ' + child);
    // External clients own this local-only directory, not the generator.
    if (child === 'skills/system' && entry.isDirectory()) continue;
    if (entry.isDirectory()) files.push(...await filesUnder(child));
    else { assert(entry.isFile(), 'Unsupported resource type: ' + child); files.push(child); }
  }
  return files;
}

const rendered = new Map();
const executable = new Set();
const overrides = new Set();
const entries = new Map();
const prepared = map.preparedResources ?? [];
assert(Array.isArray(prepared), 'preparedResources must be an array');
const removed = map.removedResources ?? [];
assert(Array.isArray(removed), 'removedResources must be an array');
for (const entry of removed) {
  assert(entry.status === 'removed-upstream', 'Unknown removed resource status: ' + entry.source);
  assert(!originals.has(entry.source), 'Removed upstream resource still in source-files.json: ' + entry.source);
  if (entry.override && entry.destination?.startsWith('skills/')) {
    const templatePath = await pathInPackage(entry.override, 'adapters/pi/overrides/');
    const content = await readFile(templatePath, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (content !== null) {
      overrides.add(entry.override);
      rendered.set(entry.destination, content);
      if (((await lstat(templatePath)).mode & 0o100) !== 0) executable.add(entry.destination);
      entries.set(entry.destination, {
        ...entry,
        adaptation: { strategy: 'override', override: entry.override },
        dependencies: 'from-template',
      });
    }
  }
}
const native = map.nativeResources ?? [];
assert(Array.isArray(native), 'nativeResources must be an array');
const nativeSources = new Set();
for (const entry of native) {
  assert(['verifier', 'prose-writer', 'bug-fix-agent', 'perf-agent', 'hillclimb-agent', 'judgment-agent', 'strongest-agent'].some(name => entry.source === `pi/agents/${name}.md`), 'Unknown Pi-specific agent: ' + entry.source);
  assert(entry.origin === 'pi-specific-role', 'Native resource needs explicit provenance: ' + entry.source);
  assert(!nativeSources.has(entry.source), 'Duplicate native resource: ' + entry.source);
  nativeSources.add(entry.source);
}
const mainSources = new Set(map.entries.filter(entry => entry.disposition === 'ported').map(entry => entry.source));
for (const entry of prepared) {
  assert(!mainSources.has(entry.source), 'Prepared resource duplicates a ported source: ' + entry.source);
  assert(['pending-acceptance', 'accepted'].includes(entry.status), 'Unknown prepared resource status: ' + entry.source);
}
for (const entry of [...map.entries, ...prepared, ...native]) {
  const isPrepared = prepared.includes(entry);
  const isNative = native.includes(entry);
  assert(isPrepared || isNative || ['ported', 'substitute', 'deferred'].includes(entry.disposition), 'Unknown disposition: ' + entry.source);
  if (!isPrepared && !isNative && entry.disposition !== 'ported') {
    assert.equal(entry.destination, null, 'Unported entry has a destination: ' + entry.source);
    assert.equal(entry.dependencies, null, 'Unported dependencies must remain unaudited: ' + entry.source);
    continue;
  }
  if (!isNative) assert(originals.has(entry.source), 'Missing source fingerprint: ' + entry.source);
  const isSkill = entry.source.startsWith('pstack/skills/');
  const isAgent = isNative || entry.source.startsWith('pstack/agents/');
  assert(isSkill || isAgent, 'Unsupported generated source: ' + entry.source);
  assert.equal(entry.destination, entry.source.slice(isNative ? 'pi/'.length : 'pstack/'.length), 'Destination must match source within package: ' + entry.destination);
  await pathInPackage(entry.destination, isSkill ? 'skills/' : 'agents/');
  assert(!rendered.has(entry.destination), 'Duplicate destination: ' + entry.destination);
  assert(Array.isArray(entry.dependencies) || entry.dependencies === 'from-template', 'Missing dependency list: ' + entry.source);
  assert(entry.adaptation && ['override', 'inherit-body', 'verbatim'].includes(entry.adaptation.strategy), 'Unknown adaptation strategy: ' + entry.source);
  const adaptationKeys = ['override', 'strategy', ...(entry.adaptation.append === undefined ? [] : ['append']), ...(entry.adaptation.replacements === undefined ? [] : ['replacements'])].sort();
  assert.deepEqual(Object.keys(entry.adaptation).sort(), adaptationKeys, 'Unknown adaptation field: ' + entry.source);
  if (entry.adaptation.replacements !== undefined) {
    assert.equal(entry.adaptation.strategy, 'inherit-body', 'Only inherited bodies can replace host instructions: ' + entry.source);
  }
  if (entry.adaptation.append !== undefined) {
    assert.equal(entry.adaptation.strategy, 'inherit-body', 'Only inherited bodies can append Pi guidance: ' + entry.source);
    await pathInPackage(entry.adaptation.append, 'adapters/pi/');
  }
  if (isAgent) {
    assert(isNative || ['pstack/agents/comment-sicko.md', 'pstack/agents/poteto-agent.md'].includes(entry.source), 'Unknown pinned agent source: ' + entry.source);
    assert.equal(entry.adaptation.strategy, 'override', 'Agents must use an explicit override template: ' + entry.source);
  }

  let output;
  let sourcePath;
  if (entry.adaptation.strategy === 'verbatim') {
    assert(isSkill && (entry.source.startsWith('pstack/skills/statechart/scripts/') || entry.source === 'pstack/skills/statechart/references/render.md'), 'Verbatim resources are limited to upstream statechart scripts and render reference: ' + entry.source);
    assert.equal(entry.adaptation.override, null, 'Verbatim resources cannot have an override');
    sourcePath = await pathInPackage('upstream/' + entry.source, 'upstream/');
    output = originals.get(entry.source);
  } else if (entry.adaptation.strategy === 'override') {
    const template = entry.adaptation.override;
    assert.equal(template, 'adapters/pi/overrides/' + entry.destination + '.template', 'Override must match destination: ' + template);
    assert(!overrides.has(template), 'Duplicate override: ' + template);
    overrides.add(template);
    sourcePath = await pathInPackage(template, 'adapters/pi/overrides/');
    output = await readFile(sourcePath, 'utf8');
  } else {
    assert.equal(entry.adaptation.override, null, 'Inherited entry has an override: ' + entry.source);
    sourcePath = await pathInPackage('upstream/' + entry.source, 'upstream/');
    const { fields, body: originalBody } = frontmatter(originals.get(entry.source), ['name', 'description', 'disable-model-invocation'], entry.source);
    let body = originalBody;
    if (entry.adaptation.replacements !== undefined) {
      assert(HOST_REPLACEMENT_SOURCES.includes(entry.source), 'Body replacements are limited to reviewed host-instruction sources: ' + entry.source);
      await pathInPackage(entry.adaptation.replacements, 'adapters/pi/');
      const replacements = await json(entry.adaptation.replacements);
      for (const replacement of replacements) {
        assert(replacement.from && replacement.to && replacement.reason, 'Body replacement requires text and a reason');
        assert(body.includes(replacement.from), 'Stale host replacement: ' + replacement.from);
        body = body.replaceAll(replacement.from, replacement.to);
      }
    }
    assert(fields.name && fields.description, 'Missing skill metadata: ' + entry.source);
    // P2.5 supports explicit-only skills. A changed invocation policy needs an
    // explicit reviewed override, rather than silently forcing the old value.
    assert.equal(fields['disable-model-invocation'], 'true', 'Invocation policy needs an explicit override: ' + entry.source);
    const append = entry.adaptation.append ? '\n' + (await readFile(await pathInPackage(entry.adaptation.append, 'adapters/pi/'), 'utf8')).trim() + '\n' : '';
    output = `---\nname: ${fields.name}\ndescription: ${fields.description}\ndisable-model-invocation: ${fields['disable-model-invocation']}\nlicense: MIT\n---\n\n${body}\n${append}`;
  }
  if (entry.destination.endsWith('/SKILL.md')) {
    const { fields } = frontmatter(output, ['name', 'description', 'disable-model-invocation', 'license'], entry.destination);
    assert.equal(fields.name, posix.basename(posix.dirname(entry.destination)), 'Name must match directory: ' + entry.destination);
    assert(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.name) && fields.name.length <= 64, 'Invalid skill name: ' + fields.name);
    assert(fields.description, 'Missing description: ' + entry.destination);
    assert.equal(fields.license, 'MIT', 'Missing MIT license: ' + entry.destination);
    assert.equal(fields['disable-model-invocation'], 'true', 'Skill must be explicit-only: ' + entry.destination);
  } else if (isAgent) {
    const agentAllowed = ['name', 'package', 'description', 'tools', 'excludeTools', 'extensions', 'subagentOnlyExtensions', 'systemPromptMode', 'inheritProjectContext', 'inheritGlobalContext', 'inheritSkills', 'async', 'acceptanceRole', 'license'];
    const { fields } = frontmatter(output, agentAllowed, entry.destination);
    assert.equal(fields.name, posix.basename(entry.destination, '.md'), 'Agent name must match filename: ' + entry.destination);
    assert.equal(fields.package, 'pstack', 'Agent package must be declared as pstack: ' + entry.destination);
    assert(fields.description, 'Missing agent description: ' + entry.destination);
    assert.equal(fields.license, 'MIT', 'Missing MIT license: ' + entry.destination);
    assert.equal(fields.async, 'true', 'Agent must be async: ' + entry.destination);
    assert.equal(fields.systemPromptMode, 'append', 'Agent systemPromptMode must be append: ' + entry.destination);
    assert.equal(fields.inheritProjectContext, 'true', 'Agent must inherit project context: ' + entry.destination);
    assert.equal(fields.inheritGlobalContext, 'false', 'Agent must not implicitly inherit global context: ' + entry.destination);
    assert.equal(fields.inheritSkills, 'false', 'Agent must not implicitly inherit all skills: ' + entry.destination);
    assert(['read-only', 'writer'].includes(fields.acceptanceRole), 'Invalid acceptanceRole: ' + fields.acceptanceRole);

    const toolsList = (fields.tools || '').split(',').map(s => s.trim()).filter(Boolean);
    assert(fields.tools !== undefined && toolsList.length > 0, 'Agent must declare an explicit tool allowlist: ' + entry.destination);

    if (fields.acceptanceRole === 'read-only') {
      // Absence, not an empty list, is what keeps ambient extensions loading. An
      // `extensions:` key (even empty) makes pi-subagents disable every ambient
      // extension in the child, including a provider extension needed to resolve a
      // provider-qualified model. Read-only safety comes from the tool allowlist.
      assert(fields.extensions === undefined, 'Read-only agent must not declare extensions; an empty list also disables ambient provider extensions: ' + entry.destination);
      const allowedReadOnly = ['read', 'grep', 'find', 'ls', 'git_read', ...(entry.destination === 'agents/verifier.md' ? ['verification_exec'] : [])];
      for (const t of toolsList) {
        assert(allowedReadOnly.includes(t), 'Forbidden tool granted to read-only agent: ' + t + ' in ' + entry.destination);
      }
      const needsPstackExtension = toolsList.includes('git_read') || toolsList.includes('verification_exec');
      if (needsPstackExtension) {
        assert.equal(fields.subagentOnlyExtensions, '../extensions/pstack/index.ts', 'Agents requiring package extension tools must declare subagentOnlyExtensions: ' + entry.destination);
      } else {
        assert.equal(fields.subagentOnlyExtensions, undefined, 'Agents with only builtin tools must not declare subagentOnlyExtensions: ' + entry.destination);
      }
    } else if (fields.acceptanceRole === 'writer') {
      const allowedWriter = ['read', 'edit', 'write', 'grep', 'find', 'ls', 'bash'];
      for (const t of toolsList) {
        assert(allowedWriter.includes(t), 'Unrecognized writer tool: ' + t + ' in ' + entry.destination);
      }
    }

    if (entry.source === 'pstack/agents/poteto-agent.md') {
      assert.equal(fields.extensions, undefined, 'Writer must not declare extensions');
      assert.equal(fields.subagentOnlyExtensions, undefined, 'Writer must not declare subagentOnlyExtensions: ' + entry.destination);
    }
    if (entry.source === 'pstack/agents/comment-sicko.md') {
      assert.equal(fields.acceptanceRole, 'read-only', 'comment-sicko must be read-only: ' + entry.destination);
      assert.equal(fields.excludeTools, 'contact_supervisor', 'comment-sicko must exclude runtime supervisor tool');
      assert.deepEqual([...toolsList].sort(), ['find', 'git_read', 'grep', 'ls', 'read'], 'comment-sicko must strictly declare the read-only git allowlist: ' + entry.destination);
      assert.equal(fields.subagentOnlyExtensions, '../extensions/pstack/index.ts', 'comment-sicko must supply git_read provider through subagentOnlyExtensions: ' + entry.destination);
    }
    if (entry.destination === 'agents/verifier.md') {
      assert.equal(fields.acceptanceRole, 'read-only', 'verifier must be read-only: ' + entry.destination);
      assert.equal(fields.excludeTools, 'contact_supervisor', 'verifier must exclude runtime supervisor tool');
      assert.deepEqual([...toolsList].sort(), ['find', 'grep', 'ls', 'read', 'verification_exec'], 'verifier must declare verification allowlist: ' + entry.destination);
      assert.equal(fields.subagentOnlyExtensions, '../extensions/pstack/index.ts', 'verifier must supply verification_exec provider through subagentOnlyExtensions: ' + entry.destination);
    }
  }
  if (((await lstat(sourcePath)).mode & 0o100) !== 0) executable.add(entry.destination);
  rendered.set(entry.destination, output);
  entries.set(entry.destination, entry);
}

// Both modes reject unowned files outside skills/system, regardless of extension. Do not remove
// them automatically: the operator may have work here that must be preserved.
for (const file of await filesUnder('skills')) assert(rendered.has(file), 'Unmanaged generated file: ' + file);
for (const file of await filesUnder('agents')) assert(rendered.has(file), 'Unmanaged generated file: ' + file);
for (const file of await filesUnder('adapters/pi/overrides')) assert(overrides.has(file), 'Unmanaged override template: ' + file);

for (const [dest, content] of rendered) {
  const actual = new Set();
  for (const match of (entries.get(dest).adaptation.strategy === 'verbatim' ? [] : content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g))) {
    const href = match[1].split('#')[0];
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    const target = posix.normalize(posix.join(posix.dirname(dest), decodeURIComponent(href)));
    await pathInPackage(target);
    actual.add(target);
    if (target.startsWith('skills/') || target.startsWith('agents/')) assert(rendered.has(target), 'Dependency is not generated: ' + target + ' from ' + dest);
    else {
      assert(target.startsWith('docs/') || target === map.harness, 'Unmapped dependency: ' + target + ' from ' + dest);
      const info = await lstat(await pathInPackage(target)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      assert(info?.isFile(), 'Missing dependency: ' + target + ' from ' + dest);
    }
  }
  const declared = entries.get(dest).dependencies;
  if (declared !== 'from-template') {
    assert.deepEqual(declared, [...new Set(declared)].sort(), 'Dependencies must be unique and sorted: ' + dest);
    assert.deepEqual(declared, [...actual].sort(), 'Dependency declaration differs: ' + dest);
  }
}

if (isCheck) {
  for (const [dest, want] of rendered) {
    const destPath = await pathInPackage(dest);
    const have = await readFile(destPath, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    assert.equal(have, want, 'Resource drift: ' + dest + '; run npm run generate');
    if (process.platform !== 'win32') {
      const info = await lstat(destPath);
      assert.equal((info.mode & 0o100) !== 0, executable.has(dest), 'Resource mode drift: ' + dest + '; run npm run generate');
    }
  }
  console.log(JSON.stringify({ status: 'passed', checked: rendered.size, unmanaged: 0 }));
} else {
  let written = 0;
  for (const [dest, content] of rendered) {
    const scope = dest.startsWith('skills/') ? 'skills/' : 'agents/';
    const path = await pathInPackage(dest, scope);
    const wantExec = executable.has(dest);
    const existingInfo = await lstat(path).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    const existing = existingInfo ? await readFile(path, 'utf8') : null;
    const modeMatches = process.platform === 'win32' || (existingInfo !== null && ((existingInfo.mode & 0o100) !== 0) === wantExec);
    if (existing === content && modeMatches) continue;
    if (existing !== content) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf8');
    }
    if (process.platform !== 'win32' && !modeMatches) {
      if (wantExec) await chmod(path, 0o755);
      else if (existingInfo !== null && (existingInfo.mode & 0o100) !== 0) await chmod(path, existingInfo.mode & ~0o111);
    }
    written++;
  }
  console.log(JSON.stringify({ status: 'passed', generated: rendered.size, written }));
}
