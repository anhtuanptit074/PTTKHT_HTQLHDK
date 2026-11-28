@echo off
setlocal
set "HTQLHDK_PWSH="
for /f "delims=" %%P in ('where pwsh.exe 2^>nul') do if not defined HTQLHDK_PWSH set "HTQLHDK_PWSH=%%P"
if not defined HTQLHDK_PWSH set "HTQLHDK_PWSH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe"
if not exist "%HTQLHDK_PWSH%" (
    echo PowerShell 7 is required. Install PowerShell 7 and try again.
    if not defined HTQLHDK_STARTUP_NO_PAUSE pause
    exit /b 1
)
"%HTQLHDK_PWSH%" -NoProfile -File "%~dp0scripts\start-local.ps1" %*
set "HTQLHDK_STARTUP_EXIT=%errorlevel%"
if not "%HTQLHDK_STARTUP_EXIT%"=="0" (
    echo.
    echo HTQLHDK could not start. Read the error above before closing this window.
    if not defined HTQLHDK_STARTUP_NO_PAUSE pause
)
exit /b %HTQLHDK_STARTUP_EXIT%
