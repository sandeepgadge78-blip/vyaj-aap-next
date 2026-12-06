@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js is required. & pause & exit /b 1)
echo This AUTH-only test is separate. Enter only approved demo Firebase project configuration.
echo Open http://127.0.0.1:5174/ in Chrome or Edge.
node scripts\serve-local-demo.mjs --cloud-probe
pause
