@echo off
setlocal
set "HUB=%~dp0..\.."
set "BOT=%USERPROFILE%\Documents\Cuatro Peso Bot"
if exist "%HUB%\Bot-Privado\index.js" set "BOT=%HUB%\Bot-Privado"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%BOT%\node.exe" set "NODE=%BOT%\node.exe"
if exist "%BOT%\anfitrion.cp" (
 echo Esta copia es portatil. Abre Cuatro Peso Hub y pulsa Desbloquear.
 pause
 exit /b 1
)
if not exist "%BOT%\index.js" goto missing
if not exist "%NODE%" goto missing
cd /d "%BOT%" || exit /b 1
echo Cuatro Peso - Servicio de grupo
echo Cualquier persona con la direccion puede encender el bot y Cinema.
echo Usa una sola instancia. Mantener abierta esta ventana deja el servicio disponible.
"%NODE%" "%~dp0servidor\gestion.cjs" --grupo
pause
exit /b
:missing
echo Falta Node.js o la instalacion privada de Cuatro Peso Bot con Cinema.
pause
exit /b 1
