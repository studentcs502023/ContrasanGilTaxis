from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from connections.database import get_db
from routers.traccar.serviceTraccar import (
    obtener_coordenadas_taxista,
    obtener_posiciones_traccar_local as consultar_posiciones_traccar,
)

router = APIRouter(prefix="/api/gps", tags=["GPS & Traccar Local"])


@router.get("/posiciones")
@router.get("/posiciones-locales")
def obtener_posiciones_traccar_local(db: Session = Depends(get_db)):
    posiciones = consultar_posiciones_traccar()
    if posiciones:
        return posiciones

    # Respaldo en BD (Railway) si Traccar no responde desde Render
    rows = db.execute(text("""
        SELECT
            t.usuario_id,
            t.placa,
            t.traccar_device_id,
            t.estado_servicio,
            ST_Y(t.ultima_ubicacion) AS latitude,
            ST_X(t.ultima_ubicacion) AS longitude,
            t.actualizado_en
        FROM taxistas t
        INNER JOIN usuarios u ON t.usuario_id = u.id
        WHERE u.estado_cuenta = 'ACTIVO'
          AND t.ultima_ubicacion IS NOT NULL
    """)).mappings().all()

    return [
        {
            "deviceId": r["usuario_id"],
            "uniqueId": r["traccar_device_id"] or r["placa"],
            "deviceName": r["placa"],
            "deviceStatus": "online" if str(r["estado_servicio"]).upper() == "DISPONIBLE" else "unknown",
            "identificador": r["traccar_device_id"] or r["placa"],
            "latitude": float(r["latitude"]),
            "longitude": float(r["longitude"]),
            "speed": 0.0,
            "fuente": "bd",
        }
        for r in rows
        if r["latitude"] is not None and r["longitude"] is not None
    ]


@router.get("/posicion/{unique_id}")
def obtener_posicion_un_taxi(unique_id: str, db: Session = Depends(get_db)):
    """
    Retorna la posición GPS actual de un taxi desde Traccar,
    con respaldo automático en la tabla taxistas de Railway si Traccar no responde.
    """
    posicion = obtener_coordenadas_taxista(unique_id)
    if posicion:
        return posicion

    target = str(unique_id).strip().upper()
    row = db.execute(
        text("""
            SELECT
                t.placa,
                ST_Y(t.ultima_ubicacion) AS latitud,
                ST_X(t.ultima_ubicacion) AS longitud,
                t.actualizado_en
            FROM taxistas t
            WHERE UPPER(t.placa) = :target
               OR UPPER(COALESCE(t.traccar_device_id, '')) = :target
               OR CAST(t.usuario_id AS CHAR) = :target
            LIMIT 1
        """),
        {"target": target},
    ).mappings().first()

    if row and row["latitud"] is not None and row["longitud"] is not None:
        return {
            "placa": row["placa"] or target,
            "latitud": float(row["latitud"]),
            "longitud": float(row["longitud"]),
            "velocidad": 0.0,
            "ultima_actualizacion": row["actualizado_en"].isoformat() if row["actualizado_en"] else None,
            "fuente": "bd",
        }

    raise HTTPException(
        status_code=404,
        detail=f"No se encontró posición activa para el dispositivo {unique_id}",
    )