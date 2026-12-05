# Registers the BCS maintenance jobs in Windows Task Scheduler, folder \BCS\, for the current
# user (runs while that user is signed in, like Docker Desktop). Re-running it updates them.
#   \BCS\Backup        daily 02:00       database\ops\backup.py
#   \BCS\RestoreCheck  Sundays 03:00     database\ops\restore_check.py
#   \BCS\HealthCheck   every 15 minutes  database\ops\healthcheck.py
# Logs: .run-logs\ops\<job>.log. Remove: .\register_tasks.ps1 -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$jobs = @(
  @{ Name = 'Backup';       Job = 'backup';        Trigger = New-ScheduledTaskTrigger -Daily -At '02:00';                       Limit = 1 },
  @{ Name = 'RestoreCheck'; Job = 'restore_check'; Trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '03:00'; Limit = 1 },
  @{ Name = 'HealthCheck';  Job = 'healthcheck';   Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date `
                                                     -RepetitionInterval (New-TimeSpan -Minutes 15);                         Limit = 0.25 }
)
foreach ($j in $jobs) {
  if ($Remove) {
    Unregister-ScheduledTask -TaskPath '\BCS\' -TaskName $j.Name -Confirm:$false -ErrorAction SilentlyContinue
    "removed \BCS\$($j.Name)"
    continue
  }
  $action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\wscript.exe" `
            -Argument "`"$here\run_hidden.vbs`" $($j.Job)" -WorkingDirectory $here
  # Catch up runs missed while the PC was off; never run two copies; stop runaway jobs.
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
              -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours $j.Limit)
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskPath '\BCS\' -TaskName $j.Name -Action $action -Trigger $j.Trigger -Settings $settings `
    -Principal $principal -Description "BCS: database\ops\$($j.Job).py (log: .run-logs\ops\$($j.Job).log)" -Force | Out-Null
  "registered \BCS\$($j.Name)"
}
