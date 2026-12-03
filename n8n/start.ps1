# Starts the local cc10x n8n on http://127.0.0.1:5678.
# First run installs n8n into n8n\.runtime and imports n8n\workflows\*.json.
#   -Import   re-import the workflow JSONs (overwrites edits made in the n8n UI; export them first)
#   -DryRun   use fake-copilot.mjs instead of Copilot CLI (no model calls) to test the wiring
param([switch]$Import, [switch]$DryRun)

$rt = Join-Path $PSScriptRoot '.runtime'
$n8n = Join-Path $rt 'node_modules\.bin\n8n.cmd'

$env:CC10X_N8N_ROOT = (Resolve-Path "$PSScriptRoot\..").Path
$env:N8N_USER_FOLDER = $rt
$env:N8N_LISTEN_ADDRESS = '127.0.0.1'   # the webhook runs Copilot with all tools allowed: never expose it beyond localhost
$env:NODES_EXCLUDE = '[]'               # n8n 2.x disables Execute Command by default
$env:N8N_DIAGNOSTICS_ENABLED = 'false'
if ($DryRun) { $env:COPILOT_BIN = Join-Path $PSScriptRoot 'fake-copilot.mjs' }

if (-not (Test-Path $n8n)) {
    npm install --prefix $rt n8n@2 --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'npm install n8n failed' }
    $Import = $true
}
# Restart: stop an n8n that is already listening on 5678.
$old = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 5678 -State Listen -ErrorAction SilentlyContinue
if ($old) { Stop-Process -Id $old.OwningProcess -Force; Start-Sleep 3 }
if ($Import) {
    & $n8n import:workflow --separate --input="$PSScriptRoot\workflows"
    # n8n 2.x only publishes a workflow once every sub-workflow it calls is published.
    foreach ($id in 'cc10xRunAgent001', 'cc10xBuild000001', 'cc10xDebug000001', 'cc10xReview00001', 'cc10xPlan0000001',
                    'cc10xQa000000001', 'cc10xTriage00001', 'cc10xOrient00001', 'cc10xEntry000001') {
        & $n8n publish:workflow --id=$id
    }
}
& $n8n start
