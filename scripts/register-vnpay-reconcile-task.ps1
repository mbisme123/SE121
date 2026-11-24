[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('register', 'remove')]
  [string]$Action
)
$ErrorActionPreference = 'Stop'
$taskName = 'FORME-VNPay-Reconcile-Sandbox'
$repoPath = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if (-not (Get-Command Get-ScheduledTask -ErrorAction SilentlyContinue)) { throw 'Windows Task Scheduler cmdlets are unavailable.' }
if ($Action -eq 'remove') {
  if (-not (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) { throw 'Scheduled task does not exist.' }
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output 'VNPay reconciliation schedule removed.'
  exit 0
}
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { throw 'Scheduled task already exists; it was not replaced.' }
if (-not (Test-Path -LiteralPath (Join-Path $repoPath '.env.local') -PathType Leaf)) { throw 'A local server environment file is required.' }
$node = Get-Command node.exe -ErrorAction Stop
Push-Location -LiteralPath $repoPath
try {
  & $node.Source '--env-file-if-exists=.env.local' '--experimental-strip-types' 'scripts/check-vnpay-scheduler-config.mjs'
  if ($LASTEXITCODE -ne 0) { throw 'Valid sandbox configuration is required before registering the schedule.' }
} finally { Pop-Location }
$npm = Get-Command npm.cmd -ErrorAction Stop
$taskAction = New-ScheduledTaskAction -Execute $npm.Source -Argument 'run payments:vnpay:reconcile' -WorkingDirectory $repoPath
$taskTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $taskTrigger -Principal $principal -Settings $settings | Out-Null
Write-Output 'VNPay reconciliation schedule registered.'
