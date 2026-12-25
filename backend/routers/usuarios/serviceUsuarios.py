import csv
import io
import bcrypt
from sqlalchemy.orm import Session
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from fastapi import HTTPException
from starlette import status

from routers.usuarios.models import UsuarioCreate, UsuarioUpdate


def hash_password(password: str) -> str:
    """
    Genera un hash seguro utilizando bcrypt nativo.
    Codifica en UTF-8 y trunca a los primeros 72 bytes para evitar errores.
    """
    # 1. Convertir la contraseña a bytes y truncar a 72 bytes
    pwd_bytes = password.encode('utf-8')[:72]
    
    # 2. Generar salt y calcular hash
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(pwd_bytes, salt)
    
    # 3. Retornar el hash como string UTF-8 para guardar en la base de datos
    return hashed.decode('utf-8')


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verifica una contraseña en texto plano contra su hash Bcrypt almacenado.
    """
    try:
        pwd_bytes = plain_password.encode('utf-8')[:72]
        hash_bytes = hashed_password.encode('utf-8')
        return bcrypt.checkpw(pwd_bytes, hash_bytes)
    except Exception:
        return False


def getUsuarios(db: Session):
    """
    Obtiene todos los usuarios con estado de cuenta ACTIVO.
    """
    query = text("""
        SELECT id, nombre, telefono, email, rol, estado_cuenta, 
               acepto_politicas, fecha_aceptacion_politicas, creado_en, actualizado_en 
        FROM usuarios
        WHERE estado_cuenta = 'ACTIVO'
    """)
    try:
        result = db.execute(query).mappings().all()
        return result
    except SQLAlchemyError as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al consultar los usuarios: {str(e)}",
        )


def getUsuarioById(db: Session, usuario_id: int):
    """
    Obtiene un usuario específico por su ID. Lanza 404 si no existe.
    """
    query = text("""
        SELECT id, nombre, telefono, email, rol, estado_cuenta, 
               acepto_politicas, fecha_aceptacion_politicas, creado_en, actualizado_en 
        FROM usuarios 
        WHERE id = :id AND estado_cuenta = 'ACTIVO'
    """)
    try:
        result = db.execute(query, {"id": usuario_id}).mappings().first()
        if not result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, 
                detail="Usuario no encontrado o inactivo"
            )
        return result
    except SQLAlchemyError as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al buscar el usuario: {str(e)}",
        )


def postUsuario(db: Session, usuario: UsuarioCreate):
    """
    Registra un nuevo usuario guardando el hash Bcrypt en `contrasena_hash`
    e inicializa su perfil dependiente (pasajero o taxista).
    """
    ensure_secretaria_rol_schema(db)
    rol_normalizado = usuario.rol.strip().upper()
    if rol_normalizado == "ADMIN":
        total_admins = db.execute(
            text("SELECT COUNT(*) FROM usuarios WHERE rol = 'ADMIN' AND estado_cuenta = 'ACTIVO'")
        ).scalar() or 0
        if total_admins >= 3:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Límite alcanzado: solo se permiten máximo 3 administradores activos.",
            )

    # Encriptar la contraseña utilizando bcrypt nativo
    contrasena_encriptada = hash_password(usuario.contrasena)

    query_usuario = text("""
        INSERT INTO usuarios (
            nombre, telefono, email, contrasena_hash, rol, acepto_politicas, fecha_aceptacion_politicas
        )
        VALUES (
            :nombre, :telefono, :email, :contrasena_hash, :rol, :acepto_politicas,
            CASE WHEN :acepto_politicas = TRUE THEN NOW() ELSE NULL END
        )
    """)

    params = {
        "nombre": usuario.nombre.strip(),
        "telefono": usuario.telefono.strip(),
        "email": usuario.email.strip().lower() if usuario.email else None,
        "contrasena_hash": contrasena_encriptada,
        "rol": rol_normalizado,
        "acepto_politicas": usuario.acepto_politicas
    }

    try:
        # Insertar en la tabla principal `usuarios`
        result = db.execute(query_usuario, params)
        new_id = result.lastrowid

        # Inicializar en las tablas dependientes según el rol
        if rol_normalizado in ["CLIENTE", "PASAJERO"]:
            query_pasajero = text("""
                INSERT INTO pasajeros (usuario_id, es_vip) 
                VALUES (:usuario_id, FALSE)
            """)
            db.execute(query_pasajero, {"usuario_id": new_id})

        elif rol_normalizado in ["TAXISTA", "CONDUCTOR"]:
            query_taxista = text("""
                INSERT INTO taxistas (usuario_id, placa, estado_servicio, ultima_ubicacion) 
                VALUES (
                    :usuario_id, 
                    CONCAT('TMP', :usuario_id), 
                    'INACTIVO', 
                    ST_GeomFromText('POINT(-73.1321 6.5512)')
                )
            """)
            db.execute(query_taxista, {"usuario_id": new_id})

        # Confirmar la transacción
        db.commit()

        return getUsuarioById(db, new_id)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El número de teléfono o correo electrónico ya se encuentra registrado.",
        )
    except SQLAlchemyError as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error interno en la base de datos al registrar el usuario: {str(e)}",
        )


def updateUsuario(db: Session, usuario_id: int, usuario_data: UsuarioUpdate):
    """
    Actualiza parcialmente los datos de un usuario.
    """
    getUsuarioById(db, usuario_id)

    update_fields = []
    params = {"id": usuario_id}

    if usuario_data.nombre is not None:
        update_fields.append("nombre = :nombre")
        params["nombre"] = usuario_data.nombre

    if usuario_data.telefono is not None:
        update_fields.append("telefono = :telefono")
        params["telefono"] = usuario_data.telefono

    if usuario_data.email is not None:
        update_fields.append("email = :email")
        params["email"] = usuario_data.email

    if usuario_data.rol is not None:
        update_fields.append("rol = :rol")
        params["rol"] = usuario_data.rol

    if usuario_data.estado_cuenta is not None:
        update_fields.append("estado_cuenta = :estado_cuenta")
        params["estado_cuenta"] = usuario_data.estado_cuenta

    if usuario_data.acepto_politicas is not None:
        update_fields.append("acepto_politicas = :acepto_politicas")
        params["acepto_politicas"] = usuario_data.acepto_politicas
        
        if usuario_data.acepto_politicas is True:
            update_fields.append("fecha_aceptacion_politicas = NOW()")

    if not update_fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se enviaron campos para actualizar",
        )

    query_str = f"""
        UPDATE usuarios 
        SET {', '.join(update_fields)}
        WHERE id = :id
    """

    try:
        db.execute(text(query_str), params)
        db.commit()
        return getUsuarioById(db, usuario_id)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="La actualización viola restricciones de unicidad (teléfono/email ya existe)",
        )
    except SQLAlchemyError as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al actualizar el usuario: {str(e)}",
        )


def deleteUsuarioLogico(db: Session, usuario_id: int):
    """
    Desactiva lógicamente la cuenta del usuario pasando su estado a 'INACTIVO'.
    """
    getUsuarioById(db, usuario_id)

    query = text("""
        UPDATE usuarios 
        SET estado_cuenta = 'INACTIVO' 
        WHERE id = :id
    """)
    try:
        db.execute(query, {"id": usuario_id})
        db.commit()
        return {"mensaje": f"Usuario con ID {usuario_id} desactivado correctamente"}
    except SQLAlchemyError as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al desactivar el usuario: {str(e)}",
        )


_TAXISTA_PAGADO_SCHEMA_READY = False
_ROL_SECRETARIA_SCHEMA_READY = False


def ensure_secretaria_rol_schema(db: Session) -> None:
    """
    Crea la tabla `roles` con los roles del sistema (CLIENTE, TAXISTA, SECRETARIA, ADMIN)
    y asegura que `usuarios.rol` acepte `SECRETARIA`.
    """
    global _ROL_SECRETARIA_SCHEMA_READY
    if _ROL_SECRETARIA_SCHEMA_READY:
        return

    db.execute(text("""
        CREATE TABLE IF NOT EXISTS roles (
            id INT AUTO_INCREMENT PRIMARY KEY,
            nombre VARCHAR(30) NOT NULL UNIQUE,
            descripcion VARCHAR(150) NULL,
            activo BOOLEAN NOT NULL DEFAULT TRUE,
            creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    """))

    roles_base = [
        ("CLIENTE", "Usuario que solicita domicilios o servicios en moto"),
        ("TAXISTA", "Domiciliario en moto que realiza los servicios"),
        ("SECRETARIA", "Operadora de despacho que asigna servicios a domiciliarios"),
        ("ADMIN", "Administrador general del sistema"),
    ]
    for nombre_rol, desc_rol in roles_base:
        db.execute(
            text("INSERT IGNORE INTO roles (nombre, descripcion) VALUES (:nombre, :desc)"),
            {"nombre": nombre_rol, "desc": desc_rol},
        )

    col_type = db.execute(text("""
        SELECT COLUMN_TYPE
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'usuarios'
          AND COLUMN_NAME = 'rol'
    """)).scalar()

    if col_type:
        col_str = str(col_type).lower()
        if col_str.startswith("enum(") and "secretaria" not in col_str:
            db.execute(
                text(
                    "ALTER TABLE usuarios MODIFY COLUMN rol "
                    "ENUM('CLIENTE', 'TAXISTA', 'ADMIN', 'SECRETARIA') NOT NULL DEFAULT 'CLIENTE'"
                )
            )

    db.commit()
    _ROL_SECRETARIA_SCHEMA_READY = True


def getRoles(db: Session):
    """Retorna la lista de roles activos registrados en la tabla `roles`."""
    ensure_secretaria_rol_schema(db)
    rows = db.execute(text("""
        SELECT id, nombre, descripcion, activo, creado_en
        FROM roles
        WHERE activo = TRUE
        ORDER BY id ASC
    """)).mappings().all()
    return [dict(r) for r in rows]


def ensure_taxista_pagado_schema(db: Session) -> None:
    """Asegura que la columna `pagado` exista en la tabla `taxistas`."""
    global _TAXISTA_PAGADO_SCHEMA_READY
    if _TAXISTA_PAGADO_SCHEMA_READY:
        return

    existe = db.execute(text("""
        SELECT COUNT(*) AS total
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'taxistas'
          AND COLUMN_NAME = 'pagado'
    """)).scalar()

    if not existe:
        db.execute(text("ALTER TABLE taxistas ADD COLUMN pagado BOOLEAN NOT NULL DEFAULT FALSE"))
        db.commit()

    _TAXISTA_PAGADO_SCHEMA_READY = True


def getAdminResumen(db: Session) -> dict:
    """
    Retorna resumen completo para el Panel Administrador:
    administradores (máx. 3), secretarias, clientes registrados, taxistas y opiniones de clientes.
    """
    ensure_taxista_pagado_schema(db)
    ensure_secretaria_rol_schema(db)

    admins = db.execute(text("""
        SELECT id, nombre, telefono, email, creado_en
        FROM usuarios
        WHERE rol = 'ADMIN' AND estado_cuenta = 'ACTIVO'
        ORDER BY id ASC
    """)).mappings().all()

    secretarias = db.execute(text("""
        SELECT id, nombre, telefono, email, creado_en
        FROM usuarios
        WHERE rol = 'SECRETARIA' AND estado_cuenta = 'ACTIVO'
        ORDER BY id DESC
    """)).mappings().all()

    clientes = db.execute(text("""
        SELECT u.id, u.nombre, u.telefono, u.email, u.creado_en,
               COALESCE(p.es_vip, FALSE) AS es_vip,
               p.vip_hasta,
               p.barrio_frecuente
        FROM usuarios u
        LEFT JOIN pasajeros p ON u.id = p.usuario_id
        WHERE u.rol IN ('CLIENTE', 'PASAJERO') AND u.estado_cuenta = 'ACTIVO'
        ORDER BY u.id DESC
    """)).mappings().all()

    taxistas = db.execute(text("""
        SELECT u.id, u.nombre, u.telefono, u.email, u.creado_en,
               t.placa, t.modelo_vehiculo, t.numero_licencia,
               t.estado_servicio, t.traccar_device_id,
               COALESCE(t.pagado, FALSE) AS pagado
        FROM usuarios u
        INNER JOIN taxistas t ON u.id = t.usuario_id
        WHERE u.rol IN ('TAXISTA', 'CONDUCTOR') AND u.estado_cuenta = 'ACTIVO'
        ORDER BY u.id DESC
    """)).mappings().all()

    opiniones = db.execute(text("""
        SELECT c.id, c.viaje_id, c.puntuacion, c.comentario, c.creado_en,
               up.nombre AS pasajero_nombre,
               ut.nombre AS taxista_nombre,
               t.placa AS taxista_placa
        FROM calificaciones c
        INNER JOIN solicitudes_viaje v ON c.viaje_id = v.id
        LEFT JOIN usuarios up ON v.pasajero_id = up.id
        LEFT JOIN usuarios ut ON v.taxista_id = ut.id
        LEFT JOIN taxistas t ON v.taxista_id = t.usuario_id
        ORDER BY c.creado_en DESC
        LIMIT 100
    """)).mappings().all()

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
    porcentaje_por_id = {p["taxista_id"]: p["porcentaje"] for p in por_domiciliario}

    servicios_hoy_rows = db.execute(text("""
        SELECT
            v.id,
            v.estado,
            v.direccion_origen,
            v.destino_texto,
            v.creado_en,
            v.finalizado_en,
            v.taxista_id,
            up.nombre AS cliente_nombre,
            ut.nombre AS domiciliario_nombre,
            t.placa AS domiciliario_placa
        FROM solicitudes_viaje v
        LEFT JOIN usuarios up ON v.pasajero_id = up.id
        LEFT JOIN usuarios ut ON v.taxista_id = ut.id
        LEFT JOIN taxistas t ON v.taxista_id = t.usuario_id
        WHERE DATE(v.creado_en) = CURDATE()
        ORDER BY v.id DESC
        LIMIT 300
    """)).mappings().all()

    servicios_hoy = [
        {
            **dict(r),
            "porcentaje_domiciliario": porcentaje_por_id.get(r["taxista_id"], 0.0)
            if r["taxista_id"]
            else 0.0,
        }
        for r in servicios_hoy_rows
    ]

    return {
        "max_admins": 3,
        "admins": [dict(r) for r in admins],
        "secretarias": [dict(r) for r in secretarias],
        "clientes": [dict(r) for r in clientes],
        "taxistas": [{**dict(r), "pagado": bool(r.get("pagado"))} for r in taxistas],
        "opiniones": [dict(r) for r in opiniones],
        "servicios_hoy": servicios_hoy,
        "estadisticas_dia": {
            "total_dia": total_dia,
            "por_domiciliario": por_domiciliario,
        },
    }


def updateTaxistaPagado(db: Session, usuario_id: int, pagado: bool) -> dict:
    """Actualiza el estado de pago (PAGADO / NO PAGADO) de un taxista."""
    ensure_taxista_pagado_schema(db)
    try:
        res = db.execute(
            text("""
                UPDATE taxistas
                SET pagado = :pagado,
                    actualizado_en = CURRENT_TIMESTAMP
                WHERE usuario_id = :usuario_id
            """),
            {"pagado": bool(pagado), "usuario_id": usuario_id},
        )
        if res.rowcount == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Taxista no encontrado.",
            )
        db.commit()
        return {
            "usuario_id": usuario_id,
            "pagado": bool(pagado),
            "mensaje": f"Estado de pago actualizado a {'PAGADO' if pagado else 'NO PAGADO'}.",
        }
    except HTTPException:
        raise
    except SQLAlchemyError as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al actualizar el estado de pago: {str(e)}",
        )


def importarTaxistasDesdeCsv(db: Session, contenido_bytes: bytes) -> dict:
    """
    Importa masivamente taxistas desde un archivo CSV (UTF-8 / BOM de Excel).
    Columnas obligatorias: nombre, telefono, contrasena (o password), placa.
    Opcionales: email, modelo_vehiculo, numero_licencia.
    """
    try:
        texto = contenido_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        texto = contenido_bytes.decode("latin-1")

    texto_limpio = texto.strip()
    if not texto_limpio:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El archivo CSV está vacío.",
        )

    primera_linea = texto_limpio.splitlines()[0]
    delimitador = ";" if primera_linea.count(";") > primera_linea.count(",") else ","

    reader = csv.DictReader(io.StringIO(texto_limpio), delimiter=delimitador)
    if not reader.fieldnames:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se encontraron encabezados válidos en el CSV.",
        )

    registrados = 0
    errores = []
    total_filas = 0

    for num_fila, raw_row in enumerate(reader, start=2):
        total_filas += 1
        row = {
            (k.strip().lower() if k else ""): (v.strip() if v is not None else "")
            for k, v in raw_row.items()
        }

        nombre = row.get("nombre", "")
        telefono = row.get("telefono", "")
        contrasena = row.get("contrasena") or row.get("password") or ""
        placa = row.get("placa", "").upper()
        email = row.get("email", "").lower() or None
        modelo = row.get("modelo_vehiculo", "") or None
        licencia = row.get("numero_licencia", "") or None

        if not nombre or not telefono or not contrasena or not placa:
            errores.append({
                "fila": num_fila,
                "telefono": telefono,
                "placa": placa,
                "motivo": "Faltan campos obligatorios (nombre, telefono, contrasena, placa).",
            })
            continue

        if len(contrasena) < 6:
            errores.append({
                "fila": num_fila,
                "telefono": telefono,
                "placa": placa,
                "motivo": "La contraseña debe tener al menos 6 caracteres.",
            })
            continue

        try:
            contrasena_hash = hash_password(contrasena)
            res_u = db.execute(
                text("""
                    INSERT INTO usuarios (
                        nombre, telefono, email, contrasena_hash, rol, estado_cuenta,
                        acepto_politicas, fecha_aceptacion_politicas
                    )
                    VALUES (
                        :nombre, :telefono, :email, :hash, 'TAXISTA', 'ACTIVO', TRUE, NOW()
                    )
                """),
                {
                    "nombre": nombre,
                    "telefono": telefono,
                    "email": email,
                    "hash": contrasena_hash,
                },
            )
            nuevo_id = res_u.lastrowid

            db.execute(
                text("""
                    INSERT INTO taxistas (
                        usuario_id, placa, modelo_vehiculo, numero_licencia, estado_servicio, ultima_ubicacion
                    )
                    VALUES (
                        :uid, :placa, :modelo, :licencia, 'INACTIVO',
                        ST_GeomFromText('POINT(-73.1321 6.5512)', 4326)
                    )
                """),
                {
                    "uid": nuevo_id,
                    "placa": placa,
                    "modelo": modelo,
                    "licencia": licencia,
                },
            )
            db.commit()
            registrados += 1
        except IntegrityError:
            db.rollback()
            errores.append({
                "fila": num_fila,
                "telefono": telefono,
                "placa": placa,
                "motivo": "Teléfono, correo o placa ya registrados.",
            })
        except SQLAlchemyError as e:
            db.rollback()
            errores.append({
                "fila": num_fila,
                "telefono": telefono,
                "placa": placa,
                "motivo": f"Error BD: {str(e)}",
            })

    return {
        "total_filas": total_filas,
        "registrados": registrados,
        "fallidos": len(errores),
        "errores": errores[:20],
    }