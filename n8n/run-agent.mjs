// Runs one cc10x agent through GitHub Copilot CLI and prints a JSON result for n8n.
// Usage: node run-agent.mjs <base64 JSON {agent, task, workspace, runId, contextFiles?, extra?}>
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..', 'plugins', 'cc10x');
const OK_STATUSES = new Set([
  'PASS', 'APPROVE', 'CLEAN', 'FIXED', 'COMPLETE', 'PLAN_CREATED', 'DECISION_RFC_CREATED',
  'TRIAGED', 'CANDIDATES_FOUND', 'NO_CANDIDATES', 'SKIPPED',
]);

export function parseContract(text) {
  const m = text.match(/^\s*CONTRACT\s+(\{.*\})\s*$/m);
  let c = {};
  if (m) { try { c = JSON.parse(m[1]); } catch { /* fall through to STATUS: */ } }
  const status = String(c.s || (text.match(/^STATUS:\s*([A-Z_]+)/m) || [])[1] || 'NO_CONTRACT').toUpperCase();
  const blocking = c.b === true;
  return { status, blocking, criticalCount: Number(c.cr) || 0, ok: !blocking && OK_STATUSES.has(status) };
}

export function isReadOnly(agentMd) {
  const tools = (agentMd.match(/^tools:(.*)$/m) || [])[1] || '';
  return !/\b(Edit|Write)\b/.test(tools);
}

function buildPrompt(input, runDir, agentFile) {
  const vars = { ...input, pluginRoot: PLUGIN_ROOT, runDir, agentFile };
  let p = readFileSync(join(HERE, 'preamble.md'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
  p += `\n## Task\n${input.task}\n`;
  const files = String(input.contextFiles || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (files.length) p += `\n## Context files from earlier steps (read them)\n${files.map(f => `- ${f}`).join('\n')}\n`;
  if (input.extra) p += `\n## Dispatch notes\n${input.extra}\n`;
  return p;
}

function copilotCommand() {
  // ponytail: COPILOT_BIN may point at a .mjs (e.g. fake-copilot.mjs for dry runs) or a .exe
  const bin = process.env.COPILOT_BIN || 'copilot';
  return /\.m?js$/.test(bin) ? [process.execPath, [bin]] : [bin, []];
}

function run(input) {
  // n8n/agents/ (your own and overriding agents) wins over the upstream plugin agents.
  const agentFile = [join(HERE, 'agents', `${input.agent}.md`), join(PLUGIN_ROOT, 'agents', `${input.agent}.md`)].find(existsSync);
  if (!agentFile) return { status: 'ERROR', ok: false, output: `Unknown agent: ${input.agent}` };
  if (!input.workspace || !existsSync(input.workspace)) return { status: 'ERROR', ok: false, output: `Workspace not found: ${input.workspace}` };

  const runDir = join(input.workspace, '.cc10x', 'n8n', String(input.runId || 'adhoc'));
  mkdirSync(runDir, { recursive: true });
  const n = readdirSync(runDir).filter(f => f.endsWith('.md')).length + 1;
  const outputFile = join(runDir, `${String(n).padStart(2, '0')}-${input.agent}.md`);

  const readOnly = isReadOnly(readFileSync(agentFile, 'utf8'));
  const [cmd, pre] = copilotCommand();
  const args = [...pre, '-p', buildPrompt(input, runDir, agentFile), '--allow-all-tools', '--allow-all-paths',
    '--no-ask-user', '-s', '--add-dir', PLUGIN_ROOT, '--add-dir', HERE];
  if (readOnly) args.push('--deny-tool', 'write');
  args.push('--model', process.env.CC10X_MODEL || 'auto');

  const timeoutMin = Number(process.env.CC10X_AGENT_TIMEOUT_MIN) || 60;
  const r = spawnSync(cmd, args, {
    cwd: input.workspace, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: timeoutMin * 60_000,
  });
  const text = (r.stdout || '') + (r.error ? `\n[run-agent] ${r.error.message}` : '') + (r.stderr ? `\n[stderr]\n${r.stderr}` : '');
  writeFileSync(outputFile, text);
  const contract = r.status === 0 ? parseContract(r.stdout || '') : { status: 'ERROR', blocking: true, criticalCount: 0, ok: false };
  return { agent: input.agent, readOnly, ...contract, exitCode: r.status, runDir, outputFile, output: text.slice(0, 20_000) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let result;
  try {
    result = run(JSON.parse(Buffer.from(process.argv[2] || '', 'base64').toString('utf8')));
  } catch (e) {
    result = { status: 'ERROR', ok: false, output: String(e && e.stack || e) };
  }
  // Always exit 0 with JSON so n8n gates on `ok` instead of a node crash.
  process.stdout.write(JSON.stringify(result));
}
