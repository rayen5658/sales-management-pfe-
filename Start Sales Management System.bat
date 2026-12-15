@echo off
setlocal
cd /d "%~dp0"

echo ================================================
echo   Sales Management System - starting the app
echo ================================================

rem First run (or after frontend code changes): build the React app so the
rem backend can serve it from a single port. Delete frontend\dist to force it.
if not exist "frontend\dist\index.html" (
  echo First run: building the frontend, this can take a few minutes...
  call npm --prefix frontend install
  call npm --prefix frontend run build
  if errorlevel 1 (
    echo Build failed - see the messages above.
    pause
    exit /b 1
  )
)

start "Sales Management System server" cmd /k npm --prefix backend start

echo Opening the app in your browser ...
timeout /t 3 /nobreak >nul
start "" http://localhost:5000

exit /b 0
