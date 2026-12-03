# cc10x on n8n (local, Copilot CLI)

This fork runs the cc10x loop as local n8n workflows. Each agent step is one headless
[GitHub Copilot CLI](https://docs.github.com/copilot/how-tos/use-copilot-agents/use-copilot-cli) call,
and you trigger it from VS Code with `/cc10x <request>`.
The Claude Code plugin under `plugins/` is untouched and still works with Claude Code.

## Setup (once)

Requirements: Node 20+, Copilot CLI on `PATH` and logged in (`copilot`, then `/login`).

```powershell
C:\intel-repos\cc10x-modified\n8n\start.ps1          # installs n8n into n8n\.runtime, imports the flows, starts on 127.0.0.1:5678
Copy-Item -Recurse -Force C:\intel-repos\cc10x-modified\n8n\skill\cc10x "$env:USERPROFILE\.copilot\skills\"
```

Open http://127.0.0.1:5678 once to create the local n8n owner account. Leave `start.ps1` running.
The first install takes a while (about 25 minutes behind the Intel proxy). Startup prints `Editor is now accessible`.
Requests sent in the first few seconds after that can still get a 404 until n8n finishes registering the webhook.

n8n is pinned to 2.x. Since v3, n8n ships only as a Docker image, and the npm 2.x line still gets security fixes.
Moving to v3 means running the Docker image, with Copilot CLI and your repos available inside the container.

## Use

`/cc10x` is a personal skill (`~\.copilot\skills\cc10x`), so it works in VS Code Copilot Chat (Agent mode),
the Agent Sessions chats and Copilot CLI, in any repo:

```
/cc10x add a --verbose flag to the CLI
/cc10x REVIEW: the auth module
```

The router agent picks BUILD / DEBUG / REVIEW / PLAN / QA / TRIAGE / ORIENT, or you can force one
with a `WORKFLOW:` prefix. Every agent's full report is saved to `<workspace>\.cc10x\n8n\<runId>\NN-<agent>.md`.

Without VS Code: `node n8n\trigger.mjs --workspace C:\path\to\repo "your request"`.

## How it fits together

```
/cc10x  ->  trigger.mjs  ->  POST /webhook/cc10x
  cc10x - Entry      Receive (Webhook, Normalize) -> Route (Router agent, skipped by a prefix) -> Dispatch (Pick Workflow)
  cc10x - BUILD ...  Start -> Gather Context -> [agent -> gate / outcome switch]... -> a named end node
  cc10x - Run Agent  Input -> Prepare Prompt -> Call Copilot -> Check Verdict
```

Every workflow has the same shape, with each stage labelled by a sticky note:

| Piece | What it is |
| --- | --- |
| **Gather Context** | Plain git + file commands, no model call. Writes `context.md` (branch, BASE sha, uncommitted changes, recent commits, top-level layout) and every agent in the run reads it. Reviewers diff from that BASE |
| **Agent nodes** | One Copilot call each (see *Agent node* below) |
| **Gates / outcome switches** | IF nodes on `ok`, or Switch nodes with named outputs on the agent's real status and fields (TRIAGE: Needs grilling / Brief ready / Needs info / Won't fix; PLAN: Plan saved / Needs answers; REVIEW: Approved / Changes requested; DEBUG: Fixed / Not fixed; QA: All passed / Bugs found) |
| **End nodes** | Named endings (`Built`, `Plan Ready`, `Needs Info`, `Stopped`, …) that set `summary`: the one-line result and next `/cc10x` step printed first in chat |

TRIAGE also has **Fetch Issue** (today: the request text; the slot for an HSD/ADO/GitHub lookup) and, for vague
issues, one **Grill** pass (`n8n/agents/grill.md`: answers what the code can, lists what only a human can) before a second triage pass.

| File | Role |
| --- | --- |
| `n8n/workflows/*.json` | The flows (one per cc10x workflow, plus Entry and Run Agent) |
| `n8n/run-agent.mjs` | File work for the flows: `context` (Gather Context), `prepare` (find agent, write the prompt), `call` (run `copilot -p`, save the report) |
| `n8n/preamble.md` | Text prepended to every agent prompt: maps Claude tool names to Copilot ones. Put rules for every agent here |
| `plugins/cc10x/agents/*.md` | The upstream agent prompts (unchanged) |
| `n8n/agents/*.md` | n8n-only agents (`router`, `orient`, `grill`) plus your own. A file here overrides an upstream agent with the same name |
| `plugins/cc10x/skills/**` | Skills that agents read on demand |

**Agent node.** Every step is an *Execute Workflow* node calling **cc10x - Run Agent** with these fields:
`agent` (file name in `agents/`), `task`, `workspace`, `runId`, `contextFiles` (one path per line: earlier reports
the agent should read), and `extra` (dispatch notes). An agent is read-only when its `tools:` frontmatter
has no `Edit`/`Write`; Copilot then runs with `--deny-tool write`.
Each call leaves `NN-agent.prompt.md` (exactly what the agent was told) and `NN-agent.md` (its report) in the run folder.

**Gates.** Run Agent's **Check Verdict** Code node returns `{agent, status, ok, blocking, fields, outputFile, output, runDir}`.
`fields` holds the top-level `KEY: value` lines of the agent's YAML block (`PLAN_FILE`, `BRIEF_PATH`, `ROOT_CAUSE`, …).
`ok` is true when the contract is not blocking and the status is in its `PASS` list (`PASS`, `APPROVE`, `CLEAN`, `FIXED`,
`COMPLETE`, `PLAN_CREATED`, `TRIAGED`, ...). Edit that list in the node to add your own agents' statuses.
No contract, an unknown status or a CLI crash gives `ok: false` and the flow stops.
Retry loops (`Retries left?` / `Re-plan left?` / `Grill left?`) are capped by `$runIndex`. Change the number in the node to tune them.

## Customising (Intel)

- **Change an agent:** copy it from `plugins/cc10x/agents/` to `n8n/agents/` and edit the copy. The copy wins,
  and pulling upstream changes never conflicts with it. No n8n change needed.
- **Add an agent:** create `n8n/agents/<name>.md` with frontmatter `tools:` and a `CONTRACT {"s":...}` first line,
  then copy any agent node in n8n and set `agent` to `<name>`.
- **Add a non-LLM step** (HSD lookup, ADO work item, internal API): drop an HTTP Request / Execute Command node
  between two agent nodes. Pass what it fetches to the next agent through `extra`, or write it to a file and add that file to `contextFiles`.
  For TRIAGE, replace **Fetch Issue**: whatever you put there must output an `issue` field.
- **Model:** Copilot picks one (`--model auto`). To pin one, set `CC10X_MODEL` before `start.ps1`. Per-agent timeout: `CC10X_AGENT_TIMEOUT_MIN` (default 60).
- **Dry run:** `start.ps1 -DryRun` swaps Copilot for `fake-copilot.mjs`, which makes no model calls. Drive the branches with
  `FAKE_WORKFLOW=BUILD` (router answer), `FAKE_FAIL=code-reviewer,planner` (those agents return their failure status) and
  `FAKE_TRIAGE=grill|grill-always`.
- **Restart:** re-running `start.ps1` stops the n8n already on port 5678 first.
- **Keep your edits in git:** after changing a flow in the UI, export it (`n8n\.runtime\node_modules\.bin\n8n export:workflow --all --separate --output=n8n\workflows`
  with `N8N_USER_FOLDER=n8n\.runtime`) before running `start.ps1 -Import`, which overwrites the flows.

## Differences from Claude Code cc10x

- The n8n flow is the router: there are no `TaskCreate` graphs, hooks or workflow-artifact JSON, and no `.cc10x/*.md` memory-finalize step.
  Each agent still reads `.cc10x/` memory if it exists.
- Agents cannot ask you questions. They return `NEEDS_CLARIFICATION` / `NEEDS_INFO` / `BLOCKED`, the flow ends with
  those questions in its summary, and you re-run `/cc10x` with the answers. TRIAGE grilling is the exception: one
  headless Grill pass answers what the code can before a human is asked.
- BUILD always runs the full chain (no trivial-scope shortcut) for a single phase. QA runs one `code` research lane and has no `re-qa-build` loop.
- Reviewer and hunter run one after the other (n8n runs branches sequentially), then a Merge Review node combines their verdicts.
- CODEBASE-HEALTH is not wired. The router sends it to REVIEW.

## Security

n8n listens on `127.0.0.1` only. The webhook runs Copilot with all tools and paths allowed in whatever workspace it receives.
Do not change `N8N_LISTEN_ADDRESS` or expose port 5678.

## Tests

`node n8n/run-agent.test.mjs` checks `context`, `prepare` and `call` against the fake Copilot, read-only detection, and the
**Check Verdict** code (verdict + fields) as stored in `workflows/runagent.json`. Re-run it after editing that node and exporting the flows.
