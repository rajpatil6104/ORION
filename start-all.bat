@echo off
REM ORION — double-click this to start all three services in one window.
REM Backend (api) + Python service (ml) + Frontend (web).
REM Press Ctrl+C in this window to stop all three.
cd /d "%~dp0"
npm run dev:all
pause
