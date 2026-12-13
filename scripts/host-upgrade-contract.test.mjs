import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = async path => JSON.parse(await readFile(resolve(root, path), 'utf8'));

function jobBlock(workflow, name) {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line === `  ${name}:`);
  assert.notEqual(start, -1, `workflow has no ${name} job`);
  const end = lines.findIndex((line, index) => index > start && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(line));
  return lines.slice(start, end === -1 ? lines.length : end).join('\n');
}

test('install contract declares Pi 1.10 hosts and pi-subagents 0.90', async () => {
  const manifest = await readJson('package.json');
  assert.equal(manifest.devDependencies['@earendil-works/pi-coding-agent'], '^1.10.0');
  assert.equal(manifest.devDependencies['@earendil-works/pi-ai'], '^1.10.0');
  assert.equal(manifest.devDependencies['pi-subagents'], '0.90.0');
  assert.equal(manifest.peerDependencies['pi-subagents'], '>=0.90.0 <0.91.0');
  assert.equal(manifest.engines.node, '>=22.19.0');
  const lock = await readJson('package-lock.json');
  const locked = key => lock.packages?.[key]?.version;
  assert.equal(locked('node_modules/@earendil-works/pi-coding-agent'), '1.10.0');
  assert.equal(locked('node_modules/@earendil-works/pi-ai'), '1.10.0');
  assert.equal(locked('node_modules/pi-subagents'), '0.90.0');
});

test('CI latest gate installs all three latest packages and runs the role probes', async () => {
  const workflow = await readFile(resolve(root, '.github/workflows/check.yml'), 'utf8');
  const job = jobBlock(workflow, 'pi-smoke');
  assert.doesNotMatch(job, /^\s+continue-on-error:/m, 'pi-smoke must fail when any matrix leg fails');

  const steps = job.split(/\n(?= {6}- )/).slice(1);
  const stepFor = pattern => steps.filter(step => pattern.test(step));
  const writeSteps = steps.filter(step => /run: npm ci --include=dev/.test(step));
  assert.equal(writeSteps.length, 1, 'pi-smoke installs the pinned lockfile with npm ci');
  assert.doesNotMatch(writeSteps[0], /^\s+if:/m, 'the pinned install must run on both matrix legs');

  const install = stepFor(/npm install/);
  assert.equal(install.length, 1, 'pi-smoke has exactly one latest install step');
  assert.match(install[0], /^\s+if: matrix\.pi == 'latest'$/m, 'the latest install is guarded to the latest leg');
  for (const spec of ['@earendil-works/pi-coding-agent@latest', '@earendil-works/pi-ai@latest', 'pi-subagents@latest']) {
    assert(install[0].includes(spec), `latest install misses ${spec}`);
  }

  for (const probe of ['check-pi-discovery.mjs', 'check-pi-commands.mjs', 'check-p3-agents.mjs', 'check-parallel-roles.mjs']) {
    const probeSteps = stepFor(new RegExp(`node scripts/${probe.replaceAll('.', '\\.')}\\b`));
    assert.equal(probeSteps.length, 1, `pi-smoke must run ${probe} once`);
    assert.doesNotMatch(probeSteps[0], /^\s+if:/m, `${probe} must run on both matrix legs`);
  }
});
