@echo off
cd /d "%~dp0"

set /p DEVICE_ID="Ingresa el ID o placa del taxi (Enter para usar 'taxi1'): "
if "%DEVICE_ID%"=="" set DEVICE_ID=taxi1

if exist "venv\Scripts\python.exe" (
    "venv\Scripts\python.exe" simular_taxi_local.py "%DEVICE_ID%"
) else (
    python simular_taxi_local.py "%DEVICE_ID%"
)

pause
