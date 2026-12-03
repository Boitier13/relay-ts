@echo off
setlocal EnableExtensions EnableDelayedExpansion
title RELAY - Verification des prerequis

set "FAILED=0"

echo ============================================
echo  RELAY - Verification des prerequis Windows
echo ============================================
echo.

call :check_node
call :check_ffmpeg
call :check_ytdlp

echo.
if "!FAILED!"=="1" (
  echo [RESULTAT] ECHEC : au moins un prerequis manque ou ne fonctionne pas.
) else (
  echo [RESULTAT] OK : Node.js 22+, FFmpeg et yt-dlp sont prets.
)
echo.
pause
exit /b !FAILED!

:check_node
where node >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] Node.js est introuvable dans le PATH.
  set "FAILED=1"
  exit /b
)
set "NODE_VERSION="
for /f "delims=" %%V in ('node --version 2^>^&1') do set "NODE_VERSION=%%V"
if not defined NODE_VERSION (
  echo [ERREUR] Node.js est present, mais sa version est illisible.
  set "FAILED=1"
  exit /b
)
echo [OK] Node.js detecte : !NODE_VERSION!
node -e "const major=Number(process.versions.node.split('.')[0]); process.exit(major >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] Node.js 22 ou superieur est requis.
  set "FAILED=1"
)
exit /b

:check_ffmpeg
where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] FFmpeg est introuvable dans le PATH.
  set "FAILED=1"
  exit /b
)
ffmpeg -version >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] FFmpeg est present, mais ne demarre pas.
  set "FAILED=1"
  exit /b
)
set "FFMPEG_VERSION="
for /f "tokens=3" %%V in ('ffmpeg -version 2^>^&1') do (
  if not defined FFMPEG_VERSION set "FFMPEG_VERSION=%%V"
)
if defined FFMPEG_VERSION (
  echo [OK] FFmpeg detecte : !FFMPEG_VERSION!
) else (
  echo [OK] FFmpeg detecte.
)
exit /b

:check_ytdlp
where yt-dlp >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] yt-dlp est introuvable dans le PATH.
  set "FAILED=1"
  exit /b
)
set "YTDLP_VERSION="
for /f "delims=" %%V in ('call yt-dlp --version 2^>^&1') do set "YTDLP_VERSION=%%V"
if not defined YTDLP_VERSION (
  echo [ERREUR] yt-dlp est present, mais ne demarre pas.
  set "FAILED=1"
  exit /b
)
echo [OK] yt-dlp detecte : !YTDLP_VERSION!
exit /b