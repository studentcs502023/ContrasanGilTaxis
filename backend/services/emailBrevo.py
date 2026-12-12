import os
import requests
from typing import Optional

BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email"


def _get_brevo_config() -> dict:
    return {
        "api_key": os.getenv("BREVO_API_KEY", "").strip(),
        "sender_email": os.getenv("BREVO_SENDER_EMAIL", "").strip(),
        "sender_name": os.getenv("BREVO_SENDER_NAME", "Taxis San Gil").strip() or "Taxis San Gil",
    }


def enviar_correo_brevo(
    destinatario_email: Optional[str],
    destinatario_nombre: str,
    asunto: str,
    html_contenido: str,
) -> bool:
    """
    Envía un correo transaccional mediante la API REST v3 de Brevo.
    No lanza excepción para no interrumpir flujos críticos si falta configuración.
    """
    if not destinatario_email or "@" not in destinatario_email:
        return False

    cfg = _get_brevo_config()
    if not cfg["api_key"] or not cfg["sender_email"]:
        print("⚠️ Brevo no configurado: falta BREVO_API_KEY o BREVO_SENDER_EMAIL.")
        return False

    payload = {
        "sender": {"name": cfg["sender_name"], "email": cfg["sender_email"]},
        "to": [{"email": destinatario_email.strip(), "name": destinatario_nombre or "Usuario"}],
        "subject": asunto,
        "htmlContent": html_contenido,
    }
    headers = {
        "accept": "application/json",
        "content-type": "application/json",
        "api-key": cfg["api_key"],
    }

    try:
        resp = requests.post(BREVO_ENDPOINT, json=payload, headers=headers, timeout=6.0)
        if resp.status_code in (200, 201, 202):
            return True
        print(f"⚠️ Brevo respondió HTTP {resp.status_code}: {resp.text}")
        return False
    except requests.RequestException as e:
        print(f"⚠️ Error al conectar con Brevo: {e}")
        return False


def enviar_correo_bienvenida(email: Optional[str], nombre: str, rol: str = "CLIENTE") -> bool:
    bloque_vip = ""
    if str(rol).upper() in ("CLIENTE", "PASAJERO"):
        bloque_vip = """
        <div style="background: #1e293b; border: 1px solid #f59e0b; border-radius: 10px; padding: 14px; margin: 16px 0;">
          <p style="color: #fbbf24; font-weight: bold; margin: 0 0 6px 0;">👑 ¿Quieres viajar como Pasajero VIP?</p>
          <p style="margin: 0; font-size: 13px; color: #e2e8f0; line-height: 1.5;">
            Desde el botón <strong>VIP</strong> en tu panel puedes activar tu membresía y disfrutar de:
            <strong>Fast-Track</strong> en hora pico, <strong>4 atajos en 1 clic</strong>, <strong>paradas múltiples</strong>,
            preferencias automáticas para el conductor, radio ampliado a <strong>4 km</strong> y hasta <strong>7 min de espera</strong>
            <em>(aplica solo para zonas con poco tráfico)</em>.
          </p>
        </div>
        """

    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; background: #0f172a; color: #f8fafc; padding: 24px; border-radius: 12px;">
      <h2 style="color: #fbbf24; margin-top: 0;">¡Bienvenido a Taxis San Gil, {nombre}!</h2>
      <p>Tu cuenta ha sido creada exitosamente con el rol <strong>{rol}</strong>.</p>
      <p>Ya puedes ingresar a la plataforma para solicitar taxis en tiempo real o gestionar tus servicios.</p>
      {bloque_vip}
      <hr style="border-color: #334155; margin: 20px 0;" />
      <p style="font-size: 12px; color: #94a3b8;">Taxis San Gil · Transporte seguro en San Gil, Santander.</p>
    </div>
    """
    return enviar_correo_brevo(email, nombre, "¡Bienvenido a Taxis San Gil!", html)


def enviar_correo_confirmacion_vip(
    email: Optional[str],
    nombre: str,
    referencia: str,
    monto_cop: float,
    dias: int,
    vip_hasta_texto: str,
) -> bool:
    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; background: #0f172a; color: #f8fafc; padding: 24px; border-radius: 12px;">
      <h2 style="color: #fbbf24; margin-top: 0;">👑 ¡Tu Pass VIP está Activo!</h2>
      <p>Hola <strong>{nombre}</strong>, confirmamos la aprobación de tu pago en Wompi:</p>
      <ul style="line-height: 1.7;">
        <li><strong>Referencia:</strong> {referencia}</li>
        <li><strong>Monto pagado:</strong> ${monto_cop:,.0f} COP</li>
        <li><strong>Duración:</strong> {dias} días</li>
        <li><strong>Vigente hasta:</strong> {vip_hasta_texto}</li>
      </ul>
      <p>Ya tienes activos: Fast-Track en hora pico, radio ampliado de 4 km, 4 atajos 1-Clic, paradas múltiples y 7 min de espera en zonas de poco tráfico.</p>
      <hr style="border-color: #334155; margin: 20px 0;" />
      <p style="font-size: 12px; color: #94a3b8;">Taxis San Gil · Gracias por viajar con nosotros.</p>
    </div>
    """
    return enviar_correo_brevo(email, nombre, "Confirmación de Membresía VIP - Taxis San Gil", html)


def enviar_correo_codigo_recuperacion(email: Optional[str], nombre: str, codigo: str) -> bool:
    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; background: #0f172a; color: #f8fafc; padding: 24px; border-radius: 12px;">
      <h2 style="color: #fbbf24; margin-top: 0;">Recuperación de Contraseña</h2>
      <p>Hola <strong>{nombre}</strong>, recibimos una solicitud para restablecer tu contraseña en Taxis San Gil.</p>
      <p>Tu código de verificación (válido por 15 minutos) es:</p>
      <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #fbbf24; background: #1e293b; padding: 14px; text-align: center; border-radius: 8px; margin: 16px 0;">
        {codigo}
      </div>
      <p style="font-size: 12px; color: #94a3b8;">Si no solicitaste este cambio, puedes ignorar este mensaje.</p>
    </div>
    """
    return enviar_correo_brevo(email, nombre, "Código para restablecer tu contraseña - Taxis San Gil", html)
