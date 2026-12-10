# Production deploy of jonmac-command-center from a clean checkout of current origin/main.
# Sets the version tag to the commit, then checks https://jonmac.ai/dash/version shows that commit; rolls back if not.
# Needs CLOUDFLARE_API_TOKEN in the environment. Run from cloud-apps\command-center.
# Holds the shared deploy lock (DEPLOY_LOCK_PATH, default D:\AgentTeam\tmp\helpers\jonmacai-deploy.lock) for the
# whole deploy. Set DEPLOY_OWNER=<job> (one word). Never write or delete the lock file by hand.
param([string]$Base = 'https://jonmac.ai')

# Runs $Body while holding the deploy lock. The lock file is created atomically (CreateNew) and holds
# "<owner> <utc time>". A lock whose first word equals $env:DEPLOY_OWNER counts as ours (a helper that took it
# by hand); it is used but left for that helper to release. Any other lock: wait, re-trying, then abort.
# A lock is never deleted unless its content is exactly what this call wrote, even if it looks stale.
function Invoke-WithDeployLock {
  param(
    [Parameter(Mandatory)][scriptblock]$Body,
    [string]$LockPath = $(if ($env:DEPLOY_LOCK_PATH) { $env:DEPLOY_LOCK_PATH } else { 'D:\AgentTeam\tmp\helpers\jonmacai-deploy.lock' }),
    [string]$Owner = $env:DEPLOY_OWNER,
    [int]$WaitSeconds = 600,
    [int]$PollSeconds = 15
  )
  if ($Owner -and $Owner -match '\s') { throw "DEPLOY_OWNER must be one word (no spaces): '$Owner'" }
  $me = if ($Owner) { $Owner } else { "deploy.ps1 pid $PID" }
  $dir = Split-Path -Parent $LockPath
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $deadline = (Get-Date).AddSeconds($WaitSeconds)
  $mine = $null      # exact content we wrote, set only when we created the file
  $reentrant = $false
  while ($true) {
    $content = "$me $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))"
    try {
      $fs = [IO.File]::Open($LockPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
      try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($content)
        $fs.Write($bytes, 0, $bytes.Length)
      } finally { $fs.Dispose() }
      $mine = $content
      break
    } catch [IO.IOException] {
      if (-not (Test-Path -LiteralPath $LockPath)) { throw }   # not "already exists": a real I/O error
    }
    $held = $null; $age = '?'
    try {
      $held = ([IO.File]::ReadAllText($LockPath)).Trim()
      $age = [int]((Get-Date).ToUniversalTime() - (Get-Item -LiteralPath $LockPath).LastWriteTimeUtc).TotalSeconds
    } catch { }   # being written or just released: treat as held this round
    if ($Owner -and $null -ne $held -and (($held -split '\s+')[0] -ceq $Owner)) { $reentrant = $true; break }
    if ((Get-Date) -ge $deadline) {
      throw "deploy lock $LockPath still held by '$held' (age ${age}s) after ${WaitSeconds}s: not deploying. If its owner is dead, that owner (or Ana) must clear it; this script never deletes a lock it does not own."
    }
    Write-Host "deploy lock held by '$held' (age ${age}s); re-trying in ${PollSeconds}s"
    Start-Sleep -Seconds $PollSeconds
  }
  if ($reentrant) { Write-Host "deploy lock already held by owner '$Owner': using it (not releasing it)" }
  try {
    & $Body
  } finally {
    if ($mine) {
      $now = $null
      try { $now = ([IO.File]::ReadAllText($LockPath)).Trim() } catch { }
      if ($now -ceq $mine) { Remove-Item -LiteralPath $LockPath -Force }
      else { Write-Warning "deploy lock $LockPath no longer holds our owner line (now '$now'): left in place" }
    }
  }
}
if ($MyInvocation.InvocationName -eq '.') { return }   # dot-sourced (tests): define the function only

$ErrorActionPreference = 'Stop'
git fetch origin main -q
if ($LASTEXITCODE) { throw 'git fetch failed: not deploying a possibly stale origin/main' }
$sha = (git rev-parse --short=9 origin/main).Trim()
if ((git rev-parse HEAD).Trim() -ne (git rev-parse origin/main).Trim()) { throw "HEAD is not origin/main ($sha). Deploy only from current main." }
if (git status --porcelain) { throw 'Working tree not clean.' }
npm test; if ($LASTEXITCODE) { throw 'tests failed' }
# wrangler deploy replaces the route list with wrangler.jsonc's: every D1 word must be in it first, or its live links 404.
node scripts/word-routes.mjs --check; if ($LASTEXITCODE) { throw 'a registered word has no route in wrangler.jsonc: run node scripts/word-routes.mjs --write, commit, merge, then deploy' }
$checkPy = 'D:\AgentTeam\tools\dash_version_check.py'
if (-not (Get-Command python -ErrorAction SilentlyContinue) -or -not (Test-Path $checkPy)) { throw 'python or dash_version_check.py missing; not deploying' }
. (Join-Path $PSScriptRoot 'deploy-core.ps1')
Invoke-WithDeployLock -Body {
  # Main may have moved while we waited for the lock: never ship an older commit over a newer one.
  git fetch origin main -q
  if ($LASTEXITCODE) { throw 'git fetch failed under the deploy lock: not deploying' }
  if ((git rev-parse HEAD).Trim() -ne (git rev-parse origin/main).Trim()) { throw "origin/main moved while waiting for the deploy lock (HEAD $sha is now stale). Re-run from current main." }
  Invoke-WranglerDeploy -Wrangler @('npx', '--yes', 'wrangler@4.160.0') -Base $Base -Sha $sha -Check { param($b, $s) (Invoke-Native @('python', '-I', $checkPy) @($b, $s)).Code }
  # The deploy drops API-made routes and the Worker has no routes token: put every registered word's jonmac.ai/<word>* route back.
  $wordPy = 'D:\AgentTeam\tools\word_routes.py'
  if ($Base -eq 'https://jonmac.ai' -and (Test-Path $wordPy)) { python -I $wordPy; if ($LASTEXITCODE) { Write-Warning 'word routes: some one-word links are not live (see line above)' } }
}

