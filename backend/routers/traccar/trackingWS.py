import os
import math
import asyncio
import requests
from datetime import datetime, timezone, timedelta
from typing import Dict, List, Optional, Any
from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from connections.database import get_db, SessionLocal
from routers.traccar.serviceTraccar import (
    obtener_posiciones_traccar_local,
    registrar_dispositivo_en_traccar,
)

router = APIRouter(tags=["Tracking Tiempo Real & WebSockets"])

COLOMBIA_TZ = timezone(timedelta(hours=-5))
_TRACKING_SCHEMA_READY = False


def ensure_tracking_schema(db: Session) -> None:
    """Crea la tabla viaje_posiciones de forma idempotente en MariaDB."""
    global _TRACKING_SCHEMA_READY
    if _TRACKING_SCHEMA_READY:
        return

    db.execute(text("""
        CREATE TABLE IF NOT EXISTS viaje_posiciones (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            viaje_id INT NOT NULL,
            lat DOUBLE NOT NULL,
            lng DOUBLE NOT NULL,
            rumbo DOUBLE NOT NULL DEFAULT 0,
            velocidad DOUBLE NOT NULL DEFAULT 0,
            registrado_en DATETIME NOT NULL,
            INDEX idx_viaje_pos_viaje_fecha (viaje_id, registrado_en)
        )
    """))
    db.commit()
    _TRACKING_SCHEMA_READY = True


def normalizar_timestamp_colombia(raw_ts: Optional[str]) -> datetime:
    """Convierte timestamps ISO UTC de Traccar a hora local de Colombia (UTC-5)."""
    if raw_ts:
        try:
            iso = str(raw_ts).replace("Z", "+00:00")
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(COLOMBIA_TZ).replace(tzinfo=None)
        except ValueError:
            pass
    return datetime.now(COLOMBIA_TZ).replace(tzinfo=None)


def _distancia_metros_haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


class TrackingConnectionManager:
    """Administra conexiones WebSocket por viaje_id en solicitudes_viaje."""

    def __init__(self) -> None:
        self.salas: Dict[int, List[WebSocket]] = {}

    def tiene_suscriptores(self) -> bool:
        return any(len(conns) > 0 for conns in self.salas.values())

    def viajes_activos_suscritos(self) -> List[int]:
        return [vid for vid, conns in self.salas.items() if conns]

    async def connect(self, viaje_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        self.salas.setdefault(viaje_id, []).append(websocket)

    def disconnect(self, viaje_id: int, websocket: WebSocket) -> None:
        conns = self.salas.get(viaje_id, [])
        if websocket in conns:
            conns.remove(websocket)
        if not conns and viaje_id in self.salas:
            del self.salas[viaje_id]

    async def broadcast(self, viaje_id: int, message: Dict[str, Any]) -> None:
        conns = list(self.salas.get(viaje_id, []))
        for ws in conns:
            try:
                await ws.send_json(message)
            except Exception:
                self.disconnect(viaje_id, ws)

    async def broadcast_trip_finished(self, viaje_id: int, estado: str = "FINALIZADO") -> None:
        await self.broadcast(viaje_id, {"type": "TRIP_FINISHED", "estado": estado})


manager = TrackingConnectionManager()


class PosicionTraccarIn(BaseModel):
    uniqueId: Optional[str] = None
    deviceId: Optional[Any] = None
    identificador: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    speed: Optional[float] = 0.0
    course: Optional[float] = 0.0
    accuracy: Optional[float] = 0.0
    fixTime: Optional[str] = None
    deviceTime: Optional[str] = None
    # Soporte para formato webhook/forward de Traccar ({ position: {...}, device: {...} })
    position: Optional[Dict[str, Any]] = None
    device: Optional[Dict[str, Any]] = None


def procesar_y_guardar_posicion(
    db: Session,
    identificadores: List[str],
    lat: float,
    lng: float,
    course: float = 0.0,
    speed: float = 0.0,
    accuracy: float = 0.0,
    raw_time: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Filtra saltos GPS, busca el viaje activo en solicitudes_viaje por taxista,
    guarda la coordenada en viaje_posiciones y retorna el payload para WebSocket.
    """
    ensure_tracking_schema(db)

    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    if accuracy and accuracy > 120:
        return None
    if speed and speed > 130:
        return None

    candidatos = [str(c).strip().upper() for c in identificadores if c is not None and str(c).strip()]
    if not candidatos:
        return None

    placeholders = ", ".join(f":id_{i}" for i in range(len(candidatos)))
    params = {f"id_{i}": val for i, val in enumerate(candidatos)}

    viaje = db.execute(
        text(f"""
            SELECT v.id AS viaje_id, v.estado, t.usuario_id AS taxista_id
            FROM solicitudes_viaje v
            INNER JOIN taxistas t ON v.taxista_id = t.usuario_id
            WHERE v.estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
              AND (
                UPPER(COALESCE(t.traccar_device_id, '')) IN ({placeholders})
                OR UPPER(COALESCE(t.placa, '')) IN ({placeholders})
                OR CAST(t.usuario_id AS CHAR) IN ({placeholders})
              )
            ORDER BY v.id DESC
            LIMIT 1
        """),
        params,
    ).mappings().first()

    if not viaje:
        # Si no hay viaje activo, aún actualizamos la ubicación del taxista libre (sin llenar viaje_posiciones)
        taxista_libre = db.execute(
            text(f"""
                SELECT usuario_id
                FROM taxistas
                WHERE UPPER(COALESCE(traccar_device_id, '')) IN ({placeholders})
                   OR UPPER(COALESCE(placa, '')) IN ({placeholders})
                   OR CAST(usuario_id AS CHAR) IN ({placeholders})
                LIMIT 1
            """),
            params,
        ).mappings().first()
        if taxista_libre:
            db.execute(
                text("""
                    UPDATE taxistas
                    SET ultima_ubicacion = ST_GeomFromText(:punto, 4326),
                        actualizado_en = CURRENT_TIMESTAMP
                    WHERE usuario_id = :tid
                """),
                {"punto": f"POINT({lng} {lat})", "tid": taxista_libre["usuario_id"]},
            )
            db.commit()
        return None

    viaje_id = viaje["viaje_id"]
    registrado_en = normalizar_timestamp_colombia(raw_time)

    # Evitar duplicar exactamente el mismo timestamp o saltos irreales
    ultimo = db.execute(
        text("""
            SELECT lat, lng, registrado_en
            FROM viaje_posiciones
            WHERE viaje_id = :vid
            ORDER BY id DESC
            LIMIT 1
        """),
        {"vid": viaje_id},
    ).mappings().first()

    if ultimo:
        dt_diff = abs((registrado_en - ultimo["registrado_en"]).total_seconds())
        dist = _distancia_metros_haversine(ultimo["lat"], ultimo["lng"], lat, lng)
        if dt_diff < 1 and dist < 2:
            return None
        if dt_diff <= 5 and dist > 2500:
            # Rebote GPS imposible (> 2.5 km en <= 5s)
            return None

    db.execute(
        text("""
            INSERT INTO viaje_posiciones (viaje_id, lat, lng, rumbo, velocidad, registrado_en)
            VALUES (:vid, :lat, :lng, :rumbo, :vel, :reg)
        """),
        {
            "vid": viaje_id,
            "lat": lat,
            "lng": lng,
            "rumbo": float(course or 0.0),
            "vel": float(speed or 0.0),
            "reg": registrado_en,
        },
    )

    # Sincronizar última ubicación espacial en tabla taxistas
    db.execute(
        text("""
            UPDATE taxistas
            SET ultima_ubicacion = ST_GeomFromText(:punto, 4326),
                actualizado_en = CURRENT_TIMESTAMP
            WHERE usuario_id = :tid
        """),
        {"punto": f"POINT({lng} {lat})", "tid": viaje["taxista_id"]},
    )
    db.commit()

    return {
        "type": "POSITION",
        "viaje_id": viaje_id,
        "lat": float(lat),
        "lng": float(lng),
        "course": float(course or 0.0),
        "speed": float(speed or 0.0),
        "timestamp": registrado_en.isoformat(),
    }


def _reenviar_a_traccar_osmand(
    unique_id: Optional[str],
    lat: float,
    lng: float,
    speed: float = 0.0,
    course: float = 0.0,
) -> None:
    """Reenvía de forma no bloqueante el GPS real del navegador hacia Traccar (OsmAnd 5055)."""
    if not unique_id:
        return
    osmand_url = os.getenv("TRACCAR_OSMAND_URL", "http://localhost:5055").strip().rstrip("/")
    if not osmand_url:
        return
    uid = str(unique_id).strip()
    params = {
        "id": uid,
        "lat": lat,
        "lon": lng,
        "speed": speed,
        "bearing": course,
    }
    try:
        resp = requests.get(osmand_url, params=params, timeout=3.0)
        if resp.status_code == 400:
            # Si el dispositivo aún no existe en Traccar, lo registramos y reintentamos
            if registrar_dispositivo_en_traccar(uid, uid):
                requests.get(osmand_url, params=params, timeout=3.0)
    except requests.RequestException:
        pass


@router.post("/api/tracking/posicion")
async def recibir_posicion_tracking(
    datos: PosicionTraccarIn,
    db: Session = Depends(get_db),
):
    """
    Endpoint receptor (Webhook de Traccar o emisor adaptativo del navegador del taxista)
    que registra la posición en viaje_posiciones, actualiza Traccar 5055 si viene del navegador
    y la retransmite por WebSocket.
    """
    pos_obj = datos.position or {}
    dev_obj = datos.device or {}

    lat = datos.latitude if datos.latitude is not None else (datos.lat if datos.lat is not None else pos_obj.get("latitude"))
    lng = datos.longitude if datos.longitude is not None else (datos.lng if datos.lng is not None else pos_obj.get("longitude"))
    if lat is None or lng is None:
        return {"ok": False, "motivo": "Coordenadas faltantes."}

    speed_val = float(datos.speed or pos_obj.get("speed") or 0.0)
    course_val = float(datos.course or pos_obj.get("course") or 0.0)

    # Si viene del navegador del taxista (no del webhook de Traccar), sincronizar hacia Traccar 5055 en background
    if not datos.position and (datos.uniqueId or datos.identificador):
        asyncio.create_task(
            asyncio.to_thread(
                _reenviar_a_traccar_osmand,
                datos.uniqueId or datos.identificador,
                float(lat),
                float(lng),
                speed_val,
                course_val,
            )
        )

    evento = procesar_y_guardar_posicion(
        db=db,
        identificadores=[
            datos.uniqueId,
            datos.identificador,
            datos.deviceId,
            dev_obj.get("uniqueId"),
            dev_obj.get("name"),
            pos_obj.get("deviceId"),
        ],
        lat=float(lat),
        lng=float(lng),
        course=course_val,
        speed=speed_val,
        accuracy=float(datos.accuracy or pos_obj.get("accuracy") or 0.0),
        raw_time=datos.fixTime or datos.deviceTime or pos_obj.get("fixTime") or pos_obj.get("deviceTime"),
    )
    if evento:
        await manager.broadcast(evento["viaje_id"], evento)
        return {"ok": True, "emitido": True, "viaje_id": evento["viaje_id"]}
    return {"ok": True, "emitido": False}


@router.websocket("/ws/viajes/{viaje_id}")
async def websocket_viaje_tracking(
    websocket: WebSocket,
    viaje_id: int,
    desde: Optional[str] = Query(default=None),
):
    """
    WebSocket en tiempo real para seguir un viaje de solicitudes_viaje:
    1. Envía el historial acumulado de viaje_posiciones (o desde el último timestamp).
    2. Reenvía nuevas coordenadas en vivo hasta que el viaje sea FINALIZADO/CANCELADO.
    """
    await manager.connect(viaje_id, websocket)
    db = SessionLocal()
    try:
        ensure_tracking_schema(db)
        estado_row = db.execute(
            text("SELECT estado FROM solicitudes_viaje WHERE id = :vid"),
            {"vid": viaje_id},
        ).mappings().first()

        if not estado_row:
            await websocket.send_json({"type": "TRIP_FINISHED", "estado": "NO_ENCONTRADO"})
            await websocket.close()
            return

        if desde:
            rows = db.execute(
                text("""
                    SELECT lat, lng, rumbo, velocidad, registrado_en
                    FROM viaje_posiciones
                    WHERE viaje_id = :vid AND registrado_en > :desde
                    ORDER BY registrado_en ASC
                """),
                {"vid": viaje_id, "desde": desde},
            ).mappings().all()
        else:
            rows = db.execute(
                text("""
                    SELECT lat, lng, rumbo, velocidad, registrado_en
                    FROM viaje_posiciones
                    WHERE viaje_id = :vid
                    ORDER BY registrado_en ASC
                """),
                {"vid": viaje_id},
            ).mappings().all()

        historial = [
            {
                "lat": float(r["lat"]),
                "lng": float(r["lng"]),
                "course": float(r["rumbo"] or 0.0),
                "speed": float(r["velocidad"] or 0.0),
                "timestamp": r["registrado_en"].isoformat() if r["registrado_en"] else None,
            }
            for r in rows
        ]
        await websocket.send_json({"type": "HISTORY", "positions": historial})

        if estado_row["estado"] in ("FINALIZADO", "CANCELADO"):
            await websocket.send_json({"type": "TRIP_FINISHED", "estado": estado_row["estado"]})
            await websocket.close()
            return

        while True:
            # Mantiene la conexión abierta y responde pings del cliente
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        db.close()
        manager.disconnect(viaje_id, websocket)


async def traccar_ws_bridge_loop() -> None:
    """
    Puente ligero en segundo plano: cuando hay clientes conectados por WebSocket,
    sincroniza posiciones desde Traccar cada 3s hacia viaje_posiciones y WebSockets.
    """
    while True:
        try:
            if manager.tiene_suscriptores():
                posiciones = await asyncio.to_thread(obtener_posiciones_traccar_local)
                if posiciones:
                    db = SessionLocal()
                    try:
                        for pos in posiciones:
                            lat = pos.get("latitude")
                            lng = pos.get("longitude")
                            if lat is None or lng is None:
                                continue
                            evento = procesar_y_guardar_posicion(
                                db=db,
                                identificadores=[
                                    pos.get("uniqueId"),
                                    pos.get("deviceName"),
                                    pos.get("identificador"),
                                    pos.get("deviceId"),
                                ],
                                lat=float(lat),
                                lng=float(lng),
                                course=float(pos.get("course") or 0.0),
                                speed=float(pos.get("speed") or 0.0),
                                accuracy=float(pos.get("accuracy") or 0.0),
                                raw_time=pos.get("fixTime") or pos.get("deviceTime"),
                            )
                            if evento:
                                await manager.broadcast(evento["viaje_id"], evento)
                    finally:
                        db.close()
        except Exception as e:
            print(f"⚠️ Error en traccar_ws_bridge_loop: {e}")
        await asyncio.sleep(3)
