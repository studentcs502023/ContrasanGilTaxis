import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin, Crosshair, Compass } from 'lucide-react';
import { obtenerPerfilTaxista } from '../api/taxistasService';

const crearCirculoGeoJSON = (lat, lng, radioMetros = 500, puntos = 64) => {
  if (!lat || !lng) return null;
  const coords = [];
  const km = radioMetros / 1000;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;

  for (let i = 0; i < puntos; i++) {
    const angulo = (i * 360) / puntos;
    const theta = (angulo * Math.PI) / 180;
    const latPuntoRad = Math.asin(
      Math.sin(latRad) * Math.cos(km / 6371) +
        Math.cos(latRad) * Math.sin(km / 6371) * Math.cos(theta)
    );
    const lngPuntoRad =
      lngRad +
      Math.atan2(
        Math.sin(theta) * Math.sin(km / 6371) * Math.cos(latRad),
        Math.cos(km / 6371) - Math.sin(latRad) * Math.sin(latPuntoRad)
      );
    coords.push([(lngPuntoRad * 180) / Math.PI, (latPuntoRad * 180) / Math.PI]);
  }
  coords.push(coords[0]);

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [coords],
        },
      },
    ],
  };
};

export const MapaSanGil = ({
  modo = 'taxista', // 'taxista' o 'pasajero'
  
  // Props para el Taxista
  usuarioIdTaxista,
  taxistaLat,
  taxistaLng,
  mostrarRadar = true,
  radioMetros = 500,
  solicitudesCercanas = [], 
  
  // Props para el Pasajero
  ubicacionPasajero = null, // { lat, lng } desde useGeolocation
  datosTaxiAsignado = null, // { lat, lng, course, placa } si hay un taxi asignado
  taxisGps = [],
  rutaRecorrido = [],

  onSelectUbicacion,
}) => {
  const mapContainer = useRef(null);
  const map = useRef(null);

  const taxiMarkerRef = useRef(null);
  const pasajeroMarkerRef = useRef(null);
  const solicitudesMarkersRef = useRef({});
  const taxisGpsMarkersRef = useRef({});

  const [mapListo, setMapListo] = useState(false);
  const [placaTaxista, setPlacaTaxista] = useState('');
  const [siguiendoTaxi, setSiguiendoTaxi] = useState(true);
  const [siguiendoUsuario, setSiguiendoUsuario] = useState(true);
  const [vista3D, setVista3D] = useState(false);

  const SAN_GIL_CENTRO = { lat: 6.555, lng: -73.136 };
  
  // El centro del mapa depende de quién lo esté usando
  const currentLat = modo === 'taxista' 
    ? (Number(taxistaLat) || SAN_GIL_CENTRO.lat) 
    : (ubicacionPasajero?.lat || SAN_GIL_CENTRO.lat);
  const currentLng = modo === 'taxista' 
    ? (Number(taxistaLng) || SAN_GIL_CENTRO.lng) 
    : (ubicacionPasajero?.lng || SAN_GIL_CENTRO.lng);

  useEffect(() => {
    let isMounted = true;
    const cargarPlacaTaxista = async () => {
      if (!usuarioIdTaxista || modo !== 'taxista') return;
      try {
        const perfil = await obtenerPerfilTaxista(usuarioIdTaxista);
        if (isMounted && perfil?.placa) {
          setPlacaTaxista(perfil.placa);
        }
      } catch (error) {
        console.error('Error al obtener perfil del taxista:', error);
      }
    };
    cargarPlacaTaxista();
    return () => { isMounted = false; };
  }, [usuarioIdTaxista, modo]);

  useEffect(() => {
    if (map.current) return;

    map.current = new maplibregl.Map({
      container: mapContainer.current,
      style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
      center: [currentLng, currentLat],
      zoom: 15,
      minZoom: 11,
      maxZoom: 20,
      maxPitch: 75,
      dragPan: true,
      dragRotate: true,
      touchZoomRotate: true,
      touchPitch: true,
      pitchWithRotate: true,
    });

    map.current.addControl(
      new maplibregl.NavigationControl({
        visualizePitch: true,
        showCompass: true,
        showZoom: true,
      }),
      'top-right'
    );

    map.current.on('load', () => {
      if (!map.current) return;
      map.current.resize();
      setMapListo(true);

      map.current.addSource('radar-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.current.addLayer({
        id: 'radar-fill-layer',
        type: 'fill',
        source: 'radar-source',
        paint: {
          'fill-color': '#f59e0b',
          'fill-opacity': 0.15,
        },
      });

      map.current.addLayer({
        id: 'radar-stroke-layer',
        type: 'line',
        source: 'radar-source',
        paint: {
          'line-color': '#fbbf24',
          'line-width': 2,
          'line-dasharray': [2, 2],
        },
      });

      if (modo === 'taxista' && mostrarRadar) {
        const geojson = crearCirculoGeoJSON(currentLat, currentLng, radioMetros);
        if (geojson) map.current.getSource('radar-source').setData(geojson);
      }

      map.current.addSource('viaje-ruta-source', {
        type: 'geojson',
        data: {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [] },
        },
      });

      map.current.addLayer({
        id: 'viaje-ruta-layer',
        type: 'line',
        source: 'viaje-ruta-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#f59e0b',
          'line-width': 4,
          'line-opacity': 0.9,
        },
      });
    });

    map.current.on('dragstart', () => {
      setSiguiendoTaxi(false);
      setSiguiendoUsuario(false);
    });

    map.current.on('pitchstart', () => {
      setSiguiendoTaxi(false);
      setSiguiendoUsuario(false);
    });

    map.current.on('click', (e) => {
      if (onSelectUbicacion) {
        onSelectUbicacion({ lat: e.lngLat.lat, lng: e.lngLat.lng });
      }
    });

    return () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    };
  }, []); 

  // Marcador para el Pasajero (Mostrar solo en modo 'pasajero')
  // Marcador para el Pasajero (Visible para el pasajero o para el taxista si hay una carrera activa)
  useEffect(() => {
    if (!map.current || !mapListo) return;

    // Si es modo taxista, necesitamos que reciba las coordenadas del pasajero de la carrera activa
    const mostrarPasajero = (modo === 'pasajero' && ubicacionPasajero) || (modo === 'taxista' && ubicacionPasajero);

    if (!mostrarPasajero) {
      if (pasajeroMarkerRef.current) {
        pasajeroMarkerRef.current.remove();
        pasajeroMarkerRef.current = null;
      }
      return;
    }

    const lat = Number(ubicacionPasajero?.lat);
    const lng = Number(ubicacionPasajero?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const coords = [lng, lat];

    if (!pasajeroMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'flex items-center justify-center w-10 h-10 z-50 cursor-pointer select-none';
      el.innerHTML = `
        <div class="flex items-center justify-center w-10 h-10 bg-blue-600 rounded-full border-2 border-white shadow-xl text-xl animate-bounce" title="Ubicación del Pasajero">
          👤
        </div>
      `;
      pasajeroMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map.current);
    } else {
      pasajeroMarkerRef.current.setLngLat(coords);
    }

    if (modo === 'pasajero' && !datosTaxiAsignado && siguiendoUsuario) {
      map.current.easeTo({ center: coords, duration: 700 });
    }
  }, [ubicacionPasajero, mapListo, modo, datosTaxiAsignado, siguiendoUsuario]);
  // Marcador para el Taxi y Radar (Movimiento en tiempo real)
  useEffect(() => {
    if (!map.current || !mapListo) return;

    // Determinar si se debe mostrar el taxi (El taxista ve su propio taxi, el pasajero lo ve si hay uno asignado)
    const mostrarTaxi = modo === 'taxista' || (modo === 'pasajero' && datosTaxiAsignado);

    if (!mostrarTaxi) {
      if (taxiMarkerRef.current) {
        taxiMarkerRef.current.remove();
        taxiMarkerRef.current = null;
      }
      return;
    }

    const taxiLat = Number(modo === 'taxista' ? currentLat : datosTaxiAsignado.lat);
    const taxiLng = Number(modo === 'taxista' ? currentLng : datosTaxiAsignado.lng);
    if (!Number.isFinite(taxiLat) || !Number.isFinite(taxiLng)) return;
    const coords = [taxiLng, taxiLat];

    if (!taxiMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'relative flex items-center justify-center w-10 h-10 z-50 cursor-pointer select-none';
      el.innerHTML = `
        <span class="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 animate-ping"></span>
        <span data-taxi-icon="true" class="relative flex items-center justify-center w-9 h-9 bg-slate-950 border-2 border-red-500 rounded-full shadow-2xl text-red-400 transition-transform duration-300">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>
        </span>
      `;
      taxiMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map.current);
    } else {
      taxiMarkerRef.current.setLngLat(coords);
    }

    const rumbo = Number(datosTaxiAsignado?.course || 0);
    const iconEl = taxiMarkerRef.current.getElement()?.querySelector('[data-taxi-icon="true"]');
    if (iconEl && Number.isFinite(rumbo)) {
      iconEl.style.transform = `rotate(${rumbo}deg)`;
    }

    // Centrar el mapa suavemente solo si el usuario no movió el mapa manualmente
    if (siguiendoTaxi && ((modo === 'taxista' && taxistaLat && taxistaLng) || (modo === 'pasajero' && datosTaxiAsignado))) {
      map.current.easeTo({ center: coords, duration: 700 });
    }

    // Actualizar el radar si el usuario es conductor (taxista)
    if (map.current.getSource('radar-source')) {
      if (modo === 'taxista' && mostrarRadar) {
        const geojsonRadar = crearCirculoGeoJSON(currentLat, currentLng, radioMetros);
        if (geojsonRadar) map.current.getSource('radar-source').setData(geojsonRadar);
      } else {
        map.current.getSource('radar-source').setData({
          type: 'FeatureCollection',
          features: [],
        });
      }
    }
  }, [currentLat, currentLng, mostrarRadar, radioMetros, mapListo, modo, datosTaxiAsignado]);

  // Marcador para las solicitudes cercanas (Mostrar solo en modo 'taxista')
  useEffect(() => {
    if (!map.current || !mapListo || modo !== 'taxista') return;

    const idsActuales = new Set();

    if (Array.isArray(solicitudesCercanas) && solicitudesCercanas.length > 0) {
      solicitudesCercanas.forEach((item) => {
        const itemId = item.id ?? item.deviceId ?? item.device_id ?? item.solicitudId;
        if (itemId === undefined || itemId === null) return;

        idsActuales.add(String(itemId));
        const lat = Number(item.latitude ?? item.latitud ?? item.lat);
        const lng = Number(item.longitude ?? item.longitud ?? item.lng);

        if (isNaN(lat) || isNaN(lng)) return;

        if (solicitudesMarkersRef.current[itemId]) {
          solicitudesMarkersRef.current[itemId].setLngLat([lng, lat]);
        } else {
          const el = document.createElement('div');
          el.className = 'flex items-center justify-center w-10 h-10 z-40 cursor-pointer select-none';
          el.innerHTML = `
            <div class="flex items-center justify-center w-10 h-10 bg-blue-600 rounded-full border-2 border-white shadow-xl text-xl">
              🧑
            </div>
          `;
          const marker = new maplibregl.Marker({ element: el })
            .setLngLat([lng, lat])
            .addTo(map.current);

          solicitudesMarkersRef.current[itemId] = marker;
        }
      });
    }

    Object.keys(solicitudesMarkersRef.current).forEach((id) => {
      if (!idsActuales.has(id)) {
        solicitudesMarkersRef.current[id].remove();
        delete solicitudesMarkersRef.current[id];
      }
    });
  }, [solicitudesCercanas, mapListo, modo]);

  // Marcadores de todos los taxis activos de Traccar en modo 'pasajero' (cuando no hay taxi asignado)
  useEffect(() => {
    if (!map.current || !mapListo) return;

    const mostrarFlota = modo === 'pasajero' && !datosTaxiAsignado && Array.isArray(taxisGps);
    const idsActivos = new Set();

    if (mostrarFlota) {
      taxisGps.forEach((taxi) => {
        const lat = Number(taxi.latitude ?? taxi.latitud);
        const lng = Number(taxi.longitude ?? taxi.longitud);
        const id = String(taxi.uniqueId || taxi.identificador || taxi.deviceId || taxi.id || '');
        if (!id || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

        idsActivos.add(id);
        if (taxisGpsMarkersRef.current[id]) {
          taxisGpsMarkersRef.current[id].setLngLat([lng, lat]);
        } else {
          const el = document.createElement('div');
          el.className = 'flex items-center justify-center w-8 h-8 z-30 select-none transition-all duration-500';
          el.innerHTML = `
            <span class="flex items-center justify-center w-8 h-8 bg-slate-950/90 border border-red-500 rounded-full shadow-lg text-red-400" title="Moto ${taxi.deviceName || id}">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>
            </span>
          `;
          taxisGpsMarkersRef.current[id] = new maplibregl.Marker({ element: el })
            .setLngLat([lng, lat])
            .addTo(map.current);
        }
      });
    }

    Object.keys(taxisGpsMarkersRef.current).forEach((id) => {
      if (!idsActivos.has(id)) {
        taxisGpsMarkersRef.current[id].remove();
        delete taxisGpsMarkersRef.current[id];
      }
    });
  }, [taxisGps, datosTaxiAsignado, mapListo, modo]);

  // Actualizar polilínea del recorrido en vivo
  useEffect(() => {
    if (!map.current || !mapListo) return;
    const src = map.current.getSource('viaje-ruta-source');
    if (!src) return;

    const coordsLinea = Array.isArray(rutaRecorrido)
      ? rutaRecorrido
          .filter((p) => Number.isFinite(Number(p.lng)) && Number.isFinite(Number(p.lat)))
          .map((p) => [Number(p.lng), Number(p.lat)])
      : [];

    src.setData({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: coordsLinea,
      },
    });
  }, [rutaRecorrido, mapListo]);

  const toggleAngulo3D = () => {
    const nuevo = !vista3D;
    setVista3D(nuevo);
    map.current?.easeTo({
      pitch: nuevo ? 55 : 0,
      bearing: nuevo ? -20 : 0,
      duration: 600,
    });
  };

  return (
    <div className="w-full h-full relative touch-none">
      <div ref={mapContainer} className="w-full h-full" />

      <div className="absolute bottom-16 left-4 z-40 flex flex-wrap items-center gap-2">
        {modo === 'pasajero' && ubicacionPasajero && !siguiendoUsuario && (
          <button
            type="button"
            onClick={() => {
              setSiguiendoUsuario(true);
              map.current?.easeTo({
                center: [Number(ubicacionPasajero.lng), Number(ubicacionPasajero.lat)],
                zoom: 16,
                duration: 600,
              });
            }}
            className="px-3 py-1.5 rounded-full bg-blue-600/95 hover:bg-blue-500 text-white border border-blue-400/60 text-xs font-bold shadow-lg backdrop-blur-md cursor-pointer transition-colors inline-flex items-center gap-1.5"
          >
            <MapPin className="h-3.5 w-3.5" /> Centrar en mí
          </button>
        )}

        {!siguiendoTaxi && ((modo === 'taxista' && taxistaLat && taxistaLng) || (modo === 'pasajero' && datosTaxiAsignado)) && (
          <button
            type="button"
            onClick={() => {
              setSiguiendoTaxi(true);
              const targetLng = modo === 'taxista' ? currentLng : datosTaxiAsignado.lng;
              const targetLat = modo === 'taxista' ? currentLat : datosTaxiAsignado.lat;
              map.current?.easeTo({ center: [targetLng, targetLat], duration: 600 });
            }}
            className="px-3 py-1.5 rounded-full bg-slate-900/95 hover:bg-red-600 hover:text-white text-red-400 border border-red-500/50 text-xs font-bold shadow-lg backdrop-blur-md cursor-pointer transition-colors inline-flex items-center gap-1.5"
          >
            <Crosshair className="h-3.5 w-3.5" /> Centrar en la moto
          </button>
        )}

        <button
          type="button"
          onClick={toggleAngulo3D}
          title="Cambiar ángulo de vista del mapa (2D / 3D)"
          className={`px-3 py-1.5 rounded-full text-xs font-bold border shadow-lg backdrop-blur-md cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
            vista3D
              ? 'bg-red-600 text-white border-red-400'
              : 'bg-slate-900/95 hover:bg-slate-800 text-slate-200 border-slate-700'
          }`}
        >
          <Compass className="h-3.5 w-3.5" /> {vista3D ? 'Vista 2D' : 'Vista 3D'}
        </button>
      </div>
    </div>
  );
};

export default MapaSanGil;