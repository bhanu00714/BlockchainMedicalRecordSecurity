@echo off
title MedChain AI - Starting Development Server
cd /d "%~dp0"

echo ============================================================
echo   MedChain AI - Blockchain Medical Records & AI/ML Analysis
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js LTS from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo [1/3] Installing project dependencies... Please wait.
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b 1
    )
) else (
    echo [1/3] Dependencies already installed.
)

echo [2/3] Launching MedChain AI in your default browser...
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:5173"

echo [3/3] Starting Vite development server at http://localhost:5173
echo       Keep this window open while using the website.
echo.
call npm run dev -- --port 5173
pause
