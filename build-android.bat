@echo off
setlocal
rem build-android.bat - puts the latest web game into the app, builds it and collects the results in output\.
rem   build-android.bat             debug APK
rem   build-android.bat --release   AAB for the store (not signed)
rem   build-android.bat --all       both            (other options: --help)
where node >nul 2>nul
if errorlevel 1 (
    echo Node.js is required: https://nodejs.org
    exit /b 1
)
chcp 65001 >nul
node "%~dp0src\cardgame\build-android.cjs" %*
exit /b %errorlevel%
