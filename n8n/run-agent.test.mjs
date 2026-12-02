// node n8n/run-agent.test.mjs  — checks contract parsing, read-only detection and one dry run.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isReadOnly, parseContract } from './run-agent.mjs';

assert.deepEqual(parseContract('CONTRACT {"s":"APPROVE","b":false,"cr":0}\n## Review'), { status: 'APPROVE', blocking: false, criticalCount: 0, ok: true });
assert.equal(parseContract('CONTRACT {"s":"CHANGES_REQUESTED","b":true,"cr":2}').ok, false);
assert.equal(parseContract('CONTRACT {"s":"PASS","b":true,"cr":1}').ok, false, 'blocking overrides an ok status');
assert.equal(parseContract('blah\n```yaml\nSTATUS: CLEAN\n```').status, 'CLEAN', 'falls back to YAML STATUS');
assert.equal(parseContract('no contract here').ok, false, 'fail closed without a contract');
assert.equal(isReadOnly('---\ntools: Read, Bash, Grep\n---'), true);
assert.equal(isReadOnly('---\ntools: Read, Edit, Write, Bash\n---'), false);

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const ws = mkdtempSync(join(tmpdir(), 'cc10x-ws-'));
const arg = Buffer.from(JSON.stringify({ agent: 'code-reviewer', task: 'review "it" & <stuff>', workspace: ws, runId: 't1' })).toString('base64');
const out = JSON.parse(execFileSync(process.execPath, [here('run-agent.mjs'), arg], {
  env: { ...process.env, COPILOT_BIN: here('fake-copilot.mjs') }, encoding: 'utf8',
}));
assert.equal(out.status, 'APPROVE');
assert.equal(out.readOnly, true);
assert.match(out.outputFile, /01-code-reviewer\.md$/);
assert.match(out.output, /review "it" & <stuff>/);
assert.match(out.output, /plugins[\\/]cc10x[\\/]agents[\\/]code-reviewer\.md/, 'upstream agent resolved');

const router = JSON.parse(execFileSync(process.execPath, [here('run-agent.mjs'),
  Buffer.from(JSON.stringify({ agent: 'router', task: 'x', workspace: ws, runId: 't1' })).toString('base64')], {
  env: { ...process.env, COPILOT_BIN: here('fake-copilot.mjs'), FAKE_WORKFLOW: 'DEBUG' }, encoding: 'utf8',
}));
assert.equal(router.status, 'DEBUG', 'n8n/agents/ resolved');
console.log('run-agent: all checks passed');
