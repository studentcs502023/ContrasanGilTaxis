
import React, { useState, useEffect } from 'react';
import { cambiarEstadoServicio } from '../api/taxistasService';
import { obtenerPosicionesGps, obtenerPosicionTaxi } from '../api/traccarService';
import { obtenerDireccionPorCoordenadas } from '../api/geocodingService';
import { anunciarCarreraAceptada } from '../utils/vozTaxista';
import { BotonLogout } from './BotonLogout';
import { Bike, User, MapPin, ShieldCheck, CheckCircle, Navigation, Radio, ChevronDown, ChevronUp, Volume2, Zap, Route } from 'lucide-react';



export const PanelTaxista = ({

  perfilTaxista,

  miUbicacion, // Ubicación actual proveniente del radar/Traccar

  solicitudesCercanas = [],

  servicioActivo = null,      

  onAceptarCarrera,

  onFinalizarCarrera

}) => {

  const [estadoActual, setEstadoActual] = useState(
    (perfilTaxista?.estado || perfilTaxista?.estado_servicio || 'inactivo').toLowerCase()
  );

  const [cargandoEstado, setCargandoEstado] = useState(false);

  // Estados para almacenar las posiciones globales que llegan de Traccar
  const [posicionesGpsGlobales, setPosicionesGpsGlobales] = useState([]);
  const [mostrarDispositivosGps, setMostrarDispositivosGps] = useState(false);
  const [ubicacionLegible, setUbicacionLegible] = useState('');

  useEffect(() => {
    if (!miUbicacion?.lat || !miUbicacion?.lng) return;
    let activo = true;
    obtenerDireccionPorCoordenadas(miUbicacion.lat, miUbicacion.lng).then((dir) => {
      if (activo && dir) setUbicacionLegible(dir);
    });
    return () => { activo = false; };
  }, [miUbicacion?.lat, miUbicacion?.lng]);

  // Sincronizar el estado local
  useEffect(() => {
    const est = perfilTaxista?.estado || perfilTaxista?.estado_servicio;
    if (est) {
      setEstadoActual(est.toLowerCase());
    }
  }, [perfilTaxista]);



  // Manejar el cambio de estado (DISPONIBLE / INACTIVO)

  const handleToggleEstado = async () => {

    const taxistaId = perfilTaxista?.id || perfilTaxista?.usuario_id;

    if (!taxistaId) return;



    setCargandoEstado(true);

    const estadoParaBackend = estadoActual === 'disponible' ? 'inactivo' : 'disponible';



    try {

      await cambiarEstadoServicio(taxistaId, estadoParaBackend);

      setEstadoActual(estadoParaBackend);

    } catch (err) {

      console.error('Error al cambiar el estado:', err);

      alert('No se pudo cambiar el estado de disponibilidad.');

    } finally {

      setCargandoEstado(false);

    }

  };



  // Efecto para consultar periódicamente las posiciones de Traccar y mostrarlas en el frontend

  useEffect(() => {

    const consultarDatosTraccar = async () => {

      try {

        // 1. Obtener todas las posiciones generales desde el proxy de FastAPI/Traccar

        const posiciones = await obtenerPosicionesGps();

        console.log('📍 Posiciones GPS generales desde Traccar:', posiciones);

        setPosicionesGpsGlobales(posiciones || []);



        // 2. Opcional: Si el taxista tiene un ID específico, podemos consultar su posición unitaria

        const uniqueId = perfilTaxista?.placa || perfilTaxista?.id;

        if (uniqueId) {

          const posicionTaxiEspecifico = await obtenerPosicionTaxi(uniqueId);

          console.log(`🚗 Posición específica del taxi ${uniqueId}:`, posicionTaxiEspecifico);

        }

      } catch (error) {

        console.error('Error al consultar los servicios de Traccar en el panel:', error);

      }

    };



    // Consulta inicial al montar

    consultarDatosTraccar();



    // Intervalo de actualización cada 3 segundos para tiempo real
    const intervalo = setInterval(consultarDatosTraccar, 3000);



    return () => clearInterval(intervalo);

  }, [perfilTaxista]);



  return (

    <div className="absolute top-4 left-4 right-4 md:left-6 md:w-96 z-10 bg-slate-900/95 backdrop-blur-md border border-slate-800 p-4 rounded-2xl shadow-2xl text-white space-y-4">

     

      {/* 1. Encabezado y Selector de Estado */}

      <div className="flex items-center justify-between border-b border-slate-800 pb-3">

        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/logo-ferrari.jpg"
            alt="DOMICILIOS FERRARI"
            className="h-9 w-9 rounded-full object-cover border border-red-500/70 shrink-0"
          />
          <div className="min-w-0">
            <span className="text-[10px] font-black tracking-wider text-red-400 uppercase block leading-none mb-0.5">
              DOMICILIOS FERRARI
            </span>
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5 truncate">
              <Bike className="h-4 w-4 text-red-400 shrink-0" />
              {perfilTaxista?.conductor_nombre || perfilTaxista?.nombre || 'Domiciliario'}
            </h3>
            <span className="text-xs text-amber-400 font-mono font-semibold">
              Placa: {perfilTaxista?.placa || '---'}
            </span>
          </div>
        </div>



        {/* Botón Switch de Estado + Salir */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleToggleEstado}
            disabled={cargandoEstado || !!servicioActivo}
            className={`px-3 py-1.5 rounded-xl font-bold text-xs border transition-all duration-300 flex items-center gap-2 ${
              estadoActual === 'disponible'
                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/30'
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${estadoActual === 'disponible' ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'}`} />
            {cargandoEstado ? 'Cambiando...' : estadoActual === 'disponible' ? 'EN LÍNEA' : 'DESCONECTADO'}
          </button>
          <BotonLogout variante="icono" className="!p-1.5" />
        </div>

      </div>



      {/* 2. Ubicación actual del Taxista y Desplegable de Dispositivos GPS */}
      <div className="bg-slate-800/40 p-3 rounded-xl border border-slate-700/50 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Tu Ubicación Actual
            </p>
            {miUbicacion ? (
              <>
                <p className="text-xs font-semibold text-slate-100 truncate mt-0.5">
                  {ubicacionLegible || 'San Gil, Santander'}
                </p>
                <p className="text-[10px] text-slate-400 font-mono">
                  {miUbicacion.lat.toFixed(6)}, {miUbicacion.lng.toFixed(6)}
                </p>
              </>
            ) : (
              <p className="text-[11px] text-amber-500/80 font-mono mt-0.5 animate-pulse">
                Buscando señal GPS...
              </p>
            )}
          </div>

          {perfilTaxista?.modelo_vehiculo && (
            <span className="text-[10px] bg-slate-900/90 text-slate-300 border border-slate-700 px-2 py-1 rounded-lg shrink-0">
              {perfilTaxista.modelo_vehiculo}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMostrarDispositivosGps((prev) => !prev)}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-900 border border-slate-700/70 text-[11px] font-semibold text-slate-200 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-1.5 text-amber-300">
            <Radio className="h-3.5 w-3.5" />
            Ver dispositivos conectados a GPS San Gil
          </span>
          {mostrarDispositivosGps ? (
            <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>

        {mostrarDispositivosGps && (
          <div className="w-full bg-slate-900/90 p-2.5 rounded-lg border border-slate-800 text-[10px] text-slate-300 space-y-1.5">
            {posicionesGpsGlobales.length > 0 ? (
              <div className="max-h-28 overflow-y-auto space-y-1.5 font-mono pr-1">
                {posicionesGpsGlobales.map((pos, idx) => (
                  <div key={idx} className="flex justify-between items-center border-b border-slate-800/60 pb-1 last:border-0 last:pb-0">
                    <span className="text-slate-200 font-semibold flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      {pos.uniqueId || pos.deviceName || `ID: ${pos.deviceId || pos.id}`}
                    </span>
                    <span className="text-emerald-400 font-semibold">
                      {pos.latitude?.toFixed(6)}, {pos.longitude?.toFixed(6)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-500 italic text-center py-1">Sin posiciones recibidas de GPS San Gil.</p>
            )}
          </div>
        )}
      </div>



      {/* 3. VISTA DE SERVICIO EN CURSO */}

      {servicioActivo ? (

        <div className="bg-slate-800/80 border border-emerald-500/40 p-3.5 rounded-xl space-y-3">

          <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">

            <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">

              <User className="h-4 w-4" /> Cliente Asignado
              {servicioActivo.es_prioridad_vip && (
                <span
                  title="Los tiempos de espera solo aplican para zonas con poco tráfico"
                  className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded-full inline-flex items-center gap-1"
                >
                  <Zap className="h-3 w-3" /> VIP ({servicioActivo.tiempo_espera_min || 7} min espera · poco tráfico)
                </span>
              )}

            </span>

              <button
                type="button"
                onClick={() => anunciarCarreraAceptada(servicioActivo)}
                title="Escuchar dirección e indicaciones de la carrera"
                className="p-1.5 rounded-lg bg-slate-900/90 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-slate-700 transition-colors cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>

          </div>



          <div className="space-y-1.5 text-xs">

            <p className="text-slate-200 font-medium flex items-start gap-1.5">

              <MapPin className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />

              <span><strong className="text-slate-400">Origen:</strong> {servicioActivo.direccion_origen || 'Origen indicado'}</span>

            </p>

            <p className="text-slate-200 font-medium flex items-start gap-1.5">

              <Navigation className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />

              <span><strong className="text-slate-400">Destino:</strong> {servicioActivo.destino_texto || 'A convenir'}</span>

            </p>

            {Array.isArray(servicioActivo.paradas) && servicioActivo.paradas.length > 1 && (
              <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2 py-1">
                <strong>Paradas:</strong> {servicioActivo.paradas.map((p) => p.nombre).join(' → ')}
              </p>
            )}

            {Array.isArray(servicioActivo.preferencias_vip) && servicioActivo.preferencias_vip.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {servicioActivo.preferencias_vip.map((pref, i) => (
                  <span key={i} className="text-[10px] bg-amber-500/15 text-amber-200 border border-amber-500/30 px-2 py-0.5 rounded-full">
                    {pref}
                  </span>
                ))}
              </div>
            )}

          </div>



          <button

            onClick={() => onFinalizarCarrera && onFinalizarCarrera(servicioActivo.id)}

            className="w-full py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-lg"

          >

            <CheckCircle className="h-4 w-4" /> Finalizar Carrera

          </button>

        </div>

      ) : (

        /* 4. VISTA DE RADAR DE BÚSQUEDA Y SOLICITUDES CERCANAS */

        <div className="space-y-3">

          <div className="flex items-center justify-between text-xs text-slate-400">

            <span>Solicitudes en Radar (500m)</span>

            <span className="font-bold text-amber-400">{solicitudesCercanas.length} disponibles</span>

          </div>



          {estadoActual !== 'disponible' ? (

            <div className="p-3 bg-slate-800/50 rounded-xl text-center text-xs text-slate-400">

              Conéctate a internet ("EN LÍNEA") para empezar a recibir viajes cercanos en el radar.

            </div>

          ) : solicitudesCercanas.length === 0 ? (

            <div className="p-3 bg-slate-800/50 rounded-xl text-center text-xs text-slate-400 animate-pulse">

              Buscando pasajeros a menos de 500 metros...

            </div>

          ) : (

            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">

              {solicitudesCercanas.map((solicitud) => (

                <div
                  key={solicitud.id}
                  className={`p-3 rounded-xl border space-y-2 ${
                    solicitud.es_prioridad_vip
                      ? 'bg-amber-500/10 border-amber-500/50'
                      : 'bg-slate-800 border-slate-700'
                  }`}
                >

                  <div className="flex items-center justify-between gap-2">

                    <div className="space-y-0.5 min-w-0">

                      <div className="text-xs font-bold text-amber-400 flex items-center gap-1.5 flex-wrap">

                        <User className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                        <span className="truncate">{solicitud.direccion_origen}</span>
                        {solicitud.es_prioridad_vip && (
                          <span className="text-[10px] bg-amber-500 text-slate-950 font-extrabold px-1.5 py-0.5 rounded-full inline-flex items-center gap-1">
                            <Zap className="h-3 w-3" /> VIP FAST-TRACK
                          </span>
                        )}

                      </div>

                      <div className="text-[10px] text-slate-400">

                        A {Math.round(solicitud.distancia_metros || 150)}m • Espera: {solicitud.tiempo_espera_min || 3} min (solo poco tráfico)

                      </div>

                    </div>

                    <button

                      onClick={() => onAceptarCarrera(solicitud.id)}

                      className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold px-3 py-1.5 rounded-lg transition-colors shrink-0"

                    >

                      Aceptar

                    </button>

                  </div>

                  {Array.isArray(solicitud.preferencias_vip) && solicitud.preferencias_vip.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {solicitud.preferencias_vip.map((pref, i) => (
                        <span key={i} className="text-[10px] bg-slate-900/90 text-amber-200 border border-amber-500/30 px-2 py-0.5 rounded-full">
                          {pref}
                        </span>
                      ))}
                    </div>
                  )}

                  {Array.isArray(solicitud.paradas) && solicitud.paradas.length > 1 && (
                    <p className="text-[10px] text-slate-300 flex items-center gap-1">
                      <Route className="h-3 w-3 text-amber-400 shrink-0" />
                      <span>
                        <strong>Paradas:</strong> {solicitud.paradas.map((p) => p.nombre).join(' → ')}
                      </span>
                    </p>
                  )}

                </div>

              ))}

            </div>

          )}

        </div>

      )}

    </div>

  );

};



export default PanelTaxista; 

