@echo off
setlocal
cd /d "%~dp0.."
title RELAY - Mise a jour
where node >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] Node.js est introuvable dans le PATH.
  pause
  exit /b 1
)
echo Fermez RELAY et arretez tout direct avant la mise a jour.
echo Appuyez sur Ctrl+C maintenant pour annuler.
pause
node "%~dp0update-windows.mjs"
set "RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %RESULT%
