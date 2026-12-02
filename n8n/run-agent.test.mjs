// node n8n/run-agent.test.mjs  — checks the Run Agent pieces: prepare, call (with fake Copilot) and the
// "Check Verdict" Code node exactly as it is stored in workflows/runagent.json.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isReadOnly } from './run-agent.mjs';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64');
const script = (cmd, arg, env = {}) => execFileSync(process.execPath, [here('run-agent.mjs'), cmd, b64(arg)],
  { env: { ...process.env, COPILOT_BIN: here('fake-copilot.mjs'), ...env }, encoding: 'utf8' });

const verdictCode = JSON.parse(readFileSync(here('workflows/runagent.json'), 'utf8'))
  .nodes.find((n) => n.name === 'Check Verdict').parameters.jsCode;
const checkVerdict = (prepStdout, callStdout) => new Function('$', '$input', verdictCode)(
  () => ({ first: () => ({ json: { stdout: prepStdout } }) }),
  { first: () => ({ json: { stdout: callStdout } }) },
)[0].json;
const verdictOf = (output, exitCode = 0) => checkVerdict('{"agent":"a"}', JSON.stringify({ exitCode, output }));

// Check Verdict
assert.equal(verdictOf('CONTRACT {"s":"APPROVE","b":false,"cr":0}\n## Review').ok, true);
assert.equal(verdictOf('CONTRACT {"s":"CHANGES_REQUESTED","b":true,"cr":2}').ok, false);
assert.equal(verdictOf('CONTRACT {"s":"PASS","b":true,"cr":1}').ok, false, 'blocking overrides a pass status');
assert.equal(verdictOf('blah\n```yaml\nSTATUS: CLEAN\n```').status, 'CLEAN', 'falls back to the YAML STATUS line');
assert.equal(verdictOf('no contract here').ok, false, 'fails closed without a contract');
assert.equal(verdictOf('CONTRACT {"s":"PASS","b":false,"cr":0}', 1).status, 'ERROR', 'a crashed CLI is an ERROR');
assert.equal(checkVerdict('{"agent":"x","error":"Unknown agent: x"}', '{"agent":"x","error":"Unknown agent: x"}').ok, false);

// read-only detection
assert.equal(isReadOnly('---\ntools: Read, Bash, Grep\n---'), true);
assert.equal(isReadOnly('---\ntools: Read, Edit, Write, Bash\n---'), false);

// prepare -> call -> Check Verdict, end to end with the fake Copilot
const ws = mkdtempSync(join(tmpdir(), 'cc10x-ws-'));
const prep = script('prepare', { agent: 'code-reviewer', task: 'review "it" & <stuff>', workspace: ws, runId: 't1' });
const p = JSON.parse(prep);
assert.equal(p.readOnly, true);
assert.match(p.promptFile, /01-code-reviewer\.prompt\.md$/);
assert.match(readFileSync(p.promptFile, 'utf8'), /plugins[\\/]cc10x[\\/]agents[\\/]code-reviewer\.md/, 'upstream agent resolved');
const v = checkVerdict(prep, script('call', prep));
assert.equal(v.status, 'APPROVE');
assert.equal(v.ok, true);
assert.match(v.output, /review "it" & <stuff>/);
assert.ok(existsSync(p.outputFile), 'report saved');

const prep2 = script('prepare', { agent: 'router', task: 'x', workspace: ws, runId: 't1' });
assert.match(JSON.parse(prep2).promptFile, /02-router\.prompt\.md$/, 'numbering ignores .prompt.md files');
assert.equal(checkVerdict(prep2, script('call', prep2, { FAKE_WORKFLOW: 'DEBUG' })).status, 'DEBUG', 'n8n/agents/ resolved');
assert.match(JSON.parse(script('prepare', { agent: 'nope', workspace: ws })).error, /Unknown agent/);

console.log('run-agent: all checks passed');
