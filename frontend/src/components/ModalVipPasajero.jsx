import React, { useState, useEffect } from 'react';
import {
  Crown,
  X,
  Zap,
  Home,
  Briefcase,
  Route,
  Sliders,
  Plus,
  Trash2,
  Clock,
  Radio,
  Sparkles,
  CheckCircle2,
  Loader2,
  GraduationCap,
  Star,
  Bike,
  Package,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import vipService from '../api/vipService';

const ATAJOS_EXPRESS = [
  { tipo: 'CASA', titulo: 'Ir a Casa', icon: Home },
  { tipo: 'TRABAJO', titulo: 'Ir al Trabajo', icon: Briefcase },
  { tipo: 'ESTUDIO', titulo: 'Estudio / U', icon: GraduationCap },
  { tipo: 'FAVORITO', titulo: 'Lugar Favorito', icon: Star },
];

const PREFERENCIAS_OPCIONES = [
  { key: 'baul_amplio', label: 'Necesita moto con baúl / caja amplia', icon: Package },
  { key: 'adulto_mayor', label: 'Moto de altura baja / cómoda para subir', icon: Bike },
  { key: 'mascota_pequena', label: 'Lleva paquete o carga delicada', icon: ShieldCheck },
  { key: 'viaje_silencio', label: 'Necesita casco adicional para pasajero', icon: UserCheck },
];

export const ModalVipPasajero = ({
  isOpen,
  onClose,
  estadoVip,
  onEstadoActualizado,
  miUbicacion,
  onViajeExpressCreado,
}) => {
  const [tab, setTab] = useState('express'); // 'express' | 'rutas' | 'preferencias'
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState(null);

  // Preferencias
  const [prefs, setPrefs] = useState({
    mascota_pequena: false,
    baul_amplio: false,
    adulto_mayor: false,
    viaje_silencio: false,
  });

  // Formulario Express (Casa / Trabajo)
  const [tipoExpressConfig, setTipoExpressConfig] = useState(null); // 'CASA' | 'TRABAJO' | null
  const [direccionExpress, setDireccionExpress] = useState('');

  // Formulario Paradas Múltiples
  const [nombreRuta, setNombreRuta] = useState('');
  const [paradasInput, setParadasInput] = useState(['', '']);

  useEffect(() => {
    if (estadoVip?.preferencias) {
      setPrefs(estadoVip.preferencias);
    }
  }, [estadoVip]);

  useEffect(() => {
    if (!isOpen || window.WidgetCheckout) return;
    const scriptExistente = document.querySelector('script[src="https://checkout.wompi.co/widget.js"]');
    if (scriptExistente) return;

    const script = document.createElement('script');
    script.src = 'https://checkout.wompi.co/widget.js';
    script.async = true;
    document.body.appendChild(script);
  }, [isOpen]);

  if (!isOpen) return null;

  const esVip = Boolean(estadoVip?.es_vip);
  const rutas = estadoVip?.rutas_guardadas || [];
  const rutasExpress = rutas.filter((r) => ['CASA', 'TRABAJO', 'ESTUDIO', 'FAVORITO'].includes(r.tipo_express));
  const rutasMultiples = rutas.filter((r) => r.tipo_express === 'RUTA');

  const mostrarFeedback = (texto, tipo = 'ok') => {
    setMensaje({ texto, tipo });
    setTimeout(() => setMensaje(null), 3500);
  };

  const handleActivarVipWompi = async () => {
    setCargando(true);
    try {
      const orden = await vipService.iniciarPagoWompi('VIP_30_DIAS');

      if (!window.WidgetCheckout) {
        mostrarFeedback('Cargando pasarela de Wompi, intenta de nuevo en un segundo.', 'error');
        setCargando(false);
        return;
      }

      const checkout = new window.WidgetCheckout({
        currency: orden.currency,
        amountInCents: orden.amount_in_cents,
        reference: orden.reference,
        publicKey: orden.public_key,
        signature: { integrity: orden.signature_integrity },
      });

      checkout.open(async (result) => {
        const estadoTx = result?.transaction?.status;
        try {
          const verif = await vipService.verificarPagoWompi(orden.reference);
          await onEstadoActualizado();
          if (verif?.es_vip || estadoTx === 'APPROVED') {
            mostrarFeedback('¡Pago aprobado! Tu Pass VIP ya está activo por 30 días.');
          } else if (estadoTx === 'DECLINED' || estadoTx === 'ERROR') {
            mostrarFeedback('El pago fue rechazado o cancelado.', 'error');
          } else {
            mostrarFeedback('Pago en verificación. Se activará al confirmarse el webhook.');
          }
        } catch {
          await onEstadoActualizado();
        } finally {
          setCargando(false);
        }
      });
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'No se pudo iniciar el pago con Wompi.', 'error');
      setCargando(false);
    }
  };

  const handleActivarVipDemo = async () => {
    setCargando(true);
    try {
      await vipService.activarVipDemo('NEQUI', 30);
      await onEstadoActualizado();
      mostrarFeedback('¡Membresía VIP activada por 30 días!');
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'No se pudo activar VIP.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const handleCancelarVip = async () => {
    setCargando(true);
    try {
      await vipService.cancelarVip();
      await onEstadoActualizado();
      mostrarFeedback('Cancelación programada. Seguirás siendo VIP hasta finalizar el mes pagado.');
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'No se pudo programar la cancelación.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const handleGuardarPreferencias = async () => {
    setCargando(true);
    try {
      await vipService.guardarPreferencias(prefs);
      await onEstadoActualizado();
      mostrarFeedback('Preferencias VIP guardadas. El conductor las verá antes de aceptar.');
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'Error al guardar preferencias.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const handleGuardarExpress = async (e) => {
    e.preventDefault();
    if (!direccionExpress.trim() || !tipoExpressConfig) return;
    setCargando(true);
    const metaAtajo = ATAJOS_EXPRESS.find((a) => a.tipo === tipoExpressConfig);
    try {
      await vipService.crearRuta({
        nombre: metaAtajo?.titulo || tipoExpressConfig,
        tipo_express: tipoExpressConfig,
        origen_texto: miUbicacion ? `${miUbicacion.lat.toFixed(4)}, ${miUbicacion.lng.toFixed(4)}` : 'San Gil',
        origen_lat: miUbicacion?.lat ?? 6.555,
        origen_lng: miUbicacion?.lng ?? -73.136,
        paradas: [{ orden: 1, nombre: direccionExpress.trim(), direccion: direccionExpress.trim() }],
      });
      setTipoExpressConfig(null);
      setDireccionExpress('');
      await onEstadoActualizado();
      mostrarFeedback('Acceso directo Express guardado.');
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'Error al guardar acceso Express.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const handleCrearRutaMultiple = async (e) => {
    e.preventDefault();
    const paradasValidas = paradasInput.map((p) => p.trim()).filter(Boolean);
    if (!nombreRuta.trim() || paradasValidas.length < 2) {
      mostrarFeedback('Ingresa un nombre y al menos 2 paradas.', 'error');
      return;
    }
    setCargando(true);
    try {
      await vipService.crearRuta({
        nombre: nombreRuta.trim(),
        tipo_express: 'RUTA',
        origen_texto: miUbicacion ? `${miUbicacion.lat.toFixed(4)}, ${miUbicacion.lng.toFixed(4)}` : 'San Gil',
        origen_lat: miUbicacion?.lat ?? 6.555,
        origen_lng: miUbicacion?.lng ?? -73.136,
        paradas: paradasValidas.map((p, idx) => ({ orden: idx + 1, nombre: p, direccion: p })),
      });
      setNombreRuta('');
      setParadasInput(['', '']);
      await onEstadoActualizado();
      mostrarFeedback('Ruta con paradas múltiples guardada.');
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'Error al guardar ruta.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const handleEliminarRuta = async (rutaId) => {
    setCargando(true);
    try {
      await vipService.eliminarRuta(rutaId);
      await onEstadoActualizado();
      mostrarFeedback('Ruta eliminada.');
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'Error al eliminar ruta.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const handlePedirExpress = async (rutaId) => {
    setCargando(true);
    try {
      const viaje = await vipService.pedirViajeExpress(rutaId, miUbicacion);
      if (onViajeExpressCreado) onViajeExpressCreado(viaje);
      onClose();
    } catch (err) {
      mostrarFeedback(err.response?.data?.detail || 'No se pudo solicitar el Viaje Express.', 'error');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-amber-500/40 rounded-2xl shadow-2xl text-white overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-amber-500/20 via-slate-900 to-slate-900 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
              <Crown className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
                Pasajero VIP San Gil
                {esVip && (
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full">
                    ACTIVO
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-slate-400">
                {esVip
                  ? 'Fast-Track en hora pico • Radio 4 km • 7 min espera'
                  : 'Comodidad, rutinas en 1 clic y prioridad en despacho'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Feedback */}
        {mensaje && (
          <div
            className={`mx-5 mt-3 px-3 py-2 rounded-xl text-xs font-medium border ${
              mensaje.tipo === 'error'
                ? 'bg-red-500/15 border-red-500/40 text-red-300'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {mensaje.texto}
          </div>
        )}

        {!esVip ? (
          /* Pantalla de activación VIP */
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/60 space-y-1">
                <p className="font-bold text-amber-400 flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5" /> Viaje Express en 1 Clic
                </p>
                <p className="text-slate-400 text-[11px]">Pide taxi a Casa o Trabajo al instante sin llenar formularios.</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/60 space-y-1">
                <p className="font-bold text-amber-400 flex items-center gap-1.5">
                  <Route className="h-3.5 w-3.5" /> Paradas Múltiples
                </p>
                <p className="text-slate-400 text-[11px]">Guarda rutas con escalas (Casa → Colegio → Oficina).</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/60 space-y-1">
                <p className="font-bold text-amber-400 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Fast-Track + Radio 4 km
                </p>
                <p className="text-slate-400 text-[11px]">Saltas al inicio de la cola en hora pico/lluvia y buscas hasta 4 km.</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/60 space-y-1">
                <p className="font-bold text-amber-400 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> 7 Minutos de Espera
                </p>
                <p className="text-slate-400 text-[11px]">Tiempo extendido (vs 3 min). *Los tiempos de espera solo aplican para zonas con poco tráfico.</p>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={cargando}
                onClick={handleActivarVipWompi}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-extrabold text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {cargando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />}
                Activar Pass VIP ($19.900 COP - Wompi)
              </button>
              <button
                type="button"
                disabled={cargando}
                onClick={handleActivarVipDemo}
                className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-[11px] border border-slate-700 cursor-pointer"
              >
                Activar en modo prueba local (sin pasarela)
              </button>
            </div>
          </div>
        ) : (
          /* Panel VIP Activo con Tabs */
          <div className="p-5 space-y-4">
            <div className="flex gap-1.5 bg-slate-800/80 p-1 rounded-xl border border-slate-700/50">
              <button
                type="button"
                onClick={() => setTab('express')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  tab === 'express' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Zap className="h-3.5 w-3.5" /> Express 1-Clic
              </button>
              <button
                type="button"
                onClick={() => setTab('rutas')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  tab === 'rutas' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Route className="h-3.5 w-3.5" /> Paradas
              </button>
              <button
                type="button"
                onClick={() => setTab('preferencias')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  tab === 'preferencias' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" /> Preferencias
              </button>
            </div>

            {tab === 'express' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-400">
                    Pide tu taxi al instante sin abrir el mapa ni escribir direcciones.
                  </p>
                  <span className="text-[10px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full shrink-0">
                    Solo tienes 4 direcciones disponibles ({rutasExpress.length}/4)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {ATAJOS_EXPRESS.map((atajo) => {
                    const Icono = atajo.icon;
                    const rutaGuardada = rutasExpress.find((r) => r.tipo_express === atajo.tipo);
                    return (
                      <div key={atajo.tipo} className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                            <Icono className="h-4 w-4 text-amber-400" /> {atajo.titulo}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setTipoExpressConfig(atajo.tipo);
                              setDireccionExpress(rutaGuardada?.paradas?.[0]?.nombre || '');
                            }}
                            className="text-[10px] text-amber-400 hover:underline cursor-pointer"
                          >
                            {rutaGuardada ? 'Editar' : 'Configurar'}
                          </button>
                        </div>
                        {rutaGuardada ? (
                          <>
                            <p className="text-[11px] text-slate-400 truncate">{rutaGuardada.paradas?.[0]?.nombre}</p>
                            <button
                              type="button"
                              disabled={cargando}
                              onClick={() => handlePedirExpress(rutaGuardada.id)}
                              className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Zap className="h-3.5 w-3.5" /> Pedir Ya
                            </button>
                          </>
                        ) : (
                          <p className="text-[11px] text-slate-500 italic">Aún sin dirección guardada</p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {tipoExpressConfig && (
                  <form onSubmit={handleGuardarExpress} className="p-3 rounded-xl bg-slate-800 border border-amber-500/40 space-y-2">
                    <p className="text-xs font-bold text-amber-400">
                      Guardar dirección para {ATAJOS_EXPRESS.find((a) => a.tipo === tipoExpressConfig)?.titulo}
                    </p>
                    <input
                      type="text"
                      value={direccionExpress}
                      onChange={(e) => setDireccionExpress(e.target.value)}
                      placeholder="Ej: Barrio Paseo del Mango Cra 12 #8-20"
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => setTipoExpressConfig(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={cargando}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
                      >
                        Guardar
                      </button>
                    </div>
                  </form>
                )}

                {rutasMultiples.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-bold text-slate-300">Rutas con paradas guardadas:</p>
                    {rutasMultiples.map((r) => (
                      <div key={r.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 border border-slate-700">
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-bold text-amber-300 truncate">{r.nombre}</p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {r.paradas.map((p) => p.nombre).join(' → ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={cargando}
                          onClick={() => handlePedirExpress(r.id)}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0"
                        >
                          Pedir 1-Clic
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'rutas' && (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                <form onSubmit={handleCrearRutaMultiple} className="p-3 rounded-xl bg-slate-800/70 border border-slate-700 space-y-2.5">
                  <p className="text-xs font-bold text-amber-400">Nueva Ruta con Paradas Múltiples</p>
                  <input
                    type="text"
                    value={nombreRuta}
                    onChange={(e) => setNombreRuta(e.target.value)}
                    placeholder="Nombre de la ruta (ej: Casa -> Colegio -> Oficina)"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                  {paradasInput.map((parada, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-amber-400 w-14 shrink-0">
                        Parada {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={parada}
                        onChange={(e) => {
                          const copia = [...paradasInput];
                          copia[idx] = e.target.value;
                          setParadasInput(copia);
                        }}
                        placeholder={idx === 0 ? 'Ej: Colegio Guanentá' : 'Ej: Parque Principal / Oficina'}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setParadasInput([...paradasInput, ''])}
                      className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" /> Agregar escala
                    </button>
                    <button
                      type="submit"
                      disabled={cargando}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
                    >
                      Guardar Ruta
                    </button>
                  </div>
                </form>

                {rutasMultiples.length > 0 && (
                  <div className="space-y-2">
                    {rutasMultiples.map((r) => (
                      <div key={r.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 border border-slate-700">
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-bold text-slate-100">{r.nombre}</p>
                          <p className="text-[10px] text-slate-400">{r.paradas.map((p) => p.nombre).join(' → ')}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleEliminarRuta(r.id)}
                          className="p-1.5 text-slate-400 hover:text-red-400"
                          title="Eliminar ruta"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'preferencias' && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                  <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700">
                    <Clock className="h-3.5 w-3.5 text-amber-400 mx-auto mb-1" />
                    <span className="block font-bold text-white">7 min espera*</span>
                    <span className="text-slate-400">vs 3 min gratis</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700">
                    <Radio className="h-3.5 w-3.5 text-amber-400 mx-auto mb-1" />
                    <span className="block font-bold text-white">Radio 500 m</span>
                    <span className="text-slate-400">vs 1 km normal</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400 mx-auto mb-1" />
                    <span className="block font-bold text-white">Fast-Track</span>
                    <span className="text-slate-400">1ro en cola</span>
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 text-center">
                  *Los tiempos de espera solo aplican para zonas con poco tráfico.
                </p>

                <div className="space-y-2">
                  {PREFERENCIAS_OPCIONES.map((op) => {
                    const activo = Boolean(prefs[op.key]);
                    const IconoPref = op.icon;
                    return (
                      <label
                        key={op.key}
                        className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition-colors ${
                          activo
                            ? 'bg-red-500/15 border-red-500/50 text-red-100'
                            : 'bg-slate-800/60 border-slate-700 text-slate-300'
                        }`}
                      >
                        <span className="text-xs flex items-center gap-2.5">
                          <IconoPref className={`h-4 w-4 shrink-0 ${activo ? 'text-red-400' : 'text-slate-400'}`} />
                          <span>{op.label}</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={activo}
                          onChange={(e) => setPrefs({ ...prefs, [op.key]: e.target.checked })}
                          className="accent-red-500 h-4 w-4"
                        />
                      </label>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={cargando}
                  onClick={handleGuardarPreferencias}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4" /> Guardar Preferencias
                </button>

                {/* Gestión de suscripción y botón Dejar de ser VIP (fuente de verdad BD) */}
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      Cierre del mes pagado:{' '}
                      <strong className="text-slate-200">
                        {estadoVip?.vip_hasta
                          ? new Date(estadoVip.vip_hasta).toLocaleDateString('es-CO')
                          : 'N/A'}
                      </strong>
                    </span>
                    {typeof estadoVip?.dias_restantes === 'number' && (
                      <span className="text-amber-300 font-semibold">
                        {estadoVip.dias_restantes} días restantes
                      </span>
                    )}
                  </div>

                  {estadoVip?.vip_cancelacion_programada ? (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                      Cancelación programada: seguirás disfrutando tus beneficios VIP hasta el cierre del período pagado y no se renovará.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <button
                        type="button"
                        disabled={cargando || !estadoVip?.puede_cancelar_ahora}
                        onClick={handleCancelarVip}
                        className={`w-full py-2 rounded-xl text-xs font-bold border transition-colors ${
                          estadoVip?.puede_cancelar_ahora
                            ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/40 cursor-pointer'
                            : 'bg-slate-800/60 text-slate-500 border-slate-700 cursor-not-allowed'
                        }`}
                      >
                        Dejar de ser VIP
                      </button>
                      {!estadoVip?.puede_cancelar_ahora && estadoVip?.fecha_habilitada_cancelacion && (
                        <p className="text-[10px] text-slate-400 text-center">
                          El mes ya está pagado; podrás cancelar 8 días antes del cierre (desde el{' '}
                          {new Date(estadoVip.fecha_habilitada_cancelacion).toLocaleDateString('es-CO')}).
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ModalVipPasajero;
