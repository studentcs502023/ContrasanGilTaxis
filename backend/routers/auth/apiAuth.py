# routers/auth/apiAuth.py

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from starlette import status
from sqlalchemy.orm import Session

from connections.database import get_db
from routers.auth import serviceAuth, models

router = APIRouter(
    prefix="/api/auth",
    tags=["Autenticación"],
)


@router.post(
    "/login",
    response_model=models.TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Iniciar sesión y obtener Token JWT",
)
def login(
    credenciales: models.LoginRequest,
    db: Session = Depends(get_db),
):
    """
    Endpoint público para autenticar usuarios mediante su teléfono y contraseña.
    """
    return serviceAuth.autenticar_usuario(db, credenciales)


@router.post(
    "/crear",
    status_code=status.HTTP_201_CREATED,
    summary="Registrar un nuevo usuario en la plataforma",
)
def crear_usuario(
    datos: models.UsuarioCreate,
    current_user: dict | None = Depends(serviceAuth.get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Endpoint para crear un nuevo usuario.
    Registro público solo permite CLIENTE; TAXISTA y ADMIN requieren sesión ADMIN.
    """
    return serviceAuth.registrar_nuevo_usuario(db, datos, current_user=current_user)


@router.get(
    "/me",
    status_code=status.HTTP_200_OK,
    summary="Obtener perfil del usuario actualmente autenticado",
)
def me(
    current_user: dict = Depends(serviceAuth.get_current_user),  # 👈 Inyección limpia de dependencia
):
    """
    Retorna la información del usuario en sesión decodificando el token JWT.
    """
    return current_user


@router.post(
    "/logout",
    status_code=status.HTTP_200_OK,
    summary="Cerrar sesión de usuario",
)
def logout():
    """
    Cierra la sesión del usuario.
    """
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={"mensaje": "Sesión cerrada correctamente"}
    )


@router.post(
    "/olvide-contrasena",
    status_code=status.HTTP_200_OK,
    summary="Solicitar código de recuperación de contraseña por correo (Brevo)",
)
def olvide_contrasena(
    datos: models.OlvideContrasenaRequest,
    db: Session = Depends(get_db),
):
    return serviceAuth.solicitar_recuperacion_contrasena(db, datos.telefono_o_email)


@router.post(
    "/restablecer-contrasena",
    status_code=status.HTTP_200_OK,
    summary="Verificar código OTP y actualizar contraseña",
)
def restablecer_contrasena(
    datos: models.RestablecerContrasenaRequest,
    db: Session = Depends(get_db),
):
    return serviceAuth.restablecer_contrasena_con_codigo(
        db,
        datos.telefono_o_email,
        datos.codigo,
        datos.nueva_contrasena,
    )