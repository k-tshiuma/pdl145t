' Starts run_job.cmd without a console window, so a scheduled job does not flash a window
' on the desktop, and passes its exit code back to Task Scheduler ("Last Run Result").
' Usage: wscript run_hidden.vbs backup | restore_check | healthcheck
Dim shell, here
Set shell = CreateObject("WScript.Shell")
here = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
WScript.Quit shell.Run("cmd /c """ & here & "\run_job.cmd"" " & WScript.Arguments(0), 0, True)
