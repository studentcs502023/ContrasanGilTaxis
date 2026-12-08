Set-Location $PSScriptRoot

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Iniciando servidor Traccar (Docker)" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

function Test-DockerReady {
    docker info *> $null
    return ($LASTEXITCODE -eq 0)
}

if (-not (Test-DockerReady)) {
    $dockerDesktop = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    if (Test-Path $dockerDesktop) {
        Write-Host "[!] Docker no esta activo. Abriendo Docker Desktop..." -ForegroundColor Yellow
        Start-Process $dockerDesktop
    } else {
        Write-Host "[X] Docker no esta corriendo y no se encontro Docker Desktop." -ForegroundColor Red
        exit 1
    }

    $intentos = 0
    while (-not (Test-DockerReady)) {
        $intentos++
        if ($intentos -gt 30) {
            Write-Host "[X] Tiempo de espera agotado esperando a Docker." -ForegroundColor Red
            exit 1
        }
        Start-Sleep -Seconds 2
    }
}

Write-Host "[+] Levantando contenedor traccar..." -ForegroundColor Green
docker compose up -d traccar
if ($LASTEXITCODE -ne 0) {
    Write-Host "[X] Error al ejecutar 'docker compose up -d traccar'." -ForegroundColor Red
    exit 1
}

Write-Host "[*] Esperando a que http://localhost:8082 responda..." -ForegroundColor Gray
$listo = $false
for ($i = 1; $i -le 15; $i++) {
    try {
        $resp = Invoke-WebRequest -Uri "http://localhost:8082" -UseBasicParsing -TimeoutSec 2
        if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400) {
            $listo = $true
            break
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

Write-Host ""
docker ps --filter "name=traccar" --format "table {{.Names}}`t{{.Status}}`t{{.Ports}}"
Write-Host ""

if ($listo) {
    Write-Host "[OK] Traccar esta listo en http://localhost:8082 (Puerto GPS: 5055)" -ForegroundColor Green
} else {
    Write-Host "[!] El contenedor arranco, pero http://localhost:8082 aun esta terminando de inicializar." -ForegroundColor Yellow
}
