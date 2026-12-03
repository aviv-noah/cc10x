// File-system half of the n8n workflows. Each command prints one JSON object.
//   node run-agent.mjs context <base64 JSON {workspace, runId, request?, workflow?}>
//     -> {contextFile, runDir, baseSha, branch, uncommittedFiles} or {error}      ("Gather Context" node)
//   node run-agent.mjs prepare <base64 JSON {agent, task, workspace, runId, contextFiles?, extra?}>
//     -> {agent, workspace, readOnly, agentFile, runDir, promptFile, outputFile} or {error}
//   node run-agent.mjs call <base64 JSON from prepare>
//     -> {exitCode, outputFile, output} or {error}
// The pass/fail verdict is decided in n8n ("Check Verdict" node), not here.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..', 'plugins', 'cc10x');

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

export function prepare(input) {
  // n8n/agents/ (your own and overriding agents) wins over the upstream plugin agents.
  const agentFile = [join(HERE, 'agents', `${input.agent}.md`), join(PLUGIN_ROOT, 'agents', `${input.agent}.md`)].find(existsSync);
  if (!agentFile) return { agent: input.agent, error: `Unknown agent: ${input.agent}` };
  if (!input.workspace || !existsSync(input.workspace)) return { agent: input.agent, error: `Workspace not found: ${input.workspace}` };

  const runDir = join(input.workspace, '.cc10x', 'n8n', String(input.runId || 'adhoc'));
  mkdirSync(runDir, { recursive: true });
  const n = readdirSync(runDir).filter(f => /^\d+-.*\.md$/.test(f) && !f.endsWith('.prompt.md')).length + 1;
  const base = join(runDir, `${String(n).padStart(2, '0')}-${input.agent}`);
  const promptFile = `${base}.prompt.md`;
  writeFileSync(promptFile, buildPrompt(input, runDir, agentFile));
  return {
    agent: input.agent, workspace: input.workspace, readOnly: isReadOnly(readFileSync(agentFile, 'utf8')),
    agentFile, runDir, promptFile, outputFile: `${base}.md`,
  };
}

// Facts every agent in the run gets, collected once with plain git/fs (no model call). BASE is recorded
// before any agent edits, so reviewers and verifiers can diff BASE..HEAD plus the uncommitted changes.
export function gatherContext(input) {
  const ws = input.workspace;
  if (!ws || !existsSync(ws)) return { error: `Workspace not found: ${ws}` };
  const runDir = join(ws, '.cc10x', 'n8n', String(input.runId || 'adhoc'));
  mkdirSync(runDir, { recursive: true });
  const git = (...a) => {
    const r = spawnSync('git', ['-C', ws, ...a], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : '';
  };
  const block = (s, max = 60) => {
    const lines = (s || '(none)').split('\n');
    return '```\n' + lines.slice(0, max).join('\n') + (lines.length > max ? `\n… ${lines.length - max} more` : '') + '\n```';
  };
  const baseSha = git('rev-parse', 'HEAD') || 'unavailable';
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD') || 'not a git repo';
  const status = git('status', '--short');
  const memory = existsSync(join(ws, '.cc10x')) ? readdirSync(join(ws, '.cc10x')).filter(f => f.endsWith('.md')) : [];
  const contextFile = join(runDir, 'context.md');
  writeFileSync(contextFile, [
    '# Run context (gathered by n8n before any agent ran)',
    `- Workflow: ${input.workflow || 'n/a'}`,
    `- Request: ${input.request || ''}`,
    `- Repo: ${ws}`,
    `- Branch: ${branch}`,
    `- BASE sha: ${baseSha} (this run's work = BASE..HEAD plus uncommitted changes)`,
    '', '## Uncommitted changes at start (git status --short)', block(status),
    '', '## Diff stat vs HEAD at start', block(git('diff', '--stat', 'HEAD')),
    '', '## Recent commits', block(git('log', '--oneline', '-5')),
    '', '## Top-level entries', block(readdirSync(ws).filter(f => f !== '.git').join('\n')),
    '', `## cc10x memory files (.cc10x/): ${memory.length ? memory.join(', ') : 'none'}`, '',
  ].join('\n'));
  return { contextFile, runDir, baseSha, branch, uncommittedFiles: status ? status.split('\n').length : 0 };
}

function copilotCommand() {
  // ponytail: COPILOT_BIN may point at a .mjs (e.g. fake-copilot.mjs for dry runs) or a .exe
  const bin = process.env.COPILOT_BIN || 'copilot';
  return /\.m?js$/.test(bin) ? [process.execPath, [bin]] : [bin, []];
}

export function call(p) {
  if (p.error) return p;
  const [cmd, pre] = copilotCommand();
  const args = [...pre, '-p', readFileSync(p.promptFile, 'utf8'), '--allow-all-tools', '--allow-all-paths',
    '--no-ask-user', '-s', '--add-dir', PLUGIN_ROOT, '--add-dir', HERE, '--model', process.env.CC10X_MODEL || 'auto'];
  if (p.readOnly) args.push('--deny-tool', 'write');

  const timeoutMin = Number(process.env.CC10X_AGENT_TIMEOUT_MIN) || 60;
  const r = spawnSync(cmd, args, {
    cwd: p.workspace, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: timeoutMin * 60_000,
  });
  const text = (r.stdout || '') + (r.error ? `\n[run-agent] ${r.error.message}` : '') + (r.stderr ? `\n[stderr]\n${r.stderr}` : '');
  writeFileSync(p.outputFile, text);
  return { exitCode: r.status, outputFile: p.outputFile, output: text.slice(0, 20_000) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, arg] = process.argv.slice(2);
  let result;
  try {
    const input = JSON.parse(Buffer.from(arg || '', 'base64').toString('utf8'));
    result = cmd === 'context' ? gatherContext(input) : cmd === 'prepare' ? prepare(input) : cmd === 'call' ? call(input)
      : { error: `Unknown command: ${cmd}` };
  } catch (e) {
    result = { error: String(e && e.stack || e) };
  }
  // Always exit 0 with JSON so n8n decides via "Check Verdict" instead of a node crash.
  process.stdout.write(JSON.stringify(result));
}
