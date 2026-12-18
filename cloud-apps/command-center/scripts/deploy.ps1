# Production deploy of jonmac-command-center from a clean checkout of current origin/main.
# Sets the version tag to the commit, then checks https://jonmac.ai/dash/version shows that commit; rolls back if not.
# Needs CLOUDFLARE_API_TOKEN in the environment. Run from cloud-apps\command-center.
# Holds the shared deploy lock (DEPLOY_LOCK_PATH, default D:\AgentTeam\tmp\helpers\jonmacai-deploy.lock) for the
# whole deploy. Set DEPLOY_OWNER=<job> (one word). Never write or delete the lock file by hand.
param([string]$Base = 'https://jonmac.ai')

# Runs $Body while holding the deploy lock. The lock file is created atomically (CreateNew) and holds
# "<owner> <utc time> (deploy.ps1 pid N)" (no owner: "deploy.ps1 pid N <utc time>"). An unmarked lock (no
# "deploy.ps1 pid" part) whose first word equals $env:DEPLOY_OWNER was taken by hand by that helper: it counts
# as ours and is used, but left for that helper to release. (A user-set DEPLOY_LOCK_PATH must not end in ".run".) Any other lock, including one made by another
# deploy.ps1 run with the same owner: wait, re-trying, then abort. A lock is never deleted unless its content
# is exactly what this call wrote, even if it looks stale.
function Invoke-WithDeployLock {
  param(
    [Parameter(Mandatory)][scriptblock]$Body,
    [string]$LockPath = $(if ($env:DEPLOY_LOCK_PATH) { $env:DEPLOY_LOCK_PATH } else { 'D:\AgentTeam\tmp\helpers\jonmacai-deploy.lock' }),
    [string]$Owner = $env:DEPLOY_OWNER,
    [int]$WaitSeconds = 600,
    [int]$PollSeconds = 15
  )
  if ($Owner -and $Owner -match '\s') { throw "DEPLOY_OWNER must be one word (no spaces): '$Owner'" }
  $readLock = {   # read without blocking the holder's delete
    $s = [IO.File]::Open($LockPath, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    try { (New-Object IO.StreamReader($s)).ReadToEnd().Trim() } finally { $s.Dispose() }
  }
  $dir = Split-Path -Parent $LockPath
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $deadline = (Get-Date).AddSeconds($WaitSeconds)
  $mine = $null      # exact content we wrote, set only when we created the file
  $reentrant = $false
  while ($true) {
    $stamp = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    $content = if ($Owner) { "$Owner $stamp (deploy.ps1 pid $PID)" } else { "deploy.ps1 pid $PID $stamp" }
    $exists = $false
    try {
      $fs = [IO.File]::Open($LockPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
      try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($content)
        $fs.Write($bytes, 0, $bytes.Length)
        $fs.Flush()
      } catch {
        $fs.Dispose(); $fs = $null
        Remove-Item -LiteralPath $LockPath -Force -ErrorAction SilentlyContinue   # we created it and could not fill it
        throw
      } finally { if ($fs) { $fs.Dispose() } }
      $mine = $content
      break
    } catch [IO.IOException], [UnauthorizedAccessException] {
      $ex = $_.Exception; while ($ex.InnerException) { $ex = $ex.InnerException }
      $code = $ex.HResult -band 0xFFFF
      if ($code -eq 80 -or $code -eq 183) { $exists = $true }             # ERROR_FILE_EXISTS / ERROR_ALREADY_EXISTS
      elseif (Test-Path -LiteralPath $LockPath) { $exists = $true }       # sharing violation / delete pending: held
      elseif ($code -ne 32 -and $code -ne 5) { throw }                    # gone again: retry; anything else is real
    }
    $held = $null; $age = '?'
    if ($exists) {
      try {
        $held = & $readLock
        $age = [int]((Get-Date).ToUniversalTime() - (Get-Item -LiteralPath $LockPath).LastWriteTimeUtc).TotalSeconds
      } catch { }   # being written or just released: decided below / next round
      if ($Owner -and $held -and (($held -split '\s+')[0] -ceq $Owner) -and $held -notmatch 'deploy\.ps1 pid \d+') { $reentrant = $true; break }
    }
    if ((Get-Date) -ge $deadline) {
      $dead = ''
      if ($held -match 'deploy\.ps1 pid (\d+)' -and -not (Get-Process -Id ([int]$Matches[1]) -ErrorAction SilentlyContinue)) { $dead = " Its deploy.ps1 pid $($Matches[1]) is not running (that run was killed)." }
      throw "deploy lock $LockPath still held by '$held' (age ${age}s) after ${WaitSeconds}s: not deploying.$dead If its owner is dead, that owner (or Ana) must clear it; this script never deletes a lock it does not own."
    }
    if ($exists -and (Test-Path -LiteralPath $LockPath)) {
      Write-Host "deploy lock held by '$held' (age ${age}s); re-trying in ${PollSeconds}s"
      Start-Sleep -Seconds $PollSeconds
    } else { Start-Sleep -Milliseconds 200 }   # released just now: try again at once
  }
  if ($reentrant) { Write-Host "deploy lock already held by owner '$Owner': using it (not releasing it)" }
  try {
    # A second, script-only lock "<lock>.run" (never re-entrant) makes deploy.ps1 runs take turns even when a
    # helper's hand-taken lock lets several runs of the same owner in, or is dropped while a run is going.
    if ($LockPath.EndsWith('.run')) { & $Body }
    else { Invoke-WithDeployLock -Body $Body -LockPath "$LockPath.run" -Owner $Owner -WaitSeconds $WaitSeconds -PollSeconds $PollSeconds }
  } finally {
    if ($mine) {
      $cur = $null
      try { $cur = & $readLock } catch { }
      if ($cur -ceq $mine) {
        $gone = $false
        for ($i = 0; $i -lt 20 -and -not $gone; $i++) {
          try { Remove-Item -LiteralPath $LockPath -Force -ErrorAction Stop; $gone = $true } catch { Start-Sleep -Milliseconds 500 }
        }
        if (-not $gone) { Write-Warning "deploy lock $LockPath could not be deleted (in use for 10s); it holds '$mine' and must be cleared by hand" }
      } else { Write-Warning "deploy lock $LockPath no longer holds our owner line (now '$cur'): left in place" }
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
# Words are registered live (words API) at any time, so one can land between merge and deploy: add their routes to this
# checkout's wrangler.jsonc first (additive, never removes a route; the words API already made them live). Restored after.
$wordRoutesOut = node scripts/word-routes.mjs --write; if ($LASTEXITCODE) { throw 'word-routes --write failed (could not read D1 words): not deploying' }
Write-Host "$wordRoutesOut"
$wordRoutesAdded = "$wordRoutesOut" -match 'word routes added'
try {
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
} finally {
  if ($wordRoutesAdded) {
    Write-Warning "this deploy run added word routes not yet on main ($wordRoutesOut): check them in with a PR (node scripts/word-routes.mjs --write)"
    git checkout -q -- wrangler.jsonc
  }
}
