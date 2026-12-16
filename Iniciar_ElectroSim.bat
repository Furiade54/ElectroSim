@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Instala Node.js 24 LTS antes de iniciar ElectroSim.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instalando dependencias del proyecto...
  call npm ci
  if errorlevel 1 (
    echo No se pudieron instalar las dependencias.
    pause
    exit /b 1
  )
)
echo PC: http://localhost:52566
echo Celular: http://IP-del-PC:52566 ^(misma red Wi-Fi^)
echo Para detener, pulsa Ctrl+C.
call npm run dev
pause
