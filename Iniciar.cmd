@echo off
chcp 65001 >nul
title Sistema ganadero
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Falta Node.js. Instalalo desde https://nodejs.org y volve a abrir este archivo.
  pause
  exit /b 1
)
node servidor.js --abrir
pause
