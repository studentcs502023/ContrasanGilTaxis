from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import datetime
from enum import Enum


class EstadoViaje(str, Enum):
    SOLICITADO = "SOLICITADO"
    ACEPTADO = "ACEPTADO"
    EN_CAMINO = "EN_CAMINO"
    EN_CURSO = "EN_CURSO"
    FINALIZADO = "FINALIZADO"
    CANCELADO = "CANCELADO"


class MetodoPago(str, Enum):
    EFECTIVO = "EFECTIVO"


# Esquema para crear una nueva solicitud de viaje (Cliente)
class ViajeCreate(BaseModel):
    barrio_origen: Optional[str] = Field("Centro", max_length=100)
    direccion_origen: str = Field(..., max_length=150)
    latitud_origen: float = Field(..., ge=-90, le=90)
    longitud_origen: float = Field(..., ge=-180, le=180)
    destino_texto: Optional[str] = Field(None, max_length=150)
    precio_estimado: Optional[float] = Field(6000.0, ge=0)
    metodo_pago: MetodoPago = MetodoPago.EFECTIVO
    radio_busqueda: Optional[float] = None
    preferencias_vip: Optional[List[str]] = None
    paradas: Optional[List[Dict[str, Any]]] = None
    es_express: Optional[bool] = False


# Esquema para actualizar el estado del viaje (Taxista / Cliente / Secretaria)
class ViajeEstadoUpdate(BaseModel):
    estado: EstadoViaje


class AsignarDomiciliarioRequest(BaseModel):
    taxista_usuario_id: int = Field(..., gt=0, description="ID de usuario del domiciliario a asignar")


class ServicioBaseCreate(BaseModel):
    descripcion: str = Field(..., min_length=3, max_length=150, description="Descripción del servicio base")
    taxista_usuario_id: int = Field(..., gt=0, description="ID de usuario del domiciliario asignado")


class ServicioRecurrenteCreate(BaseModel):
    nombre_cliente: str = Field(..., min_length=2, max_length=120)
    telefono_cliente: Optional[str] = Field(None, max_length=30)
    direccion_origen: Optional[str] = Field(None, max_length=150)
    actividad: str = Field(..., min_length=3, max_length=200)
    hora_programada: str = Field(..., pattern=r"^\d{2}:\d{2}$", description="Hora en formato HH:MM")


class ServicioRecurrenteAsignar(BaseModel):
    taxista_usuario_id: int = Field(..., gt=0)


# Esquema de respuesta con todos los detalles del viaje
class ViajeResponse(BaseModel):
    id: int
    pasajero_id: int
    taxista_id: Optional[int] = None
    barrio_origen: Optional[str] = None
    direccion_origen: str
    latitud_origen: float
    longitud_origen: float
    destino_texto: Optional[str] = None
    estado: EstadoViaje
    precio_estimado: Optional[float] = None
    metodo_pago: MetodoPago
    radio_busqueda: Optional[float] = None
    creado_en: Optional[datetime] = None
    finalizado_en: Optional[datetime] = None
    
    # Campo dinámico devuelto por el SP de Radar
    distancia_metros: Optional[float] = None 
    
    # Datos adicionales para el cliente
    taxista_nombre: Optional[str] = None
    taxista_telefono: Optional[str] = None
    taxista_placa: Optional[str] = None
    traccar_device_id: Optional[str] = None

    # Beneficios y metadatos VIP
    es_prioridad_vip: bool = False
    tiempo_espera_min: int = 3
    preferencias_vip: List[str] = []
    paradas: List[Dict[str, Any]] = []

    class Config:
        from_attributes = True