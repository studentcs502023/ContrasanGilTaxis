@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ==========================================
echo   Iniciando servidor Traccar (Docker)
echo ==========================================

docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo [!] Docker no esta en ejecucion. Intentando abrir Docker Desktop...
    if exist "C:\Program Files\Docker\Docker\Docker Desktop.exe" (
        start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    ) else (
        echo [X] No se encontro Docker Desktop. Abre Docker manualmente e intenta de nuevo.
        pause
        exit /b 1
    )

    set /a intentos=0
    :esperar_docker
    set /a intentos+=1
    if !intentos! gtr 30 (
        echo [X] Docker tardo demasiado en iniciar. Verifica Docker Desktop.
        pause
        exit /b 1
    )
    timeout /t 2 /nobreak >nul
    docker info >nul 2>&1
    if %errorlevel% neq 0 goto esperar_docker
)

echo [+] Levantando contenedor traccar...
docker compose up -d traccar
if %errorlevel% neq 0 (
    echo [X] Error al iniciar Traccar con docker compose.
    pause
    exit /b 1
)

echo.
docker ps --filter "name=traccar" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
echo.
echo [OK] Traccar iniciado.
echo      Panel/API: http://localhost:8082
echo      Puerto GPS (OsmAnd): 5055
pause
