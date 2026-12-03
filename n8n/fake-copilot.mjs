// Stand-in for `copilot` so flows can be dry-run without spending model calls. Set COPILOT_BIN to this file.
//   FAKE_WORKFLOW=BUILD           what the router answers (default ORIENT)
//   FAKE_FAIL=code-reviewer,...   these agents return their failure status (CHANGES_REQUESTED, NEEDS_INFO, ...)
//   FAKE_TRIAGE=grill|grill-always  triage asks for grilling on the first pass / on every pass
const prompt = process.argv[process.argv.indexOf('-p') + 1] || '';
const agent = (prompt.match(/cc10x agent `([^`]+)`/) || [])[1] || 'unknown';
const PASS = { 'code-reviewer': 'APPROVE', 'failure-hunter': 'CLEAN', 'doc-syncer': 'COMPLETE', 'bug-investigator': 'FIXED',
  planner: 'PLAN_CREATED', 'triage-agent': 'TRIAGED', orient: 'COMPLETE', grill: 'COMPLETE' };
const FAIL = { 'code-reviewer': 'CHANGES_REQUESTED', 'failure-hunter': 'ISSUES_FOUND', 'bug-investigator': 'BLOCKED',
  planner: 'NEEDS_CLARIFICATION', 'triage-agent': 'NEEDS_INFO' };

const failing = (process.env.FAKE_FAIL || '').split(',').includes(agent);
const s = agent === 'router' ? (process.env.FAKE_WORKFLOW || 'ORIENT') : failing ? (FAIL[agent] || 'FAIL') : (PASS[agent] || 'PASS');
const fields = { STATUS: s };
let b = failing;
if (agent === 'triage-agent' && s === 'TRIAGED') {
  const grill = process.env.FAKE_TRIAGE === 'grill-always' || (process.env.FAKE_TRIAGE === 'grill' && !prompt.includes('SECOND PASS'));
  Object.assign(fields, { CATEGORY: 'bug', STATE: grill ? 'needs-triage' : 'ready-for-agent', BRIEF_PATH: '.scratch/brief.md', NEEDS_GRILLING: grill });
  b = grill;
}
if (agent === 'planner') Object.assign(fields, { PLAN_FILE: 'docs/plans/fake-plan.md', USER_INPUT_NEEDED: '["Which DB?"]' });
if (agent === 'bug-investigator') fields.ROOT_CAUSE = 'fake root cause';

const yaml = Object.entries(fields).map(([k, v]) => `${k}: ${typeof v === 'string' && /\s/.test(v) ? JSON.stringify(v) : v}`).join('\n');
console.log(`CONTRACT ${JSON.stringify({ s, b, cr: 0 })}\n## fake ${agent}\n\`\`\`yaml\n${yaml}\n\`\`\`\n${prompt}`);
