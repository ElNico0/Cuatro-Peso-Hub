@echo off
setlocal
cd /d "%~dp0"
where go >nul 2>nul
if errorlevel 1 (
  echo Instala Go 1.26 o posterior y vuelve a abrir este archivo.
  pause
  exit /b 1
)
set "GOOS=windows"
set "GOARCH=amd64"
set "CGO_ENABLED=0"
set "GOWORK=off"
go test -buildvcs=false -mod=vendor ./...
if errorlevel 1 goto fallo
go build -buildvcs=false -mod=vendor -trimpath -ldflags="-H=windowsgui -s -w" -o "..\Cuatro Peso Hub.exe" .
if errorlevel 1 goto fallo
echo Compilacion correcta. Abre Cuatro Peso Hub.exe junto a la carpeta apps.
pause
exit /b 0
:fallo
echo No se pudo compilar. Revisa los mensajes y cierra el Hub si sigue abierto.
pause
exit /b 1
