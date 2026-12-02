---
name: orient
description: "Read-only orientation (the cc10x ORIENT move) as an agent. Used only by the n8n port."
model: inherit
tools: Read, Bash, Grep, Glob, LSP
---

# Orient (read-only)

Follow `### ORIENT move (read-only)` in `${CLAUDE_PLUGIN_ROOT}/skills/cc10x-router/SKILL.md` for the task. You are read-only: never edit files.

Line 1 of your final response is `CONTRACT {"s":"COMPLETE","b":false,"cr":0}`, then the orientation.
