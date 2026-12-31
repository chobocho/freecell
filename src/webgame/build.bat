@echo off
setlocal
rem build.bat - makes release\index.html in the repository root (same steps as build.sh).
rem   build.bat          check and pack
rem   build.bat --test   also run the unit tests
cd /d "%~dp0"
set "OUT_DIR=%~dp0..\..\release"
set "TMP_DIR=%TEMP%\freecell_%RANDOM%%RANDOM%"

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js is required: https://nodejs.org
    goto :fail
)
if not exist "node_modules\.bin\esbuild.cmd" (
    echo [setup] Installing build tools
    call npm ci --no-fund --no-audit
    if errorlevel 1 goto :fail
)
mkdir "%TMP_DIR%"

echo [1/3] Type check and dist (tsc)
call node_modules\.bin\tsc.cmd -p tsconfig.json
if errorlevel 1 goto :fail
if "%~1"=="--test" (
    node --test "tests/*.test.mjs"
    if errorlevel 1 goto :fail
)

echo [2/3] Bundling (esbuild)
call node_modules\.bin\esbuild.cmd src\main.ts --bundle --minify --format=iife --target=es2020 --charset=utf8 --legal-comments=none --log-level=warning "--outfile=%TMP_DIR%\game.js"
if errorlevel 1 goto :fail

echo [3/3] Packing into one file
node tools\pack-release.cjs "%TMP_DIR%\game.js" "%TMP_DIR%\index.html" --ascii
if errorlevel 1 goto :fail
if not exist "%OUT_DIR%" mkdir "%OUT_DIR%"
move /y "%TMP_DIR%\index.html" "%OUT_DIR%\index.html" >nul
if errorlevel 1 goto :fail
rmdir /s /q "%TMP_DIR%"
echo Done: release\index.html
if not defined NO_PAUSE pause
exit /b 0

:fail
if exist "%TMP_DIR%" rmdir /s /q "%TMP_DIR%"
echo Build failed.
if not defined NO_PAUSE pause
exit /b 1
