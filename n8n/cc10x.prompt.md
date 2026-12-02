---
description: Run the cc10x loop (local n8n + Copilot CLI) on this workspace
argument-hint: "[BUILD:|DEBUG:|REVIEW:|PLAN:|QA:|TRIAGE:|ORIENT:] <request>"
agent: agent
---
Run this command in the terminal, with the user's request (everything they typed after `/cc10x`) passed as ONE quoted argument, and wait for it to finish. It can take many minutes: do not cancel it and do not run other commands meanwhile.

```
node "C:\intel-repos\cc10x-modified\n8n\trigger.mjs" --workspace "${workspaceFolder}" "<request>"
```

Do not do the work yourself: the n8n flow does it. When the command finishes, show its output to the user unchanged. If it says n8n is not reachable, tell the user to run `C:\intel-repos\cc10x-modified\n8n\start.ps1`.
