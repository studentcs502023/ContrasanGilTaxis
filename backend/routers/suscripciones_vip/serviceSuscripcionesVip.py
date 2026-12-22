import os
import re
import json
import uuid
import hashlib
import requests
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional
from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session
from routers.suscripciones_vip import models
from services.emailBrevo import enviar_correo_confirmacion_vip

PLANES_VIP = {
    "VIP_30_DIAS": {"monto_cop": 19900.0, "monto_centavos": 1990000, "dias": 30},
}


def get_wompi_config() -> Dict[str, str]:
    """Lee las llaves de Wompi desde .env limpiando espacios o prefijos accidentales."""
    pub_raw = os.getenv("WOMPI_PUBLIC_KEY", "").strip()
    match_pub = re.search(r"(pub_(?:test|prod)_[A-Za-z0-9_]+)", pub_raw)
    pub_key = match_pub.group(1) if match_pub else pub_raw

    return {
        "public_key": pub_key,
        "private_key": os.getenv("WOMPI_PRIVATE_KEY", "").strip(),
        "integrity_secret": os.getenv("WOMPI_INTEGRITY_SECRET", "").strip(),
        "events_secret": os.getenv("WOMPI_EVENTS_SECRET", "").strip(),
    }

PREFERENCIAS_LABELS = {
    "mascota_pequena": "Lleva paquete o carga delicada",
    "baul_amplio": "Necesita moto con baúl / caja amplia",
    "adulto_mayor": "Moto de altura baja / cómoda para subir",
    "viaje_silencio": "Necesita casco adicional para pasajero",
}

_SCHEMA_INITIALIZED = False


def ensure_vip_schema(db: Session) -> None:
    """Crea tablas y columnas VIP de forma idempotente si aún no existen en MariaDB."""
    global _SCHEMA_INITIALIZED
    if _SCHEMA_INITIALIZED:
        return

    db.execute(text("""
        CREATE TABLE IF NOT EXISTS vip_preferencias_pasajero (
            pasajero_id INT PRIMARY KEY,
            mascota_pequena BOOLEAN NOT NULL DEFAULT FALSE,
            baul_amplio BOOLEAN NOT NULL DEFAULT FALSE,
            adulto_mayor BOOLEAN NOT NULL DEFAULT FALSE,
            viaje_silencio BOOLEAN NOT NULL DEFAULT FALSE,
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
    """))

    db.execute(text("""
        CREATE TABLE IF NOT EXISTS vip_rutas_paradas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            pasajero_id INT NOT NULL,
            nombre VARCHAR(80) NOT NULL,
            tipo_express VARCHAR(20) NOT NULL DEFAULT 'RUTA',
            origen_texto VARCHAR(150) NULL,
            origen_lat DOUBLE NULL,
            origen_lng DOUBLE NULL,
            paradas_json TEXT NOT NULL,
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_vip_rutas_pasajero (pasajero_id)
        )
    """))

    db.execute(text("""
        CREATE TABLE IF NOT EXISTS pagos_suscripcion (
            id INT AUTO_INCREMENT PRIMARY KEY,
            pasajero_id INT NOT NULL,
            plan_id VARCHAR(50) NOT NULL DEFAULT 'VIP_30_DIAS',
            referencia VARCHAR(120) NOT NULL UNIQUE,
            monto_centavos BIGINT NOT NULL,
            moneda VARCHAR(10) NOT NULL DEFAULT 'COP',
            dias_activados INT NOT NULL DEFAULT 30,
            estado VARCHAR(30) NOT NULL DEFAULT 'PENDING',
            wompi_transaction_id VARCHAR(120) NULL,
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_pagos_pasajero (pasajero_id)
        )
    """))

    columnas_viajes = {
        "es_prioridad_vip": "BOOLEAN NOT NULL DEFAULT FALSE",
        "tiempo_espera_min": "INT NOT NULL DEFAULT 3",
        "preferencias_vip_json": "TEXT NULL",
        "paradas_json": "TEXT NULL",
    }

    for col_name, col_def in columnas_viajes.items():
        existe = db.execute(text("""
            SELECT COUNT(*) AS total
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'solicitudes_viaje'
              AND COLUMN_NAME = :col
        """), {"col": col_name}).scalar()

        if not existe:
            db.execute(text(f"ALTER TABLE solicitudes_viaje ADD COLUMN {col_name} {col_def}"))

    columnas_pasajeros = {
        "vip_cancelacion_programada": "BOOLEAN NOT NULL DEFAULT FALSE",
        "vip_cancelado_en": "DATETIME NULL",
    }

    for col_name, col_def in columnas_pasajeros.items():
        existe = db.execute(text("""
            SELECT COUNT(*) AS total
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'pasajeros'
              AND COLUMN_NAME = :col
        """), {"col": col_name}).scalar()

        if not existe:
            db.execute(text(f"ALTER TABLE pasajeros ADD COLUMN {col_name} {col_def}"))

    db.commit()
    _SCHEMA_INITIALIZED = True


def es_pasajero_vip_activo(db: Session, pasajero_id: int) -> Dict[str, Any]:
    """Retorna estado VIP y reglas de cancelación usando la tabla pasajeros como fuente de verdad."""
    ensure_vip_schema(db)
    row = db.execute(
        text("""
            SELECT es_vip, vip_hasta, vip_cancelacion_programada, vip_cancelado_en
            FROM pasajeros
            WHERE usuario_id = :id
        """),
        {"id": pasajero_id},
    ).mappings().first()

    if not row:
        return {
            "es_vip": False,
            "vip_hasta": None,
            "vip_cancelacion_programada": False,
            "vip_cancelado_en": None,
            "dias_restantes": None,
            "puede_cancelar_ahora": False,
            "fecha_habilitada_cancelacion": None,
        }

    ahora = datetime.now()
    vip_hasta = row["vip_hasta"]
    es_vip_bd = bool(row["es_vip"])

    # Si la fecha pagada ya venció, sincronizamos la BD como fuente de verdad
    if es_vip_bd and vip_hasta is not None and vip_hasta < ahora:
        db.execute(
            text("""
                UPDATE pasajeros
                SET es_vip = FALSE, vip_cancelacion_programada = FALSE
                WHERE usuario_id = :id
            """),
            {"id": pasajero_id},
        )
        db.commit()
        return {
            "es_vip": False,
            "vip_hasta": vip_hasta,
            "vip_cancelacion_programada": False,
            "vip_cancelado_en": row["vip_cancelado_en"],
            "dias_restantes": 0,
            "puede_cancelar_ahora": False,
            "fecha_habilitada_cancelacion": None,
        }

    activo = es_vip_bd and (vip_hasta is None or vip_hasta >= ahora)
    cancelacion_prog = bool(row["vip_cancelacion_programada"]) if activo else False

    dias_restantes = None
    fecha_habilitada = None
    puede_cancelar = False

    if activo and vip_hasta is not None:
        segundos_restantes = max(0.0, (vip_hasta - ahora).total_seconds())
        dias_restantes = int((segundos_restantes + 86399) // 86400)
        fecha_habilitada = vip_hasta - timedelta(days=8)
        puede_cancelar = (not cancelacion_prog) and (segundos_restantes <= 8 * 86400)

    return {
        "es_vip": activo,
        "vip_hasta": vip_hasta,
        "vip_cancelacion_programada": cancelacion_prog,
        "vip_cancelado_en": row["vip_cancelado_en"],
        "dias_restantes": dias_restantes,
        "puede_cancelar_ahora": puede_cancelar,
        "fecha_habilitada_cancelacion": fecha_habilitada,
    }


def obtener_preferencias_pasajero(db: Session, pasajero_id: int) -> models.PreferenciasVipSchema:
    ensure_vip_schema(db)
    row = db.execute(
        text("""
            SELECT mascota_pequena, baul_amplio, adulto_mayor, viaje_silencio
            FROM vip_preferencias_pasajero
            WHERE pasajero_id = :id
        """),
        {"id": pasajero_id},
    ).mappings().first()

    if not row:
        return models.PreferenciasVipSchema()

    return models.PreferenciasVipSchema(
        mascota_pequena=bool(row["mascota_pequena"]),
        baul_amplio=bool(row["baul_amplio"]),
        adulto_mayor=bool(row["adulto_mayor"]),
        viaje_silencio=bool(row["viaje_silencio"]),
    )


def obtener_etiquetas_preferencias(db: Session, pasajero_id: int) -> List[str]:
    prefs = obtener_preferencias_pasajero(db, pasajero_id)
    etiquetas = []
    for key, label in PREFERENCIAS_LABELS.items():
        if getattr(prefs, key, False):
            etiquetas.append(label)
    return etiquetas


def guardar_preferencias_pasajero(
    db: Session, pasajero_id: int, prefs: models.PreferenciasVipSchema
) -> models.PreferenciasVipSchema:
    ensure_vip_schema(db)
    db.execute(
        text("""
            INSERT INTO vip_preferencias_pasajero
                (pasajero_id, mascota_pequena, baul_amplio, adulto_mayor, viaje_silencio)
            VALUES
                (:id, :mascota, :baul, :adulto, :silencio)
            ON DUPLICATE KEY UPDATE
                mascota_pequena = VALUES(mascota_pequena),
                baul_amplio = VALUES(baul_amplio),
                adulto_mayor = VALUES(adulto_mayor),
                viaje_silencio = VALUES(viaje_silencio)
        """),
        {
            "id": pasajero_id,
            "mascota": prefs.mascota_pequena,
            "baul": prefs.baul_amplio,
            "adulto": prefs.adulto_mayor,
            "silencio": prefs.viaje_silencio,
        },
    )
    db.commit()
    return obtener_preferencias_pasajero(db, pasajero_id)


def listar_rutas_vip(db: Session, pasajero_id: int) -> List[models.RutaVipResponse]:
    ensure_vip_schema(db)
    rows = db.execute(
        text("""
            SELECT id, pasajero_id, nombre, tipo_express, origen_texto, origen_lat, origen_lng, paradas_json, creado_en
            FROM vip_rutas_paradas
            WHERE pasajero_id = :id
            ORDER BY FIELD(tipo_express, 'CASA', 'TRABAJO', 'ESTUDIO', 'FAVORITO', 'RUTA'), id DESC
        """),
        {"id": pasajero_id},
    ).mappings().all()

    resultado = []
    for row in rows:
        try:
            paradas_raw = json.loads(row["paradas_json"]) if row["paradas_json"] else []
        except json.JSONDecodeError:
            paradas_raw = []
        resultado.append(
            models.RutaVipResponse(
                id=row["id"],
                pasajero_id=row["pasajero_id"],
                nombre=row["nombre"],
                tipo_express=row["tipo_express"],
                origen_texto=row["origen_texto"],
                origen_lat=row["origen_lat"],
                origen_lng=row["origen_lng"],
                paradas=[models.ParadaRuta(**p) for p in paradas_raw],
                creado_en=row["creado_en"],
            )
        )
    return resultado


def crear_ruta_vip(
    db: Session, pasajero_id: int, datos: models.RutaVipCreate
) -> models.RutaVipResponse:
    ensure_vip_schema(db)
    paradas_json = json.dumps([p.model_dump() for p in datos.paradas], ensure_ascii=False)

    # Los 4 atajos Express 1-Clic reemplazan su propio slot para mantener máximo 4 direcciones
    if datos.tipo_express in ("CASA", "TRABAJO", "ESTUDIO", "FAVORITO"):
        db.execute(
            text("DELETE FROM vip_rutas_paradas WHERE pasajero_id = :id AND tipo_express = :tipo"),
            {"id": pasajero_id, "tipo": datos.tipo_express},
        )

    res = db.execute(
        text("""
            INSERT INTO vip_rutas_paradas
                (pasajero_id, nombre, tipo_express, origen_texto, origen_lat, origen_lng, paradas_json)
            VALUES
                (:pasajero_id, :nombre, :tipo, :origen_texto, :origen_lat, :origen_lng, :paradas_json)
        """),
        {
            "pasajero_id": pasajero_id,
            "nombre": datos.nombre,
            "tipo": datos.tipo_express,
            "origen_texto": datos.origen_texto,
            "origen_lat": datos.origen_lat,
            "origen_lng": datos.origen_lng,
            "paradas_json": paradas_json,
        },
    )
    db.commit()
    ruta_id = res.lastrowid
    rutas = [r for r in listar_rutas_vip(db, pasajero_id) if r.id == ruta_id]
    return rutas[0]


def eliminar_ruta_vip(db: Session, pasajero_id: int, ruta_id: int) -> dict:
    ensure_vip_schema(db)
    res = db.execute(
        text("DELETE FROM vip_rutas_paradas WHERE id = :ruta_id AND pasajero_id = :pasajero_id"),
        {"ruta_id": ruta_id, "pasajero_id": pasajero_id},
    )
    db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruta guardada no encontrada.")
    return {"mensaje": "Ruta VIP eliminada correctamente."}


def obtener_estado_vip_completo(db: Session, pasajero_id: int) -> models.EstadoVipCompletoResponse:
    estado = es_pasajero_vip_activo(db, pasajero_id)
    es_vip = estado["es_vip"]
    return models.EstadoVipCompletoResponse(
        es_vip=es_vip,
        vip_hasta=estado["vip_hasta"],
        vip_cancelacion_programada=estado["vip_cancelacion_programada"],
        vip_cancelado_en=estado["vip_cancelado_en"],
        dias_restantes=estado["dias_restantes"],
        puede_cancelar_ahora=estado["puede_cancelar_ahora"],
        fecha_habilitada_cancelacion=estado["fecha_habilitada_cancelacion"],
        radio_busqueda_m=500 if es_vip else 1000,
        tiempo_espera_min=7 if es_vip else 3,
        fast_track_activo=es_vip,
        preferencias=obtener_preferencias_pasajero(db, pasajero_id),
        rutas_guardadas=listar_rutas_vip(db, pasajero_id),
    )


def programar_cancelacion_vip(db: Session, pasajero_id: int) -> models.EstadoVipCompletoResponse:
    """
    Programa el fin de la membresía VIP para que no se renueve al cierre del mes pagado.
    Regla: el mes pagado debe transcurrir y solo se permite cancelar 8 días antes del cierre (vip_hasta).
    """
    estado = es_pasajero_vip_activo(db, pasajero_id)
    if not estado["es_vip"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No tienes una suscripción VIP activa para cancelar.",
        )

    if estado["vip_cancelacion_programada"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tu cancelación VIP ya está programada para el cierre del período pagado.",
        )

    if not estado["puede_cancelar_ahora"]:
        fecha_hab = estado["fecha_habilitada_cancelacion"]
        fecha_txt = fecha_hab.strftime("%d/%m/%Y") if fecha_hab else "los últimos 8 días"
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Tu mes ya está pagado y debe transcurrir. "
                f"Solo puedes cancelar dentro de los últimos 8 días antes del cierre "
                f"(disponible desde el {fecha_txt}; te quedan {estado['dias_restantes']} días)."
            ),
        )

    db.execute(
        text("""
            UPDATE pasajeros
            SET vip_cancelacion_programada = TRUE,
                vip_cancelado_en = NOW()
            WHERE usuario_id = :id
        """),
        {"id": pasajero_id},
    )
    db.commit()
    return obtener_estado_vip_completo(db, pasajero_id)


def registrarSuscripcionVip(
    db: Session, datos: models.SuscripcionVipCreate, admin_id: int
) -> models.SuscripcionVipResponse:
    """
    Registra una suscripción VIP en el historial y actualiza el estado VIP del pasajero.
    """
    ensure_vip_schema(db)
    sql_check = text("SELECT usuario_id FROM pasajeros WHERE usuario_id = :pasajero_id")
    pasajero = db.execute(sql_check, {"pasajero_id": datos.pasajero_id}).mappings().first()

    if not pasajero:
        # Si el usuario aún no tiene fila en pasajeros, la creamos para evitar bloqueo
        db.execute(
            text("INSERT INTO pasajeros (usuario_id, barrio_frecuente) VALUES (:id, 'Centro')"),
            {"id": datos.pasajero_id},
        )

    fecha_ahora = datetime.now()
    row_vip = db.execute(
        text("SELECT vip_hasta FROM pasajeros WHERE usuario_id = :id"),
        {"id": datos.pasajero_id},
    ).mappings().first()

    base_fecha = (
        row_vip["vip_hasta"]
        if row_vip and row_vip["vip_hasta"] and row_vip["vip_hasta"] > fecha_ahora
        else fecha_ahora
    )
    fecha_inicio = fecha_ahora
    fecha_fin = base_fecha + timedelta(days=datos.dias_activados)

    sql_insert = text("""
        INSERT INTO historial_suscripciones_vip
        (pasajero_id, monto_pagado, metodo_pago, dias_activados, fecha_inicio, fecha_fin, registrado_por_admin_id)
        VALUES
        (:pasajero_id, :monto, :metodo, :dias, :inicio, :fin, :admin_id)
    """)

    result = db.execute(
        sql_insert,
        {
            "pasajero_id": datos.pasajero_id,
            "monto": datos.monto_pagado,
            "metodo": datos.metodo_pago.value,
            "dias": datos.dias_activados,
            "inicio": fecha_inicio,
            "fin": fecha_fin,
            "admin_id": admin_id,
        },
    )

    suscripcion_id = result.lastrowid

    sql_update_pasajero = text("""
        UPDATE pasajeros
        SET es_vip = TRUE,
            vip_hasta = :fin,
            vip_cancelacion_programada = FALSE,
            vip_cancelado_en = NULL
        WHERE usuario_id = :pasajero_id
    """)
    db.execute(sql_update_pasajero, {"fin": fecha_fin, "pasajero_id": datos.pasajero_id})
    db.commit()

    return getSuscripcionById(db, suscripcion_id)


def getSuscripcionById(db: Session, suscripcion_id: int) -> models.SuscripcionVipResponse:
    sql = text("""
        SELECT id, pasajero_id, monto_pagado, metodo_pago, dias_activados,
               fecha_inicio, fecha_fin, registrado_por_admin_id, creado_en
        FROM historial_suscripciones_vip
        WHERE id = :id
    """)
    row = db.execute(sql, {"id": suscripcion_id}).mappings().first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No existe un registro de suscripción VIP con ID {suscripcion_id}."
        )

    return models.SuscripcionVipResponse(**row)


def getHistorialByPasajeroId(db: Session, pasajero_id: int) -> List[models.SuscripcionVipResponse]:
    sql = text("""
        SELECT id, pasajero_id, monto_pagado, metodo_pago, dias_activados,
               fecha_inicio, fecha_fin, registrado_por_admin_id, creado_en
        FROM historial_suscripciones_vip
        WHERE pasajero_id = :pasajero_id
        ORDER BY creado_en DESC
    """)
    rows = db.execute(sql, {"pasajero_id": pasajero_id}).mappings().all()

    return [models.SuscripcionVipResponse(**row) for row in rows]


def iniciar_pago_wompi(
    db: Session, pasajero_id: int, plan_id: str = "VIP_30_DIAS"
) -> models.IniciarPagoVipResponse:
    """
    Crea una orden PENDING en pagos_suscripcion y genera la firma SHA-256 de integridad para Wompi.
    """
    ensure_vip_schema(db)
    cfg = get_wompi_config()
    if not cfg["public_key"] or not cfg["integrity_secret"]:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Faltan WOMPI_PUBLIC_KEY o WOMPI_INTEGRITY_SECRET en el .env del backend.",
        )

    plan = PLANES_VIP.get(plan_id, PLANES_VIP["VIP_30_DIAS"])
    monto_centavos = plan["monto_centavos"]
    dias = plan["dias"]
    moneda = "COP"

    stamp = datetime.now().strftime("%Y%m%d%H%M%S")
    sufijo = uuid.uuid4().hex[:6].upper()
    referencia = f"TAXI-USER{pasajero_id}-{stamp}-{sufijo}"

    cadena_firma = f"{referencia}{monto_centavos}{moneda}{cfg['integrity_secret']}"
    firma_integridad = hashlib.sha256(cadena_firma.encode("utf-8")).hexdigest()

    db.execute(
        text("""
            INSERT INTO pagos_suscripcion
                (pasajero_id, plan_id, referencia, monto_centavos, moneda, dias_activados, estado)
            VALUES
                (:pasajero_id, :plan_id, :referencia, :monto_centavos, :moneda, :dias, 'PENDING')
        """),
        {
            "pasajero_id": pasajero_id,
            "plan_id": plan_id,
            "referencia": referencia,
            "monto_centavos": monto_centavos,
            "moneda": moneda,
            "dias": dias,
        },
    )
    db.commit()

    return models.IniciarPagoVipResponse(
        public_key=cfg["public_key"],
        reference=referencia,
        amount_in_cents=monto_centavos,
        currency=moneda,
        signature_integrity=firma_integridad,
        plan_id=plan_id,
        monto_cop=plan["monto_cop"],
        dias_activados=dias,
    )


def procesar_evento_pago_wompi(
    db: Session,
    referencia: str,
    nuevo_estado: str,
    wompi_transaction_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Actualiza el estado de pagos_suscripcion de forma idempotente y activa VIP si es APPROVED.
    """
    ensure_vip_schema(db)
    pago = db.execute(
        text("SELECT * FROM pagos_suscripcion WHERE referencia = :ref"),
        {"ref": referencia},
    ).mappings().first()

    if not pago:
        return {"procesado": False, "motivo": "Referencia no encontrada en pagos_suscripcion."}

    if pago["estado"] == "APPROVED":
        return {"procesado": True, "duplicado": True, "estado": "APPROVED"}

    estado_upper = str(nuevo_estado or "").upper()
    db.execute(
        text("""
            UPDATE pagos_suscripcion
            SET estado = :estado, wompi_transaction_id = :tx_id
            WHERE id = :id
        """),
        {"estado": estado_upper, "tx_id": wompi_transaction_id, "id": pago["id"]},
    )

    if estado_upper == "APPROVED":
        datos_vip = models.SuscripcionVipCreate(
            pasajero_id=pago["pasajero_id"],
            monto_pagado=float(pago["monto_centavos"]) / 100.0,
            metodo_pago=models.MetodoPagoVip.WOMPI,
            dias_activados=int(pago["dias_activados"] or 30),
        )
        sub = registrarSuscripcionVip(db=db, datos=datos_vip, admin_id=pago["pasajero_id"])

        usr = db.execute(
            text("SELECT nombre, email FROM usuarios WHERE id = :id"),
            {"id": pago["pasajero_id"]},
        ).mappings().first()
        if usr and usr["email"]:
            enviar_correo_confirmacion_vip(
                email=usr["email"],
                nombre=usr["nombre"] or "Pasajero",
                referencia=referencia,
                monto_cop=float(pago["monto_centavos"]) / 100.0,
                dias=int(pago["dias_activados"] or 30),
                vip_hasta_texto=sub.fecha_fin.strftime("%d/%m/%Y"),
            )

        return {"procesado": True, "duplicado": False, "estado": "APPROVED"}

    db.commit()
    return {"procesado": True, "duplicado": False, "estado": estado_upper}


def verificar_pago_wompi_por_referencia(
    db: Session, pasajero_id: int, referencia: str
) -> Dict[str, Any]:
    """
    Consulta el estado local de la orden; si sigue PENDING y existe WOMPI_PRIVATE_KEY,
    consulta la API de Wompi para confirmar el pago incluso si el webhook aún está en camino.
    """
    ensure_vip_schema(db)
    pago = db.execute(
        text("SELECT * FROM pagos_suscripcion WHERE referencia = :ref AND pasajero_id = :pid"),
        {"ref": referencia, "pid": pasajero_id},
    ).mappings().first()

    if not pago:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Orden de pago no encontrada.")

    if pago["estado"] == "APPROVED":
        return {"estado": "APPROVED", "es_vip": True}

    cfg = get_wompi_config()
    if cfg["private_key"]:
        base_api = (
            "https://sandbox.wompi.co/v1"
            if cfg["public_key"].startswith("pub_test_")
            else "https://production.wompi.co/v1"
        )
        try:
            resp = requests.get(
                f"{base_api}/transactions",
                params={"reference": referencia},
                headers={"Authorization": f"Bearer {cfg['private_key']}"},
                timeout=5,
            )
            if resp.status_code == 200:
                txs = resp.json().get("data", [])
                if isinstance(txs, list) and txs:
                    tx = txs[0]
                    tx_status = str(tx.get("status", "")).upper()
                    tx_id = tx.get("id")
                    if tx_status in ("APPROVED", "DECLINED", "VOIDED", "ERROR"):
                        procesar_evento_pago_wompi(db, referencia, tx_status, tx_id)
                        return {"estado": tx_status, "es_vip": tx_status == "APPROVED"}
        except requests.RequestException as e:
            print(f"⚠️ No se pudo consultar transacción en Wompi API: {e}")

    return {"estado": pago["estado"], "es_vip": False}
