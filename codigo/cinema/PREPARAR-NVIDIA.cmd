@echo off
setlocal
set "BOT=%USERPROFILE%\Documents\Cuatro Peso Bot"
if exist "%~dp0..\..\Bot-Privado\index.js" set "BOT=%~dp0..\..\Bot-Privado"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%BOT%\node.exe" set "NODE=%BOT%\node.exe"
if "%~1"=="" goto missing
if not exist "%BOT%\cine\" goto missing
set "SOURCE=%~f1"
cd /d "%BOT%" || exit /b 1
"%NODE%" "%~dp0preparar.cjs" nvidia "%SOURCE%" multi
pause
exit /b
:missing
echo Arrastra el video a este CMD. Debe existir la carpeta del bot con Cinema.
pause
