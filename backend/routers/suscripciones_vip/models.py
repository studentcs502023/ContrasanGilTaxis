from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from enum import Enum


class MetodoPagoVip(str, Enum):
    EFECTIVO = "EFECTIVO"
    NEQUI = "NEQUI"
    DAVIPLATA = "DAVIPLATA"
    WOMPI = "WOMPI"


# --- ESQUEMAS DE PASAJERO ---

class PasajeroBase(BaseModel):
    barrio_frecuente: Optional[str] = Field(None, max_length=100)
    latitud: Optional[float] = Field(6.5550, ge=-90, le=90, description="Latitud GPS actual")
    longitud: Optional[float] = Field(-73.1360, ge=-180, le=180, description="Longitud GPS actual")


class PasajeroCreate(PasajeroBase):
    usuario_id: int = Field(..., gt=0)


class PasajeroUbicacionUpdate(BaseModel):
    latitud: float = Field(..., ge=-90, le=90)
    longitud: float = Field(..., ge=-180, le=180)


class PasajeroResponse(PasajeroBase):
    usuario_id: int
    es_vip: bool = False
    vip_hasta: Optional[datetime] = None

    class Config:
        from_attributes = True


# --- ESQUEMAS DE SUSCRIPCIÓN VIP ---

class SuscripcionVipCreate(BaseModel):
    pasajero_id: int = Field(..., gt=0, description="ID del usuario pasajero")
    monto_pagado: float = Field(..., gt=0, description="Monto abonado por la suscripción")
    metodo_pago: MetodoPagoVip = MetodoPagoVip.EFECTIVO
    dias_activados: int = Field(30, gt=0, description="Cantidad de días de membresía a activar")


class SuscripcionVipActivateSelf(BaseModel):
    metodo_pago: MetodoPagoVip = MetodoPagoVip.NEQUI
    dias_activados: int = Field(30, gt=0, le=365)


class IniciarPagoVipRequest(BaseModel):
    plan_id: str = Field("VIP_30_DIAS", max_length=50)


class IniciarPagoVipResponse(BaseModel):
    public_key: str
    reference: str
    amount_in_cents: int
    currency: str = "COP"
    signature_integrity: str
    plan_id: str
    monto_cop: float
    dias_activados: int


class SuscripcionVipResponse(BaseModel):
    id: int
    pasajero_id: int
    monto_pagado: float
    metodo_pago: MetodoPagoVip
    dias_activados: int
    fecha_inicio: datetime
    fecha_fin: datetime
    registrado_por_admin_id: Optional[int] = None
    creado_en: datetime

    class Config:
        from_attributes = True


# --- PREFERENCIAS Y RUTAS VIP ---

class PreferenciasVipSchema(BaseModel):
    mascota_pequena: bool = False
    baul_amplio: bool = False
    adulto_mayor: bool = False
    viaje_silencio: bool = False


class ParadaRuta(BaseModel):
    orden: int = Field(..., ge=1)
    nombre: str = Field(..., max_length=100)
    direccion: Optional[str] = Field(None, max_length=150)
    lat: Optional[float] = Field(None, ge=-90, le=90)
    lng: Optional[float] = Field(None, ge=-180, le=180)


class RutaVipCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=80)
    tipo_express: str = Field("RUTA", pattern="^(CASA|TRABAJO|ESTUDIO|FAVORITO|RUTA)$")
    origen_texto: Optional[str] = Field(None, max_length=150)
    origen_lat: Optional[float] = Field(None, ge=-90, le=90)
    origen_lng: Optional[float] = Field(None, ge=-180, le=180)
    paradas: List[ParadaRuta] = Field(..., min_length=1)


class RutaVipResponse(BaseModel):
    id: int
    pasajero_id: int
    nombre: str
    tipo_express: str
    origen_texto: Optional[str] = None
    origen_lat: Optional[float] = None
    origen_lng: Optional[float] = None
    paradas: List[ParadaRuta] = []
    creado_en: Optional[datetime] = None


class ViajeExpressRequest(BaseModel):
    latitud_origen: Optional[float] = Field(None, ge=-90, le=90)
    longitud_origen: Optional[float] = Field(None, ge=-180, le=180)
    barrio_origen: Optional[str] = Field("Centro", max_length=100)
    alcance_global: bool = True


class EstadoVipCompletoResponse(BaseModel):
    es_vip: bool = False
    vip_hasta: Optional[datetime] = None
    vip_cancelacion_programada: bool = False
    vip_cancelado_en: Optional[datetime] = None
    dias_restantes: Optional[int] = None
    puede_cancelar_ahora: bool = False
    fecha_habilitada_cancelacion: Optional[datetime] = None
    radio_busqueda_m: int = 1500
    tiempo_espera_min: int = 3
    fast_track_activo: bool = False
    preferencias: PreferenciasVipSchema = PreferenciasVipSchema()
    rutas_guardadas: List[RutaVipResponse] = []
