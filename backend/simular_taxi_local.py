import os
import sys
import time
import requests
from requests.auth import HTTPBasicAuth

# Configuracion de Traccar local (segun docker-compose.yml: 8082 API/Web, 5055 OsmAnd GPS)
TRACCAR_API_URL = os.getenv("TRACCAR_URL", "http://localhost:8082").rstrip("/")
TRACCAR_OSMAND_URL = os.getenv("TRACCAR_OSMAND_URL", "http://localhost:5055").rstrip("/")
TRACCAR_USER = os.getenv("TRACCAR_USER", "admin")
TRACCAR_PASS = os.getenv("TRACCAR_PASS", "admin")

# Puedes pasar el ID/placa como primer argumento: python simular_taxi_local.py ABC123
DEVICE_ID = sys.argv[1] if len(sys.argv) > 1 else "taxi1"
INTERVALO_SEGUNDOS = 3

# Ruta simulada en San Gil (ida y vuelta para mantener movimiento continuo)
RUTA_SAN_GIL = [
    {"lat": 6.5535, "lon": -73.1345},
    {"lat": 6.5540, "lon": -73.1350},
    {"lat": 6.5545, "lon": -73.1355},
    {"lat": 6.5550, "lon": -73.1358},
    {"lat": 6.5552, "lon": -73.1360},  # Parque Principal
    {"lat": 6.5558, "lon": -73.1365},
    {"lat": 6.5565, "lon": -73.1370},
]


def asegurar_dispositivo_registrado(unique_id: str) -> None:
    """Verifica si el dispositivo existe en Traccar local y lo registra si falta."""
    auth = HTTPBasicAuth(TRACCAR_USER, TRACCAR_PASS)
    headers = {"Accept": "application/json"}

    try:
        resp = requests.get(f"{TRACCAR_API_URL}/api/devices", headers=headers, auth=auth, timeout=4)
        if resp.status_code == 200:
            devices = resp.json()
            existe = any(
                str(d.get("uniqueId", "")).lower() == unique_id.lower()
                for d in devices
            )
            if existe:
                print(f"[OK] Dispositivo '{unique_id}' ya existe en Traccar.")
                return

            crear = requests.post(
                f"{TRACCAR_API_URL}/api/devices",
                json={"name": unique_id, "uniqueId": unique_id},
                headers=headers,
                auth=auth,
                timeout=4,
            )
            if crear.status_code in (200, 201):
                print(f"[+] Dispositivo '{unique_id}' registrado automaticamente en Traccar.")
            else:
                print(f"[!] No se pudo registrar '{unique_id}' (HTTP {crear.status_code}): {crear.text}")
        else:
            print(f"[!] Traccar API respondio HTTP {resp.status_code} al consultar /api/devices.")
    except requests.exceptions.RequestException as e:
        print(f"[!] No se pudo conectar a {TRACCAR_API_URL} para verificar el dispositivo: {e}")


def main() -> None:
    print("==================================================")
    print(f"  Simulador GPS Local para Traccar ({DEVICE_ID})")
    print(f"  API Traccar:    {TRACCAR_API_URL}")
    print(f"  Puerto GPS:     {TRACCAR_OSMAND_URL}")
    print("  Presiona Ctrl+C para detener.")
    print("==================================================")

    asegurar_dispositivo_registrado(DEVICE_ID)

    ruta_completa = RUTA_SAN_GIL + list(reversed(RUTA_SAN_GIL[1:-1]))
    paso = 0

    try:
        while True:
            punto = ruta_completa[paso % len(ruta_completa)]
            params = {
                "id": DEVICE_ID,
                "lat": punto["lat"],
                "lon": punto["lon"],
                "speed": 25,
            }

            try:
                resp = requests.get(TRACCAR_OSMAND_URL, params=params, timeout=5)
                if resp.status_code == 200:
                    print(f"[{paso + 1}] Ubicacion enviada ({DEVICE_ID}): lat={punto['lat']}, lon={punto['lon']}")
                else:
                    print(f"[{paso + 1}] Traccar respondio HTTP {resp.status_code}: {resp.text}")
            except requests.exceptions.RequestException as e:
                print(f"[{paso + 1}] Error enviando GPS a {TRACCAR_OSMAND_URL}: {e}")

            paso += 1
            time.sleep(INTERVALO_SEGUNDOS)
    except KeyboardInterrupt:
        print("\nSimulacion detenida.")


if __name__ == "__main__":
    main()
