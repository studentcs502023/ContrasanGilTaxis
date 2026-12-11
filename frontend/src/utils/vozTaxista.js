const limpiarCoordenadasParaVoz = (texto) => {
  if (!texto) return '';
  const sinCoords = String(texto).replace(/\(\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+\s*\)/g, '').trim();
  if (/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(sinCoords)) {
    return 'el punto marcado en el mapa';
  }
  return sinCoords || 'el punto marcado en el mapa';
};

export const hablarTexto = (texto) => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !texto) {
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(texto);
    utterance.lang = 'es-CO';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voces = window.speechSynthesis.getVoices?.() || [];
    const vozEspanol =
      voces.find((v) => v.lang?.toLowerCase() === 'es-co') ||
      voces.find((v) => v.lang?.toLowerCase().startsWith('es'));
    if (vozEspanol) {
      utterance.voice = vozEspanol;
    }

    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    console.warn('No se pudo reproducir la síntesis de voz:', err);
    return false;
  }
};

export const anunciarCarreraAceptada = (viaje) => {
  if (!viaje) return false;

  const origen = limpiarCoordenadasParaVoz(viaje.direccion_origen);
  const paradas = Array.isArray(viaje.paradas) && viaje.paradas.length > 0
    ? viaje.paradas.map((p) => p.nombre).filter(Boolean)
    : [];

  let mensaje = `Carrera aceptada. Recoger al pasajero en ${origen}.`;

  if (paradas.length > 1) {
    mensaje += ` Ruta con paradas en: ${paradas.join(', y luego ')}.`;
  } else if (viaje.destino_texto && viaje.destino_texto !== 'A convenir') {
    mensaje += ` Destino: ${viaje.destino_texto}.`;
  } else {
    mensaje += ' Destino a convenir con el pasajero.';
  }

  if (viaje.es_prioridad_vip) {
    mensaje += ` Pasajero VIP, tiempo de espera de ${viaje.tiempo_espera_min || 7} minutos.`;
  }

  if (Array.isArray(viaje.preferencias_vip) && viaje.preferencias_vip.length > 0) {
    mensaje += ` Nota: ${viaje.preferencias_vip.join(', ')}.`;
  }

  return hablarTexto(mensaje);
};
