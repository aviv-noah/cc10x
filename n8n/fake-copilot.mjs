// Stand-in for `copilot` so flows can be dry-run without spending model calls.
// Set COPILOT_BIN to this file. FAKE_WORKFLOW picks the router's answer; FAKE_FAIL=<agent> makes that agent fail.
const prompt = process.argv[process.argv.indexOf('-p') + 1] || '';
const agent = (prompt.match(/cc10x agent `([^`]+)`/) || [])[1] || 'unknown';
const ok = { 'code-reviewer': 'APPROVE', 'failure-hunter': 'CLEAN', 'doc-syncer': 'COMPLETE', 'bug-investigator': 'FIXED',
  planner: 'PLAN_CREATED', 'triage-agent': 'TRIAGED', orient: 'COMPLETE' };
const s = agent === 'router' ? (process.env.FAKE_WORKFLOW || 'ORIENT')
  : process.env.FAKE_FAIL === agent ? 'FAIL' : (ok[agent] || 'PASS');
console.log(`CONTRACT ${JSON.stringify({ s, b: s === 'FAIL', cr: 0 })}\n## fake ${agent}\n${prompt}`);
