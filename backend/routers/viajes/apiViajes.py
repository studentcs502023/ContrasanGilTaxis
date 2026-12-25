from typing import List, Optional
from fastapi import APIRouter, Depends, Path, Query
from starlette import status
from sqlalchemy.orm import Session
from sqlalchemy import text

from connections.database import get_db
from routers.auth import serviceAuth
from routers.auth.roleChecker import RoleChecker
from routers.viajes import serviceViajes, models
from routers.traccar import trackingWS

# Definición de permisos de rol
permitir_cliente = RoleChecker(["CLIENTE", "PASAJERO", "ADMIN"])
permitir_taxista = RoleChecker(["TAXISTA", "CONDUCTOR", "ADMIN"])
permitir_secretaria = RoleChecker(["SECRETARIA", "ADMIN"])
permitir_ambos = RoleChecker(["CLIENTE", "PASAJERO", "TAXISTA", "CONDUCTOR", "SECRETARIA", "ADMIN"])

router = APIRouter(
    prefix="/api/viajes",
    tags=["Solicitudes de Viaje"],
)


@router.post(
    "/solicitar",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Crear solicitud de carrera (Solo Cliente)",
)
def post_solicitar_viaje(
    datos: models.ViajeCreate,
    current_user: dict = Depends(permitir_cliente),
    db: Session = Depends(get_db),
):
    """
    Permite al pasajero en sesión solicitar un servicio registrando sus coordenadas GPS.
    """
    return serviceViajes.crearSolicitud(
        db=db, 
        pasajero_id=current_user["id"], 
        datos=datos
    )


@router.get(
    "/pendientes", 
    response_model=List[models.ViajeResponse],
    status_code=status.HTTP_200_OK,
    summary="Listar carreras pendientes cercanas (Solo Taxista)"
)
def listar_carreras_pendientes(
    latitud: float = Query(..., description="Latitud GPS actual del taxista"),
    longitud: float = Query(..., description="Longitud GPS actual del taxista"),
    radio_metros: int = Query(500, description="Radio de búsqueda en metros", gt=0),
    current_user: dict = Depends(permitir_taxista),
    db: Session = Depends(get_db),
):
    return serviceViajes.getSolicitudesPendientesCercanas(
        db=db,
        taxista_usuario_id=current_user["id"],
        latitud=latitud,
        longitud=longitud,
        radio_metros=radio_metros
    )

# routers/viajes/apiViajes.py

@router.get("/radar", response_model=List[models.ViajeResponse])
def get_solicitudes_radar(
    lat: float = Query(..., description="Latitud GPS del taxista"),
    lon: float = Query(..., description="Longitud GPS del taxista"),
    radio: float = Query(500.0, description="Radio de cobertura en metros"),
    db: Session = Depends(get_db),
    current_user: dict = Depends(serviceAuth.get_current_user) # 👈 Obtiene el taxista logueado
):
    """
    Obtiene las solicitudes de viaje activas a X metros del taxista.
    """
    # Pasar current_user["id"] como el argumento taxista_usuario_id
    return serviceViajes.obtener_solicitudes_en_radar(
        db=db,
        taxista_usuario_id=current_user["id"],  # 👈 ¡AQUÍ ESTABA EL ARGUMENTO FALTANTE!
        latitud_taxista=lat,
        longitud_taxista=lon,
        radio_metros=radio
    )


@router.get(
    "/mi-viaje-activo", 
    response_model=Optional[models.ViajeResponse],
    status_code=status.HTTP_200_OK,
    summary="Obtener el viaje activo del pasajero en sesión"
)
def obtener_viaje_activo_usuario(
    current_user: dict = Depends(permitir_cliente),
    db: Session = Depends(get_db)
):
    """
    Retorna el viaje activo del pasajero (SOLICITADO, ACEPTADO, EN_CAMINO, EN_CURSO).
    Si no tiene ninguno activo, retorna null.
    """
    sql = text("""
        SELECT id FROM solicitudes_viaje 
        WHERE pasajero_id = :pasajero_id 
          AND estado IN ('SOLICITADO', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
        ORDER BY id DESC LIMIT 1
    """)
    viaje = db.execute(sql, {"pasajero_id": current_user["id"]}).first()
    
    if not viaje:
        return None
        
    return serviceViajes.getViajeById(db, viaje.id)


@router.get(
    "/mi-carrera-activa",
    response_model=Optional[models.ViajeResponse],
    status_code=status.HTTP_200_OK,
    summary="Obtener la carrera activa del taxista en sesión",
)
def obtener_carrera_activa_taxista(
    current_user: dict = Depends(permitir_taxista),
    db: Session = Depends(get_db),
):
    sql = text("""
        SELECT id FROM solicitudes_viaje
        WHERE taxista_id = :taxista_id
          AND estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
        ORDER BY id DESC LIMIT 1
    """)
    viaje = db.execute(sql, {"taxista_id": current_user["id"]}).first()
    if not viaje:
        return None
    return serviceViajes.getViajeById(db, viaje.id)


@router.patch(
    "/{viaje_id}/aceptar",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_200_OK,
    summary="Aceptar un viaje disponible (Solo Taxista)",
)
def patch_aceptar_viaje(
    viaje_id: int = Path(..., description="ID del viaje a aceptar", gt=0),
    current_user: dict = Depends(permitir_taxista),
    db: Session = Depends(get_db),
):
    """
    Asigna la carrera al taxista que presiona el botón de aceptar.
    """
    return serviceViajes.aceptarViaje(
        db=db, 
        viaje_id=viaje_id, 
        usuario_taxista_id=current_user["id"]
    )


@router.get(
    "/secretaria/resumen",
    status_code=status.HTTP_200_OK,
    summary="Panel de despacho para Secretaría: solicitudes pendientes, en curso y domiciliarios",
)
def get_resumen_secretaria(
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.getPanelSecretaria(db=db)


@router.patch(
    "/{viaje_id}/asignar",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_200_OK,
    summary="Asignar manualmente un servicio a un domiciliario (Secretaría / Admin)",
)
def patch_asignar_viaje_secretaria(
    datos: models.AsignarDomiciliarioRequest,
    viaje_id: int = Path(..., description="ID del servicio a asignar", gt=0),
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.asignarViajeSecretaria(
        db=db,
        viaje_id=viaje_id,
        taxista_usuario_id=datos.taxista_usuario_id,
    )


@router.post(
    "/secretaria/servicio-base",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Crear y asignar un Servicio Base manual a un domiciliario (Secretaría / Admin)",
)
def post_servicio_base_secretaria(
    datos: models.ServicioBaseCreate,
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.crearYAsignarServicioBase(
        db=db,
        secretaria_id=current_user["id"],
        descripcion=datos.descripcion,
        taxista_usuario_id=datos.taxista_usuario_id,
    )


@router.get(
    "/secretaria/recurrentes",
    status_code=status.HTTP_200_OK,
    summary="Listar servicios recurrentes programados (Secretaría / Admin)",
)
def get_servicios_recurrentes(
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.listarServiciosRecurrentes(db=db)


@router.post(
    "/secretaria/recurrentes",
    status_code=status.HTTP_201_CREATED,
    summary="Registrar un nuevo servicio recurrente (Secretaría / Admin)",
)
def post_servicio_recurrente(
    datos: models.ServicioRecurrenteCreate,
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.crearServicioRecurrente(
        db=db,
        secretaria_id=current_user["id"],
        datos=datos,
    )


@router.delete(
    "/secretaria/recurrentes/{recurrente_id}",
    status_code=status.HTTP_200_OK,
    summary="Eliminar un servicio recurrente (Secretaría / Admin)",
)
def delete_servicio_recurrente(
    recurrente_id: int = Path(..., gt=0),
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.eliminarServicioRecurrente(db=db, recurrente_id=recurrente_id)


@router.post(
    "/secretaria/recurrentes/{recurrente_id}/asignar",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Disparar y asignar un servicio recurrente a un domiciliario",
)
def post_asignar_servicio_recurrente(
    datos: models.ServicioRecurrenteAsignar,
    recurrente_id: int = Path(..., gt=0),
    current_user: dict = Depends(permitir_secretaria),
    db: Session = Depends(get_db),
):
    return serviceViajes.asignarServicioRecurrente(
        db=db,
        recurrente_id=recurrente_id,
        secretaria_id=current_user["id"],
        taxista_usuario_id=datos.taxista_usuario_id,
    )


@router.patch(
    "/{viaje_id}/estado",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_200_OK,
    summary="Actualizar estado del viaje",
)
async def patch_cambiar_estado(
    datos: models.ViajeEstadoUpdate,
    viaje_id: int = Path(..., description="ID del viaje", gt=0),
    current_user: dict = Depends(permitir_ambos),
    db: Session = Depends(get_db),
):
    """
    Permite cambiar el estado de la carrera (EN_CAMINO, EN_CURSO, FINALIZADO, CANCELADO).
    """
    viaje = serviceViajes.cambiarEstadoViaje(db=db, viaje_id=viaje_id, nuevo_estado=datos.estado)
    if datos.estado in (models.EstadoViaje.FINALIZADO, models.EstadoViaje.CANCELADO):
        await trackingWS.manager.broadcast_trip_finished(viaje_id, datos.estado.value)
    return viaje


@router.get(
    "/{viaje_id}",
    response_model=models.ViajeResponse,
    status_code=status.HTTP_200_OK,
    summary="Obtener detalles de un viaje por ID",
)
def get_viaje_by_id(
    viaje_id: int = Path(..., description="ID del viaje", gt=0),
    current_user: dict = Depends(permitir_ambos),
    db: Session = Depends(get_db),
):
    """
    Retorna los datos detallados de una carrera específica.
    """
    return serviceViajes.getViajeById(db=db, viaje_id=viaje_id)