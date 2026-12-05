@echo off
rem Runs one database\ops job for Windows Task Scheduler (see docs\phase6-operations.md).
rem Usage: run_job.cmd backup ^| restore_check ^| healthcheck
rem Appends a timestamped run to .run-logs\ops\<job>.log and returns the job's exit code.
setlocal
set "JOB=%~1"
if "%JOB%"=="" (echo usage: run_job.cmd backup^|restore_check^|healthcheck & exit /b 2)
for %%I in ("%~dp0..\..") do set "ROOT=%%~fI"
set "LOG=%ROOT%\.run-logs\ops"
if not exist "%LOG%" mkdir "%LOG%"
set PYTHONIOENCODING=utf-8
echo ==== %DATE% %TIME% >> "%LOG%\%JOB%.log"
"%ROOT%\database\.venv\Scripts\python.exe" "%ROOT%\database\ops\%JOB%.py" >> "%LOG%\%JOB%.log" 2>&1
set "RC=%ERRORLEVEL%"
echo exit code %RC% >> "%LOG%\%JOB%.log"
exit /b %RC%
