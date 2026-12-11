from typing import List
from fastapi import APIRouter, Depends, HTTPException, Path
from starlette import status
from sqlalchemy.orm import Session

from connections.database import get_db
from routers.auth.serviceAuth import get_current_user
from routers.auth.roleChecker import RoleChecker
from routers.suscripciones_vip import serviceSuscripcionesVip, models
from routers.viajes import serviceViajes, models as viaje_models

permitir_admin = RoleChecker(["ADMIN"])
permitir_pasajero = RoleChecker(["CLIENTE", "PASAJERO", "ADMIN"])

router = APIRouter(
    prefix="/api/suscripciones-vip",
    tags=["Suscripciones VIP"],
    dependencies=[Depends(get_current_user)],
)


@router.get(
    "/mi-estado",
    response_model=models.EstadoVipCompletoResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Obtener estado VIP, beneficios, preferencias y rutas guardadas del pasajero",
)
async def get_mi_estado_vip(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.obtener_estado_vip_completo(db, current_user["id"])


@router.post(
    "/iniciar",
    response_model=models.IniciarPagoVipResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(permitir_pasajero)],
    summary="Crear orden PENDING en MariaDB y generar firma SHA-256 para Wompi",
)
async def post_iniciar_pago_vip(
    datos: models.IniciarPagoVipRequest = models.IniciarPagoVipRequest(),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.iniciar_pago_wompi(
        db=db, pasajero_id=current_user["id"], plan_id=datos.plan_id
    )


@router.get(
    "/verificar-pago/{referencia}",
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Verificar estado de pago Wompi por referencia",
)
async def get_verificar_pago_vip(
    referencia: str = Path(..., min_length=5),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.verificar_pago_wompi_por_referencia(
        db=db, pasajero_id=current_user["id"], referencia=referencia
    )


@router.post(
    "/activar-demo",
    response_model=models.SuscripcionVipResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(permitir_pasajero)],
    summary="Activar membresía VIP del pasajero en sesión",
)
async def post_activar_vip_pasajero(
    datos: models.SuscripcionVipActivateSelf,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    payload = models.SuscripcionVipCreate(
        pasajero_id=current_user["id"],
        monto_pagado=19900.0,
        metodo_pago=datos.metodo_pago,
        dias_activados=datos.dias_activados,
    )
    return serviceSuscripcionesVip.registrarSuscripcionVip(
        db=db, datos=payload, admin_id=current_user["id"]
    )


@router.post(
    "/cancelar",
    response_model=models.EstadoVipCompletoResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Programar baja de membresía VIP (solo dentro de los últimos 8 días del período pagado)",
)
async def post_cancelar_vip(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.programar_cancelacion_vip(db, current_user["id"])


@router.put(
    "/preferencias",
    response_model=models.PreferenciasVipSchema,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Guardar preferencias preconfiguradas de viaje VIP",
)
async def put_preferencias_vip(
    prefs: models.PreferenciasVipSchema,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.guardar_preferencias_pasajero(db, current_user["id"], prefs)


@router.get(
    "/rutas",
    response_model=List[models.RutaVipResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Listar rutas express y paradas múltiples guardadas",
)
async def get_rutas_vip(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.listar_rutas_vip(db, current_user["id"])


@router.post(
    "/rutas",
    response_model=models.RutaVipResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(permitir_pasajero)],
    summary="Guardar ruta express (Casa/Trabajo) o ruta con múltiples paradas",
)
async def post_ruta_vip(
    datos: models.RutaVipCreate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.crear_ruta_vip(db, current_user["id"], datos)


@router.delete(
    "/rutas/{ruta_id}",
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Eliminar una ruta VIP guardada",
)
async def delete_ruta_vip(
    ruta_id: int = Path(..., gt=0),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.eliminar_ruta_vip(db, current_user["id"], ruta_id)


@router.post(
    "/viaje-express/{ruta_id}",
    response_model=viaje_models.ViajeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(permitir_pasajero)],
    summary="Pedir Viaje Express en 1 clic usando una ruta guardada",
)
async def post_viaje_express(
    ruta_id: int = Path(..., gt=0),
    datos: models.ViajeExpressRequest = models.ViajeExpressRequest(),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rutas = serviceSuscripcionesVip.listar_rutas_vip(db, current_user["id"])
    ruta = next((r for r in rutas if r.id == ruta_id), None)
    if not ruta:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La ruta express seleccionada no existe.",
        )

    estado_vip = serviceSuscripcionesVip.es_pasajero_vip_activo(db, current_user["id"])
    if not estado_vip["es_vip"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Activa tu membresía VIP para usar Viaje Express en 1 clic.",
        )

    lat = datos.latitud_origen if datos.latitud_origen is not None else (ruta.origen_lat or 6.5550)
    lng = datos.longitud_origen if datos.longitud_origen is not None else (ruta.origen_lng or -73.1360)
    paradas_dicts = [p.model_dump() for p in ruta.paradas]
    destino_resumen = " → ".join(p.nombre for p in ruta.paradas)

    viaje_create = viaje_models.ViajeCreate(
        barrio_origen=datos.barrio_origen or "Centro",
        direccion_origen=ruta.origen_texto or f"{lat:.4f}, {lng:.4f}",
        latitud_origen=lat,
        longitud_origen=lng,
        destino_texto=f"[{ruta.nombre}] {destino_resumen}"[:150],
        precio_estimado=6900.0,
        metodo_pago=viaje_models.MetodoPago.EFECTIVO,
        radio_busqueda=50000 if datos.alcance_global else 4000,
        paradas=paradas_dicts,
        es_express=True,
    )
    return serviceViajes.crearSolicitud(db=db, pasajero_id=current_user["id"], datos=viaje_create)


@router.post(
    "/activar",
    response_model=models.SuscripcionVipResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(permitir_admin)],
    summary="Activar suscripción VIP a un pasajero (Solo Admin)",
)
async def post_activar_suscripcion_vip(
    datos: models.SuscripcionVipCreate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.registrarSuscripcionVip(
        db=db, datos=datos, admin_id=current_user["id"]
    )


@router.get(
    "/pasajero/{pasajero_id}",
    response_model=List[models.SuscripcionVipResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_pasajero)],
    summary="Obtener historial de suscripciones VIP de un pasajero",
)
async def get_historial_pasajero(
    pasajero_id: int = Path(..., description="ID del pasajero a consultar", gt=0),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.getHistorialByPasajeroId(db=db, pasajero_id=pasajero_id)


@router.get(
    "/{suscripcion_id}",
    response_model=models.SuscripcionVipResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(permitir_admin)],
    summary="Obtener detalle de una suscripción por ID (Solo Admin)",
)
async def get_suscripcion_by_id(
    suscripcion_id: int = Path(..., description="ID del registro de suscripción", gt=0),
    db: Session = Depends(get_db),
):
    return serviceSuscripcionesVip.getSuscripcionById(db=db, suscripcion_id=suscripcion_id)
