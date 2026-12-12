import React, { useState, useRef, useEffect } from 'react';
import { buscarDireccionSanGil, obtenerDireccionPorCoordenadas } from '../api/geocodingService';
import { BotonLogout } from './BotonLogout';
import { MapPin, Navigation, Search, Loader2, X, Car, User, PhoneCall, RefreshCw, Star, Bookmark, ShieldCheck, Crown, Zap, Home, Briefcase, Clock, GraduationCap, Route } from 'lucide-react';

export const PanelCliente = ({
  perfilPasajero,
  favoritas = [],
  miUbicacion,
  onDestinoSeleccionado,
  onSolicitarTaxi,
  cargandoSolicitud = false,
  servicioActivo = null,
  posicionTaxiEnVivo = null, 
  onCancelarSolicitud,
  onForzarSanGil,
  estadoVip = null,
  onAbrirVip,
  onViajeExpress,
}) => {
  const [busqueda, setBusqueda] = useState('');
  const [sugerencias, setSugerencias] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [destinoConfirmado, setDestinoConfirmado] = useState(null);
  const [direccionOrigenLegible, setDireccionOrigenLegible] = useState('');
  const [modoVipPedido, setModoVipPedido] = useState('atajos'); // 'atajos' | 'paradas' (mutuamente excluyentes)
  const [ultimoPedidoGlobal, setUltimoPedidoGlobal] = useState(false);
  const [rutaParadasId, setRutaParadasId] = useState(null);

  const rutasExpress = (estadoVip?.rutas_guardadas || []).filter((r) =>
    ['CASA', 'TRABAJO', 'ESTUDIO', 'FAVORITO'].includes(r.tipo_express)
  );
  const rutasMultiples = (estadoVip?.rutas_guardadas || []).filter((r) => r.tipo_express === 'RUTA');
  const rutaParadasActiva =
    modoVipPedido === 'paradas'
      ? rutasMultiples.find((r) => String(r.id) === String(rutaParadasId)) || null
      : null;

  const debounceTimer = useRef(null);

  useEffect(() => {
    if (!miUbicacion?.lat || !miUbicacion?.lng) return;
    let activo = true;
    obtenerDireccionPorCoordenadas(miUbicacion.lat, miUbicacion.lng).then((dir) => {
      if (activo && dir) {
        setDireccionOrigenLegible(dir);
      }
    });
    return () => { activo = false; };
  }, [miUbicacion?.lat, miUbicacion?.lng]);

  const handleInputChange = (e) => {
    const valor = e.target.value;
    setBusqueda(valor);

    if (valor.trim() === '') {
      setDestinoConfirmado(null);
      setSugerencias([]);
      if (onDestinoSeleccionado) onDestinoSeleccionado(null);
      return;
    }

    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (valor.trim().length >= 3) {
      setCargando(true);
      debounceTimer.current = setTimeout(async () => {
        const resultados = await buscarDireccionSanGil(valor);
        setSugerencias(resultados || []);
        setCargando(false);
      }, 1000);
    } else {
      setSugerencias([]);
      setCargando(false);
    }
  };

  const seleccionarSugerencia = (lugar) => {
    const nombreLugar = lugar.nombre.split(',')[0];
    setBusqueda(nombreLugar);
    setSugerencias([]);
    setDestinoConfirmado(lugar);
    if (onDestinoSeleccionado) {
      onDestinoSeleccionado({
        lat: lugar.lat,
        lng: lugar.lng,
        texto: nombreLugar,
        barrio: lugar.barrio || perfilPasajero?.barrio_frecuente || 'Centro'
      });
    }
  };

  const seleccionarFavorita = (fav) => {
    setBusqueda(fav.direccion_texto);
    setSugerencias([]);
    setDestinoConfirmado({ lat: fav.latitud, lng: fav.longitud, nombre: fav.direccion_texto, barrio: fav.barrio });
    if (onDestinoSeleccionado) {
      onDestinoSeleccionado({
        lat: fav.latitud,
        lng: fav.longitud,
        texto: fav.direccion_texto,
        barrio: fav.barrio || perfilPasajero?.barrio_frecuente || 'Centro'
      });
    }
  };

  const limpiarDestino = () => {
    setBusqueda('');
    setSugerencias([]);
    setDestinoConfirmado(null);
    if (onDestinoSeleccionado) onDestinoSeleccionado(null);
  };

  // 🔴 NUEVO: Modificamos la función para que acepte si es global o no
  const handleConfirmarPedido = (esGlobal = false) => {
    setUltimoPedidoGlobal(Boolean(esGlobal));
    const textoDestinoFinal = rutaParadasActiva
      ? `[${rutaParadasActiva.nombre}] ${rutaParadasActiva.paradas.map((p) => p.nombre).join(' → ')}`
      : (busqueda.trim() !== '' ? busqueda.trim() : 'A convenir');
    const coordsDestino = destinoConfirmado ? { lat: destinoConfirmado.lat, lng: destinoConfirmado.lng } : null;

    if (onSolicitarTaxi) {
      onSolicitarTaxi({
        texto: textoDestinoFinal, // Para la compatibilidad con VistaMapa
        destinoTexto: textoDestinoFinal,
        direccionOrigenTexto: direccionOrigenLegible || null,
        paradas: rutaParadasActiva ? rutaParadasActiva.paradas : null,
        lat: coordsDestino?.lat,
        lng: coordsDestino?.lng,
        barrio: destinoConfirmado?.barrio || perfilPasajero?.barrio_frecuente || 'Centro',
        alcance_global: esGlobal // Esta es la variable clave que lee VistaMapa.jsx
      });
    }
  };

  // -------------------------------------------------------------
  // VISTA 1: TAXISTA EN CAMINO / EN CURSO CON GIF Y RASTREO
  // -------------------------------------------------------------
  if (servicioActivo) {
    return (
      <div className="absolute top-4 left-4 right-4 md:left-6 md:w-96 z-10 bg-slate-900/95 backdrop-blur-md border border-slate-800 p-5 rounded-2xl shadow-2xl text-white space-y-4">
        
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <span className="text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2.5 py-1 rounded-full flex items-center gap-1.5 animate-pulse">
            <Car className="h-3.5 w-3.5" /> Taxista en camino
          </span>
          <span className="text-xs text-slate-400 font-mono">Viaje #{servicioActivo.id}</span>
        </div>

        <div className="flex flex-col items-center justify-center bg-slate-800/40 p-3 rounded-xl border border-slate-700/50">
          <img
            src="/assets/gif-taxi-animado.gif"
            alt="Taxi en camino"
            className="h-20 object-contain drop-shadow-md"
            onError={(e) => {
              e.target.style.display = 'none';
            }}
          />
          <div className="text-center mt-1">
            <p className="text-[11px] font-semibold text-amber-400 flex items-center justify-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" /> Monitoreando ruta por GPS
            </p>
            {posicionTaxiEnVivo && (
              <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                Ubicación Taxi: {posicionTaxiEnVivo.lat.toFixed(4)}, {posicionTaxiEnVivo.lng.toFixed(4)}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 bg-slate-800/60 p-3 rounded-xl border border-slate-700/50">
          <div className="h-10 w-10 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
            <User className="h-5 w-5 text-amber-400" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-slate-100">
              {servicioActivo.taxista_nombre || 'Conductor Asignado'}
            </h4>
            <p className="text-xs text-slate-400">
              Placa: <span className="text-amber-400 font-bold">{servicioActivo.taxista_placa || 'Sin asignar'}</span>
            </p>
            {servicioActivo.taxista_telefono && (
              <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                <PhoneCall className="h-3 w-3 text-slate-400" /> {servicioActivo.taxista_telefono}
              </p>
            )}
          </div>
        </div>

        {onCancelarSolicitud && (
          <button
            onClick={onCancelarSolicitud}
            className="w-full py-2 bg-slate-800 hover:bg-red-500/20 hover:text-red-300 text-slate-400 font-semibold rounded-xl text-xs transition-colors border border-slate-700"
          >
            Cancelar Viaje
          </button>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // VISTA 2: BUSCANDO TAXISTA
  // -------------------------------------------------------------
  if (cargandoSolicitud) {
    return (
      <div className="absolute top-4 left-4 right-4 md:left-6 md:w-96 z-10 bg-slate-900/95 backdrop-blur-md border border-slate-800 p-6 rounded-2xl shadow-2xl text-white text-center space-y-4">
        <div className="relative flex justify-center items-center py-2">
          <img
            src="/assets/gif-buscando-taxi.gif"
            alt="Buscando taxi..."
            className="h-24 object-contain"
            onError={(e) => { e.target.style.display = 'none'; }}
          />
          <div className="absolute h-16 w-16 rounded-full border-4 border-amber-400/20 animate-ping" />
        </div>
        <div>
          <h4 className="font-bold text-base text-slate-100 flex items-center justify-center gap-1.5">
            {ultimoPedidoGlobal ? 'Buscando en toda la ciudad...' : 'Buscando taxis cercanos...'}
            {estadoVip?.es_vip && (
              <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full">
                ⚡ Fast-Track
              </span>
            )}
          </h4>
          <p className="text-xs text-slate-400 mt-1">
            {ultimoPedidoGlobal
              ? (estadoVip?.es_vip
                  ? 'Notificando a TODOS los taxistas (50 km) • Prioridad VIP • 7 min de espera (solo poco tráfico)'
                  : 'Notificando a TODOS los conductores disponibles en San Gil (alcance 50 km)')
              : (estadoVip?.es_vip
                  ? 'Prioridad VIP activa • Radio cercano de 500 m • 7 min de espera (solo zonas con poco tráfico)'
                  : 'Notificando a los conductores disponibles en San Gil (1 km)')}
          </p>
        </div>
        <button
          onClick={onCancelarSolicitud}
          className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl text-xs transition-colors border border-slate-700"
        >
          Cancelar Solicitud
        </button>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VISTA 3: FORMULARIO INICIAL CON PERFIL EXPANDIDO
  // -------------------------------------------------------------
  return (
    <div className="absolute top-4 left-4 right-4 md:left-6 md:w-96 z-10 bg-slate-900/95 backdrop-blur-md border border-slate-800 p-4 rounded-2xl shadow-2xl text-white">
      
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 mb-3">
        <div className="flex items-center gap-2">
          <Navigation className="h-4 w-4 text-amber-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-100 leading-tight">
              Hola, {perfilPasajero?.nombre || 'Pasajero'}
            </h3>
            {perfilPasajero?.barrio_frecuente && (
              <span className="text-[10px] text-slate-400 block">
                Barrio: {perfilPasajero.barrio_frecuente}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {onAbrirVip && (
            <button
              type="button"
              onClick={onAbrirVip}
              className={`flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                estadoVip?.es_vip || perfilPasajero?.es_vip
                  ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 border-amber-300 shadow-md shadow-amber-500/20'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
              }`}
            >
              <Crown className="h-3.5 w-3.5" />
              <span>VIP</span>
            </button>
          )}
          <BotonLogout variante="icono" className="!p-1.5" />
        </div>
      </div>

      {/* Selector VIP exclusivo: Atajos 1-Clic O Viaje con Paradas Múltiples */}
      {estadoVip?.es_vip && (rutasExpress.length > 0 || rutasMultiples.length > 0) && (
        <div className="mb-3 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-bold text-amber-300 uppercase">
            <span className="flex items-center gap-1"><Zap className="h-3 w-3" /> Modo VIP</span>
            <span
              className="flex items-center gap-1 text-emerald-300"
              title="Los tiempos de espera solo aplican para zonas con poco tráfico"
            >
              <Clock className="h-3 w-3" /> 7 min espera*
            </span>
          </div>
          <p className="text-[10px] text-slate-400">
            *Los tiempos de espera solo aplican para zonas con poco tráfico.
          </p>

          <div className="grid grid-cols-2 gap-1 bg-slate-900/80 p-1 rounded-lg border border-slate-700/60">
            <button
              type="button"
              onClick={() => {
                setModoVipPedido('atajos');
                setRutaParadasId(null);
              }}
              className={`py-1 rounded-md text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                modoVipPedido === 'atajos' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Zap className="h-3 w-3" /> Atajos 1-Clic
            </button>
            <button
              type="button"
              onClick={() => {
                setModoVipPedido('paradas');
                if (!rutaParadasId && rutasMultiples.length > 0) {
                  setRutaParadasId(rutasMultiples[0].id);
                }
              }}
              className={`py-1 rounded-md text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                modoVipPedido === 'paradas' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Route className="h-3 w-3" /> Con Paradas
            </button>
          </div>

          {modoVipPedido === 'atajos' ? (
            rutasExpress.length > 0 ? (
              <div className="grid grid-cols-2 gap-1.5">
                {rutasExpress.slice(0, 4).map((ruta) => {
                  const icono =
                    ruta.tipo_express === 'CASA' ? <Home className="h-3.5 w-3.5" /> :
                    ruta.tipo_express === 'TRABAJO' ? <Briefcase className="h-3.5 w-3.5" /> :
                    ruta.tipo_express === 'ESTUDIO' ? <GraduationCap className="h-3.5 w-3.5" /> :
                    <Star className="h-3.5 w-3.5" />;
                  const etiqueta =
                    ruta.tipo_express === 'CASA' ? 'Casa' :
                    ruta.tipo_express === 'TRABAJO' ? 'Trabajo' :
                    ruta.tipo_express === 'ESTUDIO' ? 'Estudio' : 'Favorito';
                  return (
                    <button
                      key={ruta.id}
                      type="button"
                      disabled={cargandoSolicitud}
                      onClick={() => {
                        setUltimoPedidoGlobal(true);
                        if (onViajeExpress) onViajeExpress(ruta.id);
                      }}
                      title={`Enviar solicitud global (50.000m) hacia ${ruta.paradas?.[0]?.nombre || ruta.nombre}`}
                      className="py-1.5 px-2.5 rounded-lg bg-slate-900/90 hover:bg-amber-500 hover:text-slate-950 border border-amber-500/40 text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {icono}
                      <span>{etiqueta}</span>
                      <span className="text-[10px] opacity-80">🌐</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 text-center py-1">
                Configura tus 4 atajos en el botón VIP.
              </p>
            )
          ) : rutasMultiples.length > 0 ? (
            <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
              {rutasMultiples.map((ruta) => {
                const seleccionada = String(ruta.id) === String(rutaParadasId);
                return (
                  <label
                    key={ruta.id}
                    className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                      seleccionada
                        ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                        : 'bg-slate-900/70 border-slate-700 text-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="ruta_paradas_vip"
                      checked={seleccionada}
                      onChange={() => setRutaParadasId(ruta.id)}
                      className="accent-amber-500 mt-0.5"
                    />
                    <div className="min-w-0">
                      <span className="block text-xs font-bold truncate">{ruta.nombre}</span>
                      <span className="block text-[10px] text-slate-400 truncate">
                        {ruta.paradas.map((p) => p.nombre).join(' → ')}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 text-center py-1">
              Aún no tienes rutas con paradas; créalas en el botón VIP → Paradas.
            </p>
          )}
        </div>
      )}

      <div className="space-y-3">
        {favoritas.length > 0 && (
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5 flex items-center gap-1">
              <Bookmark className="h-3 w-3 text-amber-400" /> Mis Direcciones
            </span>
            <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {favoritas.map((fav) => (
                <button
                  key={fav.id}
                  type="button"
                  onClick={() => seleccionarFavorita(fav)}
                  className="text-[11px] bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 px-2.5 py-1 rounded-xl border border-slate-700/80 shrink-0 transition-all flex items-center gap-1"
                >
                  📍 <span className="font-semibold">{fav.etiqueta}:</span> {fav.direccion_texto}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/50">
          <div className="flex items-center gap-3 min-w-0 pr-2">
            <div className="h-3 w-3 rounded-full bg-blue-500 animate-pulse shrink-0" />
            <div className="min-w-0">
              <span className="block text-slate-400 text-[10px] font-semibold uppercase">Tu Origen</span>
              <span className="block text-xs font-semibold text-slate-100 truncate">
                {miUbicacion
                  ? (direccionOrigenLegible || 'Ubicación actual')
                  : 'Obteniendo GPS...'}
              </span>
              {miUbicacion && (
                <span className="block text-[10px] font-mono text-slate-400">
                  {miUbicacion.lat.toFixed(4)}, {miUbicacion.lng.toFixed(4)}
                </span>
              )}
            </div>
          </div>
          {onForzarSanGil && (
            <button
              type="button"
              onClick={onForzarSanGil}
              title="Centrar en San Gil Centro"
              className="p-1.5 bg-slate-700 hover:bg-amber-500 hover:text-slate-950 text-slate-300 rounded-lg transition-colors flex items-center gap-1 text-[10px] font-semibold"
            >
              <RefreshCw className="h-3 w-3" /> San Gil
            </button>
          )}
        </div>

        <div className="relative">
          <div className="flex items-center gap-2 bg-slate-800 p-2.5 rounded-xl border border-slate-700 focus-within:border-amber-500 transition-colors">
            <MapPin className="h-4 w-4 text-amber-400 shrink-0" />
            <input
              type="text"
              value={busqueda}
              onChange={handleInputChange}
              placeholder="¿A dónde vas? (Opcional / A convenir)"
              className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
            />
            {cargando && <Loader2 className="h-3 w-3 animate-spin text-amber-400 shrink-0" />}
            {busqueda && !cargando && (
              <button onClick={limpiarDestino} type="button" className="text-slate-400 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {sugerencias.length > 0 && (
            <ul className="absolute top-full left-0 right-0 mt-1 bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-2xl z-20 max-h-48 overflow-y-auto">
              {sugerencias.map((item, idx) => (
                <li
                  key={idx}
                  onClick={() => seleccionarSugerencia(item)}
                  className="p-2.5 hover:bg-slate-700 cursor-pointer text-xs border-b border-slate-700/50 last:border-0 flex items-start gap-2"
                >
                  <Search className="h-3 w-3 text-slate-400 mt-0.5 shrink-0" />
                  <span className="text-slate-300 line-clamp-2">{item.nombre}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 🔴 NUEVA SECCIÓN DE BOTONES */}
        <div className="flex flex-col gap-2 mt-3">
          {/* 1. Botón de búsqueda local (500m) */}
          <button
            disabled={!miUbicacion || cargandoSolicitud}
            onClick={() => handleConfirmarPedido(false)}
            className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 disabled:bg-slate-800 disabled:text-slate-600 text-slate-950 font-bold rounded-xl text-xs transition-all shadow-lg active:scale-[0.98]"
          >
            {busqueda.trim() === '' ? '🚕 Pedir Taxi Cercano (A convenir)' : '🚕 Confirmar y Pedir Taxi Cercano'}
          </button>

          {/* 2. Botón de búsqueda global (Todos los taxistas) */}
          <button
            disabled={!miUbicacion || cargandoSolicitud}
            onClick={() => handleConfirmarPedido(true)}
            title="Notificará a todos los taxistas disponibles en San Gil sin importar la distancia"
            className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50 font-bold py-2.5 px-4 rounded-xl border border-slate-600 shadow-md transition-all active:scale-[0.98] text-xs"
          >
            <span className="text-lg">🌐</span>
            Enviar solicitud a TODOS los taxistas
          </button>
        </div>

      </div>
    </div>
  );
};

export default PanelCliente;