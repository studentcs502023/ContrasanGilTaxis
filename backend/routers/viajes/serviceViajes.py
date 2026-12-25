import json
from typing import List, Optional
from datetime import datetime
from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError
from routers.viajes import models
from routers.suscripciones_vip import serviceSuscripcionesVip
# Importamos la función que se conecta a Traccar
from routers.traccar.serviceTraccar import obtener_coordenadas_taxista


def _parse_json_list(raw_value: Optional[str]) -> list:
    if not raw_value:
        return []
    try:
        parsed = json.loads(raw_value)
        return parsed if isinstance(parsed, list) else []
    except (json.JSONDecodeError, TypeError):
        return []


def _row_to_viaje_response(row: dict) -> models.ViajeResponse:
    data = dict(row)
    data["es_prioridad_vip"] = bool(data.get("es_prioridad_vip", False))
    data["tiempo_espera_min"] = int(data.get("tiempo_espera_min") or 3)
    data["preferencias_vip"] = _parse_json_list(data.pop("preferencias_vip_json", None))
    data["paradas"] = _parse_json_list(data.pop("paradas_json", None))
    return models.ViajeResponse(**data)


def calcular_precio_oficial_sp(
    db: Session, 
    es_periferia: bool = False, 
    es_festivo: bool = False
) -> float:
    """
    Ejecuta la función almacenada 'sp_calcular_precio_viaje' en MariaDB
    para obtener el precio dinámico regulado para San Gil.
    """
    try:
        sql_sp = text("SELECT sp_calcular_precio_viaje(:periferia, :festivo) AS precio")
        result = db.execute(sql_sp, {
            "periferia": 1 if es_periferia else 0,
            "festivo": 1 if es_festivo else 0
        }).mappings().first()

        if result and result["precio"] is not None:
            return float(result["precio"])
    except Exception as e:
        print(f"Advertencia al ejecutar sp_calcular_precio_viaje: {e}")

    # Fallback predeterminado a la tarifa diurna urbana de San Gil
    return 6900.0


def getViajeById(db: Session, viaje_id: int) -> models.ViajeResponse:
    """
    Obtiene los detalles del viaje haciendo JOIN directo mediante usuario_id.
    """
    serviceSuscripcionesVip.ensure_vip_schema(db)
    sql = text("""
        SELECT 
            v.id, v.pasajero_id, v.taxista_id, v.barrio_origen, v.direccion_origen,
            ST_Y(v.origen_ubicacion) AS latitud_origen,
            ST_X(v.origen_ubicacion) AS longitud_origen,
            v.destino_texto, v.estado, v.precio_estimado, v.metodo_pago, v.radio_busqueda,
            v.creado_en, v.finalizado_en,
            v.es_prioridad_vip, v.tiempo_espera_min, v.preferencias_vip_json, v.paradas_json,
            u.nombre AS taxista_nombre,
            u.telefono AS taxista_telefono,
            t.placa AS taxista_placa,
            t.traccar_device_id
        FROM solicitudes_viaje v
        LEFT JOIN taxistas t ON v.taxista_id = t.usuario_id
        LEFT JOIN usuarios u ON t.usuario_id = u.id
        WHERE v.id = :id
    """)
    row = db.execute(sql, {"id": viaje_id}).mappings().first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La solicitud de viaje no existe."
        )

    return _row_to_viaje_response(row)


def crearSolicitud(db: Session, pasajero_id: int, datos: models.ViajeCreate):
    """
    Crea una solicitud de viaje asegurando que el pasajero no tenga carreras 
    activas simultáneas y calculando la tarifa oficial por Stored Procedure.
    """
    sql_activo = text("""
        SELECT id FROM solicitudes_viaje 
        WHERE pasajero_id = :pasajero_id 
          AND estado IN ('SOLICITADO', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
        LIMIT 1
    """)
    viaje_activo = db.execute(sql_activo, {"pasajero_id": pasajero_id}).first()

    if viaje_activo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ya tienes un viaje en curso o pendiente. Finalízalo antes de solicitar otro."
        )

    if not datos.precio_estimado or datos.precio_estimado == 0:
        es_periferia = "periferia" in (datos.barrio_origen or "").lower()
        precio_final = calcular_precio_oficial_sp(db, es_periferia=es_periferia)
    else:
        precio_final = datos.precio_estimado

    serviceSuscripcionesVip.ensure_vip_schema(db)
    estado_vip = serviceSuscripcionesVip.es_pasajero_vip_activo(db, pasajero_id)
    es_vip = estado_vip["es_vip"]

    if datos.radio_busqueda is not None and datos.radio_busqueda >= 50000:
        radio_busqueda_val = datos.radio_busqueda
    elif es_vip:
        # Usuario VIP: radio cercano de 500 m
        radio_busqueda_val = float(datos.radio_busqueda) if datos.radio_busqueda is not None else 500.0
    else:
        # Usuario normal: radio de 1 km (1000 m)
        radio_busqueda_val = float(datos.radio_busqueda) if datos.radio_busqueda is not None else 1000.0

    tiempo_espera_val = 7 if es_vip else 3
    preferencias_lista = (
        datos.preferencias_vip
        if datos.preferencias_vip is not None
        else (serviceSuscripcionesVip.obtener_etiquetas_preferencias(db, pasajero_id) if es_vip else [])
    )
    preferencias_json = json.dumps(preferencias_lista, ensure_ascii=False) if preferencias_lista else None
    paradas_json = json.dumps(datos.paradas, ensure_ascii=False) if datos.paradas else None

    sql = text("""
        INSERT INTO solicitudes_viaje 
        (pasajero_id, barrio_origen, direccion_origen, origen_ubicacion, destino_texto,
         precio_estimado, metodo_pago, radio_busqueda, es_prioridad_vip, tiempo_espera_min,
         preferencias_vip_json, paradas_json)
        VALUES 
        (:pasajero_id, :barrio, :direccion, ST_GeomFromText(:punto, 4326), :destino,
         :precio, :pago, :radio_busqueda, :es_prioridad_vip, :tiempo_espera_min,
         :preferencias_vip_json, :paradas_json)
    """)
    
    punto_wkt = f"POINT({datos.longitud_origen} {datos.latitud_origen})"
    metodo_pago_val = datos.metodo_pago.value if hasattr(datos.metodo_pago, 'value') else datos.metodo_pago
    
    try:
        result = db.execute(sql, {
            "pasajero_id": pasajero_id,
            "barrio": datos.barrio_origen,
            "direccion": datos.direccion_origen,
            "punto": punto_wkt,
            "destino": datos.destino_texto,
            "precio": precio_final,
            "pago": metodo_pago_val,
            "radio_busqueda": radio_busqueda_val,
            "es_prioridad_vip": es_vip,
            "tiempo_espera_min": tiempo_espera_val,
            "preferencias_vip_json": preferencias_json,
            "paradas_json": paradas_json,
        })
        db.commit()
        
        viaje_id = result.lastrowid
        return getViajeById(db, viaje_id)
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al guardar la carrera en la base de datos: {str(e)}"
        )


def aceptarViaje(db: Session, viaje_id: int, usuario_taxista_id: int) -> models.ViajeResponse:
    """
    Asigna la carrera al taxista de forma atómica usando directamente su usuario_id.
    """
    sql_update = text("""
        UPDATE solicitudes_viaje 
        SET taxista_id = :taxista_id, estado = 'ACEPTADO' 
        WHERE id = :id AND estado = 'SOLICITADO'
    """)
    
    result = db.execute(sql_update, {"taxista_id": usuario_taxista_id, "id": viaje_id})
    db.commit()

    if result.rowcount == 0:
        sql_check = text("SELECT id FROM solicitudes_viaje WHERE id = :id")
        viaje_existe = db.execute(sql_check, {"id": viaje_id}).first()
        
        if not viaje_existe:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, 
                detail="La solicitud de viaje especificada no existe."
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, 
                detail="Esta carrera ya fue tomada por otro conductor o fue cancelada."
            )

    return getViajeById(db, viaje_id)


def cambiarEstadoViaje(db: Session, viaje_id: int, nuevo_estado: models.EstadoViaje) -> models.ViajeResponse:
    """
    Actualiza el estado del viaje (EN_CAMINO, EN_CURSO, FINALIZADO, CANCELADO).
    """
    val_estado = nuevo_estado.value if hasattr(nuevo_estado, 'value') else nuevo_estado
    es_finalizado = (val_estado == "FINALIZADO")

    if es_finalizado:
        sql = text("""
            UPDATE solicitudes_viaje 
            SET estado = :estado, finalizado_en = CURRENT_TIMESTAMP 
            WHERE id = :id
        """)
    else:
        sql = text("""
            UPDATE solicitudes_viaje 
            SET estado = :estado 
            WHERE id = :id
        """)
    
    result = db.execute(sql, {"estado": val_estado, "id": viaje_id})
    
    if result.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail="Viaje no encontrado para actualizar."
        )
        
    db.commit()
    return getViajeById(db, viaje_id)


def getSolicitudesPendientesCercanas(
    db: Session, 
    taxista_usuario_id: int, 
    latitud: float, 
    longitud: float, 
    radio_metros: int = 5000
) -> List[models.ViajeResponse]:
    """
    Consulta carreras pendientes cercanas a una posición dada (Radio en metros)
    o solicitudes globales (zonas rurales).
    """
    if not latitud or not longitud or abs(latitud) > 90 or abs(longitud) > 180:
        return []

    sql_activo = text("""
        SELECT id FROM solicitudes_viaje 
        WHERE taxista_id = :taxista_id 
          AND estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
        LIMIT 1
    """)
    activo = db.execute(sql_activo, {"taxista_id": taxista_usuario_id}).first()

    if activo:
        return []

    serviceSuscripcionesVip.ensure_vip_schema(db)
    radio_sp = max(int(radio_metros), 4000)
    sql = text("CALL sp_obtener_solicitudes_cercanas(:lat, :lon, :radio)")

    try:
        rows = db.execute(
            sql,
            {"lat": latitud, "lon": longitud, "radio": radio_sp}
        ).mappings().all()

        if not rows:
            return []

        ids = [r["id"] for r in rows]
        placeholders = ", ".join(f":id_{i}" for i in range(len(ids)))
        params_ids = {f"id_{i}": vid for i, vid in enumerate(ids)}
        extras_rows = db.execute(
            text(f"""
                SELECT id, es_prioridad_vip, tiempo_espera_min, preferencias_vip_json, paradas_json
                FROM solicitudes_viaje
                WHERE id IN ({placeholders})
            """),
            params_ids,
        ).mappings().all()
        extras_by_id = {e["id"]: e for e in extras_rows}

        resultados: List[models.ViajeResponse] = []
        for row in rows:
            merged = dict(row)
            extra = extras_by_id.get(merged["id"], {})
            merged["es_prioridad_vip"] = bool(extra.get("es_prioridad_vip", False))
            merged["tiempo_espera_min"] = int(extra.get("tiempo_espera_min") or 3)
            merged["preferencias_vip_json"] = extra.get("preferencias_vip_json")
            merged["paradas_json"] = extra.get("paradas_json")

            dist = float(merged.get("distancia_metros") or 0.0)
            radio_sol = float(merged.get("radio_busqueda") or radio_metros)
            es_global = radio_sol >= 50000

            if es_global or dist <= radio_sol or dist <= radio_metros:
                resultados.append(_row_to_viaje_response(merged))

        # Fast-Track: solicitudes VIP saltan al principio de la cola de despacho
        resultados.sort(key=lambda v: (not v.es_prioridad_vip, v.distancia_metros or 0.0))
        return resultados
    except SQLAlchemyError as e:
        print(f"Error al ejecutar sp_obtener_solicitudes_cercanas: {e}")
        return []


def obtener_solicitudes_en_radar(
    db: Session, 
    taxista_usuario_id: int,
    identificador_traccar: str, 
    radio_metros: float = 500.0
) -> List[models.ViajeResponse]:
    """
    Consulta la posición real del taxista directamente desde Traccar 
    y busca solicitudes pendientes en el radio especificado.
    """
    # 1. Obtener la ubicación en tiempo real desde Traccar utilizando el identificador/placa del taxi
    posicion_gps = obtener_coordenadas_taxista(identificador_traccar)
    
    if not posicion_gps:
        # Si Traccar no responde o no tiene señal, puedes optar por retornar vacío 
        # o hacer un fallback a la tabla de base de datos.
        print(f"⚠️ No se encontró señal de Traccar para el dispositivo: {identificador_traccar}")
        return []

    latitud_taxista = posicion_gps["latitud"]
    longitud_taxista = posicion_gps["longitud"]

    # 2. Reutilizar la lógica existente pasando las coordenadas reales obtenidas de Traccar
    return getSolicitudesPendientesCercanas(
        db=db,
        taxista_usuario_id=taxista_usuario_id,
        latitud=latitud_taxista,
        longitud=longitud_taxista,
        radio_metros=int(radio_metros)
    )


def getPanelSecretaria(db: Session) -> dict:
    """
    Retorna el tablero completo de despacho para Secretaría:
    - pendientes: solicitudes en estado 'SOLICITADO' (prioridad VIP primero)
    - en_curso: servicios asignados ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
    - domiciliarios: lista de domiciliarios activos con su estado y si están en carrera
    """
    serviceSuscripcionesVip.ensure_vip_schema(db)

    pendientes_rows = db.execute(text("""
        SELECT
            v.id,
            v.pasajero_id,
            up.nombre AS pasajero_nombre,
            up.telefono AS pasajero_telefono,
            v.barrio_origen,
            v.direccion_origen,
            ST_Y(v.origen_ubicacion) AS latitud_origen,
            ST_X(v.origen_ubicacion) AS longitud_origen,
            v.destino_texto,
            v.estado,
            v.radio_busqueda,
            v.creado_en,
            COALESCE(v.es_prioridad_vip, FALSE) AS es_prioridad_vip,
            COALESCE(v.tiempo_espera_min, 3) AS tiempo_espera_min,
            v.preferencias_vip_json,
            v.paradas_json
        FROM solicitudes_viaje v
        INNER JOIN usuarios up ON v.pasajero_id = up.id
        WHERE v.estado = 'SOLICITADO'
        ORDER BY COALESCE(v.es_prioridad_vip, FALSE) DESC, v.id DESC
    """)).mappings().all()

    en_curso_rows = db.execute(text("""
        SELECT
            v.id,
            v.pasajero_id,
            up.nombre AS pasajero_nombre,
            up.telefono AS pasajero_telefono,
            v.taxista_id,
            ut.nombre AS taxista_nombre,
            ut.telefono AS taxista_telefono,
            t.placa AS taxista_placa,
            v.direccion_origen,
            v.destino_texto,
            v.estado,
            v.creado_en,
            COALESCE(v.es_prioridad_vip, FALSE) AS es_prioridad_vip
        FROM solicitudes_viaje v
        INNER JOIN usuarios up ON v.pasajero_id = up.id
        LEFT JOIN usuarios ut ON v.taxista_id = ut.id
        LEFT JOIN taxistas t ON v.taxista_id = t.usuario_id
        WHERE v.estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
        ORDER BY v.id DESC
    """)).mappings().all()

    domiciliarios_rows = db.execute(text("""
        SELECT
            u.id,
            u.nombre,
            u.telefono,
            t.placa,
            t.modelo_vehiculo,
            t.estado_servicio,
            COALESCE(t.pagado, FALSE) AS pagado,
            EXISTS(
                SELECT 1 FROM solicitudes_viaje sv
                WHERE sv.taxista_id = u.id
                  AND sv.estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
            ) AS en_servicio
        FROM usuarios u
        INNER JOIN taxistas t ON u.id = t.usuario_id
        WHERE u.rol IN ('TAXISTA', 'CONDUCTOR') AND u.estado_cuenta = 'ACTIVO'
        ORDER BY
            CASE WHEN LOWER(COALESCE(t.estado_servicio, '')) = 'disponible' THEN 0 ELSE 1 END,
            u.nombre ASC
    """)).mappings().all()

    pendientes = []
    for r in pendientes_rows:
        d = dict(r)
        d["es_prioridad_vip"] = bool(d.get("es_prioridad_vip"))
        d["preferencias_vip"] = _parse_json_list(d.pop("preferencias_vip_json", None))
        d["paradas"] = _parse_json_list(d.pop("paradas_json", None))
        pendientes.append(d)

    en_curso = []
    for r in en_curso_rows:
        d = dict(r)
        d["es_prioridad_vip"] = bool(d.get("es_prioridad_vip"))
        en_curso.append(d)

    domiciliarios = []
    for r in domiciliarios_rows:
        d = dict(r)
        d["pagado"] = bool(d.get("pagado"))
        d["en_servicio"] = bool(d.get("en_servicio"))
        domiciliarios.append(d)

    stats_rows = db.execute(text("""
        SELECT
            u.id AS taxista_id,
            u.nombre,
            t.placa,
            COUNT(v.id) AS total_servicios
        FROM usuarios u
        INNER JOIN taxistas t ON u.id = t.usuario_id
        LEFT JOIN solicitudes_viaje v
            ON v.taxista_id = u.id
           AND DATE(v.creado_en) = CURDATE()
           AND v.estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO', 'FINALIZADO')
        WHERE u.rol IN ('TAXISTA', 'CONDUCTOR') AND u.estado_cuenta = 'ACTIVO'
        GROUP BY u.id, u.nombre, t.placa
        ORDER BY total_servicios DESC, u.nombre ASC
    """)).mappings().all()

    total_dia = sum(int(r["total_servicios"] or 0) for r in stats_rows)
    por_domiciliario = [
        {
            "taxista_id": r["taxista_id"],
            "nombre": r["nombre"],
            "placa": r["placa"],
            "total_servicios": int(r["total_servicios"] or 0),
            "porcentaje": round((int(r["total_servicios"] or 0) / total_dia) * 100, 1)
            if total_dia > 0
            else 0.0,
        }
        for r in stats_rows
    ]

    return {
        "pendientes": pendientes,
        "en_curso": en_curso,
        "domiciliarios": domiciliarios,
        "estadisticas_dia": {
            "total_dia": total_dia,
            "por_domiciliario": por_domiciliario,
        },
    }


def asignarViajeSecretaria(
    db: Session,
    viaje_id: int,
    taxista_usuario_id: int,
) -> models.ViajeResponse:
    """
    Asigna manualmente un servicio en estado SOLICITADO a un domiciliario activo.
    """
    dom = db.execute(
        text("""
            SELECT u.id
            FROM usuarios u
            INNER JOIN taxistas t ON u.id = t.usuario_id
            WHERE u.id = :tid
              AND u.rol IN ('TAXISTA', 'CONDUCTOR')
              AND u.estado_cuenta = 'ACTIVO'
            LIMIT 1
        """),
        {"tid": taxista_usuario_id},
    ).first()

    if not dom:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El domiciliario seleccionado no existe o está inactivo.",
        )

    en_carrera = db.execute(
        text("""
            SELECT id FROM solicitudes_viaje
            WHERE taxista_id = :tid
              AND estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
            LIMIT 1
        """),
        {"tid": taxista_usuario_id},
    ).first()

    if en_carrera:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este domiciliario ya tiene un servicio en curso. Elige otro o espera a que finalice.",
        )

    return aceptarViaje(db=db, viaje_id=viaje_id, usuario_taxista_id=taxista_usuario_id)


def crearYAsignarServicioBase(
    db: Session,
    secretaria_id: int,
    descripcion: str,
    taxista_usuario_id: int,
) -> models.ViajeResponse:
    """
    Crea un Servicio Base (no solicitado desde la app) con descripción manual
    y lo asigna inmediatamente al domiciliario elegido.
    """
    serviceSuscripcionesVip.ensure_vip_schema(db)

    dom = db.execute(
        text("""
            SELECT u.id
            FROM usuarios u
            INNER JOIN taxistas t ON u.id = t.usuario_id
            WHERE u.id = :tid
              AND u.rol IN ('TAXISTA', 'CONDUCTOR')
              AND u.estado_cuenta = 'ACTIVO'
            LIMIT 1
        """),
        {"tid": taxista_usuario_id},
    ).first()

    if not dom:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El domiciliario seleccionado no existe o está inactivo.",
        )

    en_carrera = db.execute(
        text("""
            SELECT id FROM solicitudes_viaje
            WHERE taxista_id = :tid
              AND estado IN ('ACEPTADO', 'EN_CAMINO', 'EN_CURSO')
            LIMIT 1
        """),
        {"tid": taxista_usuario_id},
    ).first()

    if en_carrera:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este domiciliario ya tiene un servicio en curso. Elige otro.",
        )

    sql = text("""
        INSERT INTO solicitudes_viaje
        (pasajero_id, taxista_id, barrio_origen, direccion_origen, origen_ubicacion,
         destino_texto, estado, precio_estimado, metodo_pago, radio_busqueda,
         es_prioridad_vip, tiempo_espera_min)
        VALUES
        (:pasajero_id, :taxista_id, 'Base', 'Servicio Base', ST_GeomFromText('POINT(-73.136 6.555)', 4326),
         :destino, 'ACEPTADO', 6000.0, 'EFECTIVO', 50000.0, FALSE, 3)
    """)

    res = db.execute(
        sql,
        {
            "pasajero_id": secretaria_id,
            "taxista_id": taxista_usuario_id,
            "destino": descripcion.strip(),
        },
    )
    db.commit()
    return getViajeById(db, res.lastrowid)


_RECURRENTES_SCHEMA_READY = False


def ensure_servicios_recurrentes_schema(db: Session) -> None:
    """Crea la tabla `servicios_recurrentes` de forma idempotente."""
    global _RECURRENTES_SCHEMA_READY
    if _RECURRENTES_SCHEMA_READY:
        return

    db.execute(text("""
        CREATE TABLE IF NOT EXISTS servicios_recurrentes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            nombre_cliente VARCHAR(120) NOT NULL,
            telefono_cliente VARCHAR(30) NULL,
            direccion_origen VARCHAR(150) NULL,
            actividad VARCHAR(200) NOT NULL,
            hora_programada VARCHAR(5) NOT NULL,
            activo BOOLEAN NOT NULL DEFAULT TRUE,
            ultima_fecha_disparo DATE NULL,
            creado_por INT NULL,
            creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    """))
    db.commit()
    _RECURRENTES_SCHEMA_READY = True


def listarServiciosRecurrentes(db: Session) -> list:
    ensure_servicios_recurrentes_schema(db)
    rows = db.execute(text("""
        SELECT id, nombre_cliente, telefono_cliente, direccion_origen,
               actividad, hora_programada, activo, ultima_fecha_disparo, creado_en
        FROM servicios_recurrentes
        WHERE activo = TRUE
        ORDER BY hora_programada ASC, id DESC
    """)).mappings().all()

    resultados = []
    for r in rows:
        d = dict(r)
        if d.get("ultima_fecha_disparo"):
            d["ultima_fecha_disparo"] = str(d["ultima_fecha_disparo"])
        if d.get("creado_en"):
            d["creado_en"] = d["creado_en"].isoformat()
        resultados.append(d)
    return resultados


def crearServicioRecurrente(
    db: Session,
    secretaria_id: int,
    datos: models.ServicioRecurrenteCreate,
) -> dict:
    ensure_servicios_recurrentes_schema(db)
    res = db.execute(
        text("""
            INSERT INTO servicios_recurrentes
            (nombre_cliente, telefono_cliente, direccion_origen, actividad, hora_programada, creado_por)
            VALUES
            (:nombre, :tel, :dir, :actividad, :hora, :creado_por)
        """),
        {
            "nombre": datos.nombre_cliente.strip(),
            "tel": datos.telefono_cliente.strip() if datos.telefono_cliente else None,
            "dir": datos.direccion_origen.strip() if datos.direccion_origen else None,
            "actividad": datos.actividad.strip(),
            "hora": datos.hora_programada.strip(),
            "creado_por": secretaria_id,
        },
    )
    db.commit()
    row = db.execute(
        text("SELECT id, nombre_cliente, telefono_cliente, direccion_origen, actividad, hora_programada, activo, ultima_fecha_disparo FROM servicios_recurrentes WHERE id = :id"),
        {"id": res.lastrowid},
    ).mappings().first()
    d = dict(row)
    if d.get("ultima_fecha_disparo"):
        d["ultima_fecha_disparo"] = str(d["ultima_fecha_disparo"])
    return d


def eliminarServicioRecurrente(db: Session, recurrente_id: int) -> dict:
    ensure_servicios_recurrentes_schema(db)
    res = db.execute(
        text("UPDATE servicios_recurrentes SET activo = FALSE WHERE id = :id"),
        {"id": recurrente_id},
    )
    db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Servicio recurrente no encontrado.")
    return {"mensaje": "Servicio recurrente eliminado."}


def asignarServicioRecurrente(
    db: Session,
    recurrente_id: int,
    secretaria_id: int,
    taxista_usuario_id: int,
) -> models.ViajeResponse:
    ensure_servicios_recurrentes_schema(db)
    row = db.execute(
        text("""
            SELECT id, nombre_cliente, telefono_cliente, direccion_origen, actividad, hora_programada
            FROM servicios_recurrentes
            WHERE id = :id AND activo = TRUE
            LIMIT 1
        """),
        {"id": recurrente_id},
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="Servicio recurrente no encontrado.")

    tel = f" ({row['telefono_cliente']})" if row.get("telefono_cliente") else ""
    dir_txt = f" | {row['direccion_origen']}" if row.get("direccion_origen") else ""
    descripcion = f"[Recurrente {row['hora_programada']}] {row['nombre_cliente']}{tel}{dir_txt} - {row['actividad']}"

    viaje = crearYAsignarServicioBase(
        db=db,
        secretaria_id=secretaria_id,
        descripcion=descripcion[:150],
        taxista_usuario_id=taxista_usuario_id,
    )

    db.execute(
        text("UPDATE servicios_recurrentes SET ultima_fecha_disparo = CURDATE() WHERE id = :id"),
        {"id": recurrente_id},
    )
    db.commit()
    return viaje