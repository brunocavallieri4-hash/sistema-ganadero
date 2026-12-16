@echo off
chcp 65001 >nul
title Cambiar clave
cd /d "%~dp0"
node clave.js
pause
