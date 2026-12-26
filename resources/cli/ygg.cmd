@echo off
rem CLI do Yggdrasil para cmd/PowerShell. Usa o Node embutido no Yggdrasil.exe (YGG_NODE) ou um Node instalado.
setlocal
set "ELECTRON_RUN_AS_NODE=1"
if defined YGG_NODE (
  "%YGG_NODE%" "%~dp0ygg.js" %*
) else (
  node "%~dp0ygg.js" %*
)
exit /b %ERRORLEVEL%
