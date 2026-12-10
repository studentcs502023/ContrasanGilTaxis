import hmac
import hashlib
from typing import Any, Dict
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from connections.database import get_db
from routers.suscripciones_vip import serviceSuscripcionesVip

router = APIRouter(
    prefix="/api/webhooks",
    tags=["Webhooks Wompi"],
)


def _extraer_valor_propiedad(data: Dict[str, Any], ruta: str) -> str:
    """Navega rutas tipo 'transaction.id' dentro de payload['data']."""
    actual: Any = data
    for parte in ruta.split("."):
        if isinstance(actual, dict):
            actual = actual.get(parte)
        else:
            return ""
    return "" if actual is None else str(actual)


def _verificar_firma_wompi(payload: Dict[str, Any], header_checksum: str | None) -> bool:
    """Verifica el checksum SHA-256 oficial de eventos Wompi usando WOMPI_EVENTS_SECRET."""
    cfg = serviceSuscripcionesVip.get_wompi_config()
    events_secret = cfg["events_secret"]
    if not events_secret:
        return True

    signature = payload.get("signature") or {}
    properties = signature.get("properties") or []
    checksum = (header_checksum or signature.get("checksum") or "").strip().lower()
    timestamp = payload.get("timestamp")
    data = payload.get("data") or {}

    if not properties or not checksum or timestamp is None:
        return False

    concatenado = "".join(_extraer_valor_propiedad(data, prop) for prop in properties)
    concatenado += f"{timestamp}{events_secret}"
    calculado = hashlib.sha256(concatenado.encode("utf-8")).hexdigest().lower()

    return hmac.compare_digest(calculado, checksum)


@router.post("/wompi", status_code=status.HTTP_200_OK)
async def webhook_wompi(
    request: Request,
    x_event_checksum: str | None = Header(default=None, alias="X-Event-Checksum"),
    db: Session = Depends(get_db),
):
    """
    Recibe notificaciones asíncronas de Wompi (transaction.updated),
    valida la firma con WOMPI_EVENTS_SECRET y activa el VIP si el pago fue APPROVED.
    """
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="JSON inválido.")

    if not _verificar_firma_wompi(payload, x_event_checksum):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Firma de evento Wompi inválida.")

    evento = payload.get("event")
    if evento != "transaction.updated":
        return {"ok": True, "ignorado": evento}

    tx = (payload.get("data") or {}).get("transaction") or {}
    referencia = tx.get("reference")
    estado_tx = tx.get("status")
    tx_id = tx.get("id")

    if not referencia:
        return {"ok": True, "motivo": "Evento sin referencia"}

    resultado = serviceSuscripcionesVip.procesar_evento_pago_wompi(
        db=db,
        referencia=referencia,
        nuevo_estado=estado_tx,
        wompi_transaction_id=tx_id,
    )
    return {"ok": True, **resultado}
