@echo off
title SnapPDF - keep this window open
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo SnapPDF needs Node.js. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)
if not exist node_modules call npm install
node server.js --open
pause
