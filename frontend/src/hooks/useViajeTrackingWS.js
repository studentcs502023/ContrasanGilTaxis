import { useState, useEffect, useRef } from 'react';

const getWsBaseUrl = () => {
  const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api';
  const rootHttp = apiBase.replace(/\/api\/?$/, '');
  return rootHttp.replace(/^http/i, 'ws');
};

export const useViajeTrackingWS = (viajeId, activo = true) => {
  const [rutaCoords, setRutaCoords] = useState([]);
  const [posicionActual, setPosicionActual] = useState(null);
  const [viajeFinalizado, setViajeFinalizado] = useState(false);

  const lastTimestampRef = useRef(null);
  const reconnectTimerRef = useRef(null);

  useEffect(() => {
    setRutaCoords([]);
    setPosicionActual(null);
    setViajeFinalizado(false);
    lastTimestampRef.current = null;

    if (!viajeId || !activo) return;

    let montado = true;
    let ws = null;
    let finalizadoLocal = false;

    const conectar = () => {
      if (!montado || finalizadoLocal) return;

      const wsBase = getWsBaseUrl();
      const query = lastTimestampRef.current
        ? `?desde=${encodeURIComponent(lastTimestampRef.current)}`
        : '';
      ws = new WebSocket(`${wsBase}/ws/viajes/${viajeId}${query}`);

      ws.onmessage = (event) => {
        if (!montado) return;
        try {
          const data = JSON.parse(event.data);

          if (data.type === 'HISTORY' && Array.isArray(data.positions)) {
            if (data.positions.length > 0) {
              setRutaCoords((prev) => {
                const nuevos = data.positions.map((p) => ({ lat: p.lat, lng: p.lng }));
                return lastTimestampRef.current ? [...prev, ...nuevos] : nuevos;
              });
              const ultimo = data.positions[data.positions.length - 1];
              setPosicionActual(ultimo);
              if (ultimo.timestamp) lastTimestampRef.current = ultimo.timestamp;
            }
          } else if (data.type === 'POSITION') {
            const punto = {
              lat: data.lat,
              lng: data.lng,
              course: data.course || 0,
              speed: data.speed || 0,
              timestamp: data.timestamp,
            };
            setPosicionActual(punto);
            setRutaCoords((prev) => [...prev, { lat: data.lat, lng: data.lng }]);
            if (data.timestamp) lastTimestampRef.current = data.timestamp;
          } else if (data.type === 'TRIP_FINISHED') {
            finalizadoLocal = true;
            setViajeFinalizado(true);
            ws?.close();
          }
        } catch (err) {
          console.error('Error parseando mensaje WS de viaje:', err);
        }
      };

      ws.onclose = () => {
        if (montado && !finalizadoLocal) {
          reconnectTimerRef.current = setTimeout(conectar, 3000);
        }
      };
    };

    conectar();

    return () => {
      montado = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (ws && ws.readyState <= WebSocket.OPEN) {
        ws.close();
      }
    };
  }, [viajeId, activo]);

  return { rutaCoords, posicionActual, viajeFinalizado };
};

export default useViajeTrackingWS;
