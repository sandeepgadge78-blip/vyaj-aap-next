@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js is required. & pause & exit /b 1)
echo Synthetic test workspace only. Do not enter real customer data.
echo Open http://localhost:5173/?secure=1 in Chrome or Edge.
node scripts\serve-local-demo.mjs
pause
