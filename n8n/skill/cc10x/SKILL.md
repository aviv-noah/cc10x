---
name: cc10x
description: "Run the cc10x loop (local n8n + Copilot CLI) on the current repo. Use when the user types /cc10x or asks to run a request through cc10x. An optional prefix (BUILD, DEBUG, REVIEW, PLAN, QA, TRIAGE or ORIENT followed by a colon) forces a workflow."
---

# cc10x (n8n)

The local n8n flow does the work. Do not do the work yourself.

1. Workspace = the root folder of the repo this chat works in. If the chat has no repo workspace, ask the user for the repo path. Do not guess it.
2. Run this, with the user's request (everything after `/cc10x`) as ONE quoted argument:

   ```
   node "C:\intel-repos\cc10x-modified\n8n\trigger.mjs" --workspace "<workspace>" "<request>"
   ```

   A run can take 5 to 60 minutes. Start it with a long wait, then wait for it to finish. Do not cancel it, re-run it, or start other commands meanwhile.
3. Show the command's output to the user unchanged. Each agent's full report is in the `Reports:` folder it prints.
4. If it says n8n is not reachable, tell the user to run `C:\intel-repos\cc10x-modified\n8n\start.ps1`, and stop.
