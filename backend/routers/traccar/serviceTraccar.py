import os
import requests
from requests.auth import HTTPBasicAuth
from typing import List, Dict, Any, Optional

# Configuración del servidor Traccar Local
TRACCAR_URL = os.getenv("TRACCAR_URL", "http://localhost:8082").rstrip("/")
TRACCAR_USER = os.getenv("TRACCAR_USER", "admin")
TRACCAR_PASS = os.getenv("TRACCAR_PASS", "admin")
TRACCAR_TOKEN = os.getenv("TRACCAR_TOKEN", None)


def _obtener_cabeceras_y_auth():
    """
    Helper interno para preparar cabeceras y método de autenticación.
    """
    headers = {"Accept": "application/json"}
    auth = None
    
    if TRACCAR_TOKEN:
        headers["Authorization"] = f"Bearer {TRACCAR_TOKEN}"
    else:
        auth = HTTPBasicAuth(TRACCAR_USER, TRACCAR_PASS)
        
    return headers, auth


def _traccar_get(path: str, timeout: float = 8.0) -> Optional[requests.Response]:
    """
    Ejecuta GET contra Traccar; si TRACCAR_TOKEN falla con 401, reintenta con HTTPBasicAuth.
    """
    url = f"{TRACCAR_URL}{path}"
    headers, auth = _obtener_cabeceras_y_auth()
    resp = requests.get(url, headers=headers, auth=auth, timeout=timeout)

    if resp.status_code == 401 and TRACCAR_TOKEN and TRACCAR_USER and TRACCAR_PASS:
        resp = requests.get(
            url,
            headers={"Accept": "application/json"},
            auth=HTTPBasicAuth(TRACCAR_USER, TRACCAR_PASS),
            timeout=timeout,
        )

    return resp


def obtener_posiciones_traccar_local() -> List[Dict[str, Any]]:
    """
    Consulta todas las posiciones GPS activas en tiempo real desde Traccar local
    y las enriquece con uniqueId, deviceName y deviceStatus desde /api/devices.
    """
    try:
        resp_pos = _traccar_get("/api/positions", timeout=8.0)

        if resp_pos is None or resp_pos.status_code != 200:
            status_code = resp_pos.status_code if resp_pos is not None else "sin respuesta"
            text = resp_pos.text if resp_pos is not None else ""
            print(f"⚠️ Error {status_code} al consultar /api/positions en Traccar: {text}")
            return []

        positions = resp_pos.json()
        if not isinstance(positions, list):
            return []

        devices_by_id: Dict[Any, Dict[str, Any]] = {}
        try:
            resp_dev = _traccar_get("/api/devices", timeout=3.0)
            if resp_dev is not None and resp_dev.status_code == 200 and isinstance(resp_dev.json(), list):
                devices_by_id = {d.get("id"): d for d in resp_dev.json() if isinstance(d, dict)}
        except requests.exceptions.RequestException as e:
            print(f"⚠️ No se pudo consultar /api/devices en Traccar: {e}")

        for pos in positions:
            if not isinstance(pos, dict):
                continue
            dev = devices_by_id.get(pos.get("deviceId"), {})
            unique_id = dev.get("uniqueId")
            device_name = dev.get("name")
            pos["uniqueId"] = unique_id
            pos["deviceName"] = device_name
            pos["deviceStatus"] = dev.get("status")
            pos["identificador"] = unique_id or device_name or str(pos.get("deviceId", ""))

        return positions

    except requests.exceptions.RequestException as e:
        print(f"⚠️ Error de conexión con Traccar local: {e}")
        return []


def obtener_coordenadas_taxista(placa: str = "") -> Optional[Dict[str, Any]]:
    target_placa = str(placa).strip().upper()
    if not target_placa:
        return None

    # Forzar autenticación básica directa para evitar fallos de token nulo
    auth = HTTPBasicAuth(TRACCAR_USER, TRACCAR_PASS)
    headers = {"Accept": "application/json"}

    try:
        # 1. Obtener dispositivos con autenticación garantizada
        resp_devices = requests.get(f"{TRACCAR_URL}/api/devices", headers=headers, auth=auth, timeout=8.0)
        if resp_devices.status_code != 200:
            print(f"⚠️ Error 401/Auth en /api/devices: {resp_devices.status_code}")
            return None
        
        devices = resp_devices.json()
        matching_device_id = None

        for d in devices:
            d_name = str(d.get("name", "")).strip().upper()
            d_uniq = str(d.get("uniqueId", "")).strip().upper()
            if d_name == target_placa or d_uniq == target_placa:
                matching_device_id = d.get("id")
                break

        if not matching_device_id:
            return None

        # 2. Consultar posiciones con la misma autenticación
        resp_pos = requests.get(f"{TRACCAR_URL}/api/positions", headers=headers, auth=auth, timeout=8.0)
        if resp_pos.status_code != 200:
            return None
        
        positions = resp_pos.json()
        for pos in positions:
            if isinstance(pos, dict) and pos.get("deviceId") == matching_device_id:
                lat = pos.get("latitude")
                lon = pos.get("longitude")
                if lat is not None and lon is not None:
                    return {
                        "placa": target_placa,
                        "latitud": float(lat),
                        "longitud": float(lon),
                        "velocidad": float(pos.get("speed", 0.0)),
                        "ultima_actualizacion": pos.get("fixTime") or pos.get("serverTime")
                    }

    except Exception as e:
        print(f"⚠️ Excepción en serviceTraccar: {e}")

    return None

def registrar_dispositivo_en_traccar(nombre_taxi: str, id_unico: str) -> Optional[Dict[str, Any]]:
    """
    Registra automáticamente un nuevo taxi en Traccar local para que pueda transmitir.
    """
    endpoint = f"{TRACCAR_URL}/api/devices"
    headers, auth = _obtener_cabeceras_y_auth()
    
    payload = {
        "name": nombre_taxi,
        "uniqueId": id_unico
    }

    try:
        response = requests.post(
            endpoint, 
            json=payload, 
            headers=headers, 
            auth=auth, 
            timeout=4.0
        )

        if response.status_code in [200, 201]:
            return response.json()
        
        print(f"⚠️ No se pudo registrar el dispositivo en Traccar. Status: {response.status_code}")
        return None

    except requests.exceptions.RequestException as e:
        print(f"⚠️ Error al conectar con Traccar para registrar dispositivo: {e}")
        return None