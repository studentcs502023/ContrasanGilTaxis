import { useState, useEffect } from 'react';

// Coordenadas oficiales de San Gil, Santander
const SAN_GIL_CENTRO = { lat: 6.5550, lng: -73.1360 };

export const useGeolocation = () => {
  const [ubicacion, setUbicacion] = useState(SAN_GIL_CENTRO);
  const [telemetria, setTelemetria] = useState({ speed: 0, course: 0, accuracy: 0 });
  const [esGpsReal, setEsGpsReal] = useState(false);

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('La geolocalización no está soportada.');
      setCargando(false);
      return;
    }

    const validarYEstablecerUbicacion = (posicion) => {
      const { latitude, longitude, speed, heading, accuracy } = posicion.coords;

      // 🛑 FILTRO ANTI-PIEDECUESTA / BUCARAMANGA Y LECTURAS IP MUY IMPRECISAS
      // Rango geográfico válido alrededor de San Gil y precisión <= 1500m
      const fueraDeSanGil =
        latitude > 6.65 || latitude < 6.45 || longitude < -73.30 || longitude > -73.00;
      const lecturaMuyImprecisa = Number.isFinite(accuracy) && accuracy > 1500;

      console.info(
        `📡 GPS navegador: lat=${latitude}, lng=${longitude}, accuracy=${Math.round(accuracy || 0)}m`
      );

      if (fueraDeSanGil || lecturaMuyImprecisa) {
        console.warn(
          `GPS descartado (${fueraDeSanGil ? 'fuera de San Gil' : `accuracy ${Math.round(accuracy)}m`}). Manteniendo centro de San Gil.`
        );
        setUbicacion(SAN_GIL_CENTRO);
        setEsGpsReal(false);
      } else {
        setUbicacion({ lat: latitude, lng: longitude });
        setTelemetria({
          speed: speed && Number.isFinite(speed) ? Math.round(speed * 3.6) : 0,
          course: heading && Number.isFinite(heading) ? Math.round(heading) : 0,
          accuracy: accuracy && Number.isFinite(accuracy) ? Math.round(accuracy) : 0,
        });
        setEsGpsReal(true);
      }
      setCargando(false);
    };

    const manejarError = (err) => {
      // Si expira o la deniega, usamos San Gil por defecto sin bloquear la app
      console.info('GPS del navegador no disponible/expirado. Asignando centro de San Gil.');
      setError(err.message);
      setUbicacion(SAN_GIL_CENTRO);
      setEsGpsReal(false);
      setCargando(false);
    };

    // Alta precisión para obtener 6+ decimales reales desde GPS móvil
    const opciones = {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 5000,
    };

    const watchId = navigator.geolocation.watchPosition(
      validarYEstablecerUbicacion,
      manejarError,
      opciones
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  return { ubicacion, telemetria, esGpsReal, cargando, error, setUbicacion };
};