@echo off
setlocal
cd /d "%~dp0.."
title RELAY - Serveur
if not exist "dist\main.js" (
  echo RELAY n'est pas encore compile. Lancez d'abord scripts\update-windows.cmd.
  pause
  exit /b 1
)
set "SERVER_HOST=127.0.0.1"
echo Demarrage de RELAY. Ouvrez http://127.0.0.1:3000 dans votre navigateur.
echo Gardez cette fenetre ouverte. Ctrl+C arrete RELAY.
echo.
node dist\main.js
set "RESULT=%ERRORLEVEL%"
echo.
echo RELAY est arrete.
pause
exit /b %RESULT%
