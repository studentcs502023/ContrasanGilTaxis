from fastapi import APIRouter, HTTPException
from routers.traccar.serviceTraccar import (
    obtener_coordenadas_taxista,
    obtener_posiciones_traccar_local as consultar_posiciones_traccar,
)

router = APIRouter(prefix="/api/gps", tags=["GPS & Traccar Local"])


@router.get("/posiciones")
@router.get("/posiciones-locales")
def obtener_posiciones_traccar_local():
    return consultar_posiciones_traccar()


@router.get("/posicion/{unique_id}")
def obtener_posicion_un_taxi(unique_id: str):
    """
    Retorna la posición GPS actual de un taxi específico desde Traccar.
    """
    posicion = obtener_coordenadas_taxista(unique_id)
    if not posicion:
        raise HTTPException(
            status_code=404, 
            detail=f"No se encontró posición activa para el dispositivo {unique_id}"
        )
    return posicion