@echo off
setlocal EnableExtensions
set "APPROOT=%LOCALAPPDATA%\RELAY\app"
set "BRANCH=arena/ba6dcfb3-relay-ts"
set "REPO=https://github.com/Boitier13/relay-ts.git"
set "SERVER_HOST=127.0.0.1"
title RELAY - Demarrage

echo ========================================
echo   RELAY - TikTok vers YouTube
echo ========================================
echo.
where node >nul 2>&1
if errorlevel 1 goto missingnode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 goto missingnode
where git >nul 2>&1
if errorlevel 1 goto missinggit
where ffmpeg >nul 2>&1
if errorlevel 1 goto missingffmpeg
where yt-dlp >nul 2>&1
if errorlevel 1 goto missingytdlp

if exist "%APPROOT%\.git" goto appready
if exist "%APPROOT%" goto existingdir
if not exist "%LOCALAPPDATA%\RELAY" mkdir "%LOCALAPPDATA%\RELAY"
echo Premier lancement : telechargement de RELAY depuis GitHub...
git clone --branch "%BRANCH%" "%REPO%" "%APPROOT%"
if errorlevel 1 goto installerror

:appready
cd /d "%APPROOT%"
if exist "dist\main.js" goto start
if not exist "scripts\update-windows.mjs" goto installerror
echo Premier lancement : installation des dependances et compilation...
node "scripts\update-windows.mjs"
if errorlevel 1 goto installerror

:start
echo.
echo RELAY demarre. Ouvrez http://127.0.0.1:3000 dans votre navigateur.
echo Gardez cette fenetre ouverte. Ctrl+C arrete le programme.
echo.
node dist\main.js
set "RESULT=%ERRORLEVEL%"
echo.
echo RELAY est arrete.
pause
exit /b %RESULT%

:missingnode
echo [ERREUR] Node.js 22 ou plus recent est requis et doit etre dans le PATH.
goto error
:missinggit
echo [ERREUR] Git pour Windows est necessaire pour le premier lancement et les mises a jour.
goto error
:missingffmpeg
echo [ERREUR] FFmpeg est introuvable dans le PATH.
goto error
:missingytdlp
echo [ERREUR] yt-dlp est introuvable dans le PATH.
goto error
:existingdir
echo [ERREUR] Le dossier "%APPROOT%" existe mais n'est pas un clone Git.
echo Il n'a pas ete modifie. Demandez de l'aide avant de supprimer quoi que ce soit.
goto error
:installerror
echo [ERREUR] Installation ou compilation impossible. Consultez les messages ci-dessus.
echo Les fichiers existants n'ont pas ete volontairement supprimes.
:error
echo.
pause
exit /b 1
