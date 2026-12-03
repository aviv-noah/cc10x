// POSTs a request to the local n8n cc10x webhook and prints the result.
// Usage: node trigger.mjs [--workspace <dir>] <request...>   (prefix the request with "REVIEW:" etc. to skip the router)
import http from 'node:http';

const args = process.argv.slice(2);
let workspace = process.cwd();
const w = args.indexOf('--workspace');
if (w >= 0) { workspace = args[w + 1]; args.splice(w, 2); }
const request = args.join(' ').trim();
if (!request) { console.error('usage: node trigger.mjs [--workspace <dir>] <request>'); process.exit(2); }

const url = new URL(process.env.CC10X_WEBHOOK || 'http://127.0.0.1:5678/webhook/cc10x');
const body = JSON.stringify({ request, workspace });
// node:http on purpose: no proxy env, no client timeout (BUILD/QA can run for a long time).
const req = http.request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
  let data = '';
  res.on('data', (c) => { data += c; });
  res.on('end', () => {
    let r;
    try { r = JSON.parse(data); } catch { console.log(`HTTP ${res.statusCode}\n${data}`); process.exit(1); }
    console.log(`-> ${r.workflow} workflow: ${r.ok ? 'DONE' : 'STOPPED'}\n${r.summary || `${r.agent}: ${r.status}`}${r.runDir ? `\nReports: ${r.runDir}` : ''}\n\n${r.outputFile ? r.output || '' : ''}`);
    process.exit(r.ok ? 0 : 1);
  });
});
req.on('error', (e) => { console.error(`cc10x: n8n not reachable at ${url} (${e.message}). Start it with n8n\\start.ps1`); process.exit(1); });
req.end(body);
