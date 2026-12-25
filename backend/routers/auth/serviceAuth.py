# routers/auth/serviceAuth.py

import jwt
import bcrypt
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from sqlalchemy.orm import Session
from sqlalchemy import text
from fastapi import HTTPException, status, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from routers.auth.models import UsuarioCreate, RolEnum
from connections.database import get_db
from services.emailBrevo import (
    enviar_correo_bienvenida,
    enviar_correo_codigo_recuperacion,
)

# Configuración de claves y firma de JWT
JWT_SECRET_KEY = "e83a9f4c8b2d1e0f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 1440

# Esquema de seguridad Bearer
security_scheme = HTTPBearer()
security_scheme_optional = HTTPBearer(auto_error=False)


def verificar_contrasena(plain_password: str, hashed_password: str) -> bool:
    try:
        password_bytes = plain_password.encode('utf-8')[:72]
        hash_bytes = hashed_password.encode('utf-8')
        return bcrypt.checkpw(password_bytes, hash_bytes)
    except Exception:
        return False


def crear_token_acceso(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, JWT_SECRET_KEY, algorithm=ALGORITHM)


def autenticar_usuario(db: Session, credenciales):
    sql = text("""
        SELECT id, nombre, telefono, email, contrasena_hash, rol, estado_cuenta 
        FROM usuarios 
        WHERE telefono = :telefono AND estado_cuenta = 'ACTIVO'
    """)
    usuario = db.execute(sql, {"telefono": credenciales.telefono.strip()}).mappings().first()

    if not usuario:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuario no registrado. Regístrate para continuar.",
        )

    if not verificar_contrasena(credenciales.contrasena, usuario["contrasena_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Teléfono o contraseña incorrectos",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = crear_token_acceso(data={
        "sub": str(usuario["id"]),
        "id": usuario["id"],
        "nombre": usuario["nombre"],
        "rol": usuario["rol"]
    })

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "usuario": {
            "id": usuario["id"],
            "nombre": usuario["nombre"],
            "telefono": usuario["telefono"],
            "email": usuario["email"],
            "rol": usuario["rol"]
        }
    }


# 🔑 FUNCIÓN CORREGIDA: Ahora actúa como dependencia global de FastAPI
def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security_scheme),
    db: Session = Depends(get_db)
) -> dict:
    """
    Extrae el token JWT del Header Authorization Bearer y consulta la base de datos.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No se pudieron validar las credenciales de autenticación",
        headers={"WWW-Authenticate": "Bearer"},
    )

    token = credentials.credentials

    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[ALGORITHM])
        usuario_id: Optional[int] = payload.get("id") or payload.get("sub") or payload.get("usuario_id")
        
        if usuario_id is None:
            raise credentials_exception

    except jwt.PyJWTError:
        raise credentials_exception

    sql = text("""
        SELECT id, nombre, telefono, email, rol, estado_cuenta 
        FROM usuarios 
        WHERE id = :id AND estado_cuenta = 'ACTIVO'
    """)
    usuario = db.execute(sql, {"id": int(usuario_id)}).mappings().first()

    if usuario is None:
        raise credentials_exception

    return dict(usuario)


def get_optional_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme_optional),
    db: Session = Depends(get_db),
) -> Optional[dict]:
    """Retorna el usuario autenticado si viene un Bearer token válido, o None si es petición pública."""
    if not credentials:
        return None
    try:
        return get_current_user(credentials=credentials, db=db)
    except HTTPException:
        return None


def registrar_nuevo_usuario(db: Session, datos: UsuarioCreate, current_user: Optional[dict] = None):
    from routers.usuarios.serviceUsuarios import ensure_secretaria_rol_schema
    ensure_secretaria_rol_schema(db)

    rol_str = datos.rol.value if hasattr(datos.rol, 'value') else str(datos.rol).upper()
    rol_actual = str((current_user or {}).get("rol", "")).upper()
    if rol_str == "TAXISTA":
        if rol_actual not in ("ADMIN", "SECRETARIA"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un administrador o secretaria tiene permiso para registrar domiciliarios.",
            )
    elif rol_str in ("ADMIN", "SECRETARIA"):
        if rol_actual != "ADMIN":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un administrador (ADMIN) tiene permiso para registrar secretarias o administradores.",
            )
    if rol_str == "ADMIN":
        total_admins = db.execute(
            text("SELECT COUNT(*) FROM usuarios WHERE rol = 'ADMIN' AND estado_cuenta = 'ACTIVO'")
        ).scalar() or 0
        if total_admins >= 3:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Límite alcanzado: solo se permiten máximo 3 administradores activos.",
            )
    email_normalizado = datos.email.lower().strip() if datos.email else None

    existente = db.execute(
        text("SELECT id, telefono, email FROM usuarios WHERE telefono = :telefono OR (email IS NOT NULL AND email = :email)"),
        {"telefono": datos.telefono.strip(), "email": email_normalizado}
    ).fetchone()

    if existente:
        if existente.telefono == datos.telefono.strip():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="El número de teléfono ya está registrado."
            )
        if email_normalizado and existente.email == email_normalizado:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="El correo electrónico ya se encuentra registrado."
            )

    pwd_bytes = datos.contrasena.encode('utf-8')[:72]
    salt = bcrypt.gensalt()
    hashed_password = bcrypt.hashpw(pwd_bytes, salt).decode('utf-8')

    rol_str = datos.rol.value if hasattr(datos.rol, 'value') else str(datos.rol)

    try:
        insert_usuario_sql = text("""
            INSERT INTO usuarios (
                nombre, telefono, email, contrasena_hash, rol, estado_cuenta, 
                acepto_politicas, fecha_aceptacion_politicas
            )
            VALUES (
                :nombre, :telefono, :email, :contrasena_hash, :rol, 'ACTIVO',
                :acepto_politicas, CASE WHEN :acepto_politicas = TRUE THEN NOW() ELSE NULL END
            )
        """)

        res_usuario = db.execute(insert_usuario_sql, {
            "nombre": datos.nombre.strip(),
            "telefono": datos.telefono.strip(),
            "email": email_normalizado,
            "contrasena_hash": hashed_password,
            "rol": rol_str,
            "acepto_politicas": datos.acepto_politicas
        })

        usuario_id = res_usuario.lastrowid

        if rol_str == "CLIENTE":
            db.execute(
                text("INSERT INTO pasajeros (usuario_id, es_vip) VALUES (:usuario_id, FALSE)"),
                {"usuario_id": usuario_id},
            )
        elif datos.rol == RolEnum.TAXISTA and datos.datos_taxista:
            insert_taxista_sql = text("""
                INSERT INTO taxistas (
                    usuario_id, placa, modelo_vehiculo, numero_licencia, estado_servicio, ultima_ubicacion
                )
                VALUES (
                    :usuario_id, :placa, :modelo_vehiculo, :numero_licencia, 'INACTIVO',
                    ST_GeomFromText('POINT(-73.1321 6.5512)', 4326)
                )
            """)

            db.execute(insert_taxista_sql, {
                "usuario_id": usuario_id,
                "placa": datos.datos_taxista.placa.upper().strip(),
                "modelo_vehiculo": datos.datos_taxista.modelo_vehiculo,
                "numero_licencia": datos.datos_taxista.numero_licencia
            })

        db.commit()

    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Error al guardar el usuario en la base de datos: {str(e)}"
        )

    enviar_correo_bienvenida(email_normalizado, datos.nombre.strip(), rol_str)

    return {
        "id": usuario_id,
        "nombre": datos.nombre,
        "telefono": datos.telefono,
        "email": datos.email,
        "rol": rol_str
    }


_RECOVERY_SCHEMA_READY = False


def ensure_auth_recovery_schema(db: Session) -> None:
    global _RECOVERY_SCHEMA_READY
    if _RECOVERY_SCHEMA_READY:
        return
    db.execute(text("""
        CREATE TABLE IF NOT EXISTS codigos_recuperacion (
            id INT AUTO_INCREMENT PRIMARY KEY,
            usuario_id INT NOT NULL,
            email VARCHAR(150) NOT NULL,
            codigo VARCHAR(10) NOT NULL,
            expira_en DATETIME NOT NULL,
            usado BOOLEAN NOT NULL DEFAULT FALSE,
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_rec_usuario (usuario_id)
        )
    """))
    db.commit()
    _RECOVERY_SCHEMA_READY = True


def solicitar_recuperacion_contrasena(db: Session, telefono_o_email: str) -> dict:
    ensure_auth_recovery_schema(db)
    ident = telefono_o_email.strip()
    usuario = db.execute(
        text("""
            SELECT id, nombre, email
            FROM usuarios
            WHERE (telefono = :ident OR LOWER(email) = LOWER(:ident))
              AND estado_cuenta = 'ACTIVO'
            LIMIT 1
        """),
        {"ident": ident},
    ).mappings().first()

    if not usuario:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No encontramos una cuenta activa con ese teléfono o correo.",
        )

    if not usuario["email"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta cuenta no tiene un correo electrónico registrado para enviar el código.",
        )

    codigo = f"{secrets.randbelow(900000) + 100000}"
    expira_en = datetime.now() + timedelta(minutes=15)

    db.execute(
        text("UPDATE codigos_recuperacion SET usado = TRUE WHERE usuario_id = :uid AND usado = FALSE"),
        {"uid": usuario["id"]},
    )
    db.execute(
        text("""
            INSERT INTO codigos_recuperacion (usuario_id, email, codigo, expira_en, usado)
            VALUES (:uid, :email, :codigo, :expira, FALSE)
        """),
        {"uid": usuario["id"], "email": usuario["email"], "codigo": codigo, "expira": expira_en},
    )
    db.commit()

    enviado = enviar_correo_codigo_recuperacion(usuario["email"], usuario["nombre"], codigo)
    if not enviado:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="No se pudo enviar el correo de recuperación. Verifica la configuración de Brevo.",
        )

    partes = usuario["email"].split("@")
    correo_oculto = f"{partes[0][:2]}***@{partes[1]}" if len(partes) == 2 else usuario["email"]
    return {
        "mensaje": f"Enviamos un código de verificación a {correo_oculto}. Revisa tu bandeja o spam.",
        "email_destino": correo_oculto,
    }


def restablecer_contrasena_con_codigo(
    db: Session, telefono_o_email: str, codigo: str, nueva_contrasena: str
) -> dict:
    ensure_auth_recovery_schema(db)
    ident = telefono_o_email.strip()
    usuario = db.execute(
        text("""
            SELECT id
            FROM usuarios
            WHERE (telefono = :ident OR LOWER(email) = LOWER(:ident))
              AND estado_cuenta = 'ACTIVO'
            LIMIT 1
        """),
        {"ident": ident},
    ).mappings().first()

    if not usuario:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cuenta no encontrada.",
        )

    registro = db.execute(
        text("""
            SELECT id, expira_en
            FROM codigos_recuperacion
            WHERE usuario_id = :uid
              AND codigo = :codigo
              AND usado = FALSE
            ORDER BY id DESC
            LIMIT 1
        """),
        {"uid": usuario["id"], "codigo": codigo.strip()},
    ).mappings().first()

    if not registro:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Código inválido o ya utilizado.",
        )

    if registro["expira_en"] < datetime.now():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El código ha expirado. Solicita uno nuevo.",
        )

    pwd_bytes = nueva_contrasena.encode("utf-8")[:72]
    nuevo_hash = bcrypt.hashpw(pwd_bytes, bcrypt.gensalt()).decode("utf-8")

    db.execute(
        text("UPDATE usuarios SET contrasena_hash = :hash WHERE id = :uid"),
        {"hash": nuevo_hash, "uid": usuario["id"]},
    )
    db.execute(
        text("UPDATE codigos_recuperacion SET usado = TRUE WHERE id = :rid"),
        {"rid": registro["id"]},
    )
    db.commit()

    return {"mensaje": "Contraseña actualizada correctamente. Ya puedes iniciar sesión."}