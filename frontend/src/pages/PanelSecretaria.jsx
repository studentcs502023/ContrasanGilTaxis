import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bike,
  Clock,
  MapPin,
  Phone,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Zap,
  Route,
  Users,
  Radio,
  ArrowLeft,
  Headset,
  BellRing,
  Trash2,
  Plus,
  CalendarClock,
  X,
  Loader2,
} from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../hooks/useAuth';
import { BotonLogout } from '../components/BotonLogout';
import { BarraPorcentajeDomiciliarios } from '../components/BarraPorcentajeDomiciliarios';
import { RelojSelectorHora } from '../components/RelojSelectorHora';

export const PanelSecretaria = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [datos, setDatos] = useState({
    pendientes: [],
    en_curso: [],
    domiciliarios: [],
    estadisticas_dia: { total_dia: 0, por_domiciliario: [] },
  });
  const [cargando, setCargando] = useState(true);
  const [seleccionPorViaje, setSeleccionPorViaje] = useState({});
  const [procesandoViajeId, setProcesandoViajeId] = useState(null);
  const [descBase, setDescBase] = useState('');
  const [domBaseId, setDomBaseId] = useState('');
  const [creandoBase, setCreandoBase] = useState(false);

  // Servicios Recurrentes
  const [recurrentes, setRecurrentes] = useState([]);
  const [formRecurrente, setFormRecurrente] = useState({
    hora_programada: '',
    nombre_cliente: '',
    telefono_cliente: '',
    direccion_origen: '',
    actividad: '',
  });
  const [guardandoRecurrente, setGuardandoRecurrente] = useState(false);
  const [alertaRecurrente, setAlertaRecurrente] = useState(null);
  const [domAlertaId, setDomAlertaId] = useState('');
  const [asignandoAlerta, setAsignandoAlerta] = useState(false);
  const pospuestosRef = useRef(new Set());
  const ultimoSonidoIdRef = useRef(null);

  // Modal registrar domiciliario
  const [modalDomAbierto, setModalDomAbierto] = useState(false);
  const [guardandoDom, setGuardandoDom] = useState(false);
  const [formDom, setFormDom] = useState({
    nombre: '',
    telefono: '',
    email: '',
    contrasena: '',
    placa: '',
    modelo_vehiculo: '',
    numero_licencia: '',
  });

  const [feedback, setFeedback] = useState(null);

  const reproducirAlertaSonora = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.25, 0.5].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.value = 0.15;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.16);
      });
    } catch {
      // Ignorar si el navegador bloquea audio automático
    }
  };

  const cargarTablero = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const [{ data }, resRec] = await Promise.all([
        axiosClient.get('/viajes/secretaria/resumen'),
        axiosClient.get('/viajes/secretaria/recurrentes').catch(() => ({ data: [] })),
      ]);
      setDatos({
        pendientes: data?.pendientes || [],
        en_curso: data?.en_curso || [],
        domiciliarios: data?.domiciliarios || [],
        estadisticas_dia: data?.estadisticas_dia || { total_dia: 0, por_domiciliario: [] },
      });
      setRecurrentes(Array.isArray(resRec?.data) ? resRec.data : []);
    } catch (err) {
      if (!silencioso) {
        setFeedback({
          tipo: 'error',
          texto: err.response?.data?.detail || 'No se pudo cargar el panel de despacho.',
        });
      }
    } finally {
      if (!silencioso) setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarTablero(false);
    const timer = setInterval(() => cargarTablero(true), 4000);
    return () => clearInterval(timer);
  }, [cargarTablero]);

  // Monitor de hora para disparar alertas de Servicios Recurrentes
  useEffect(() => {
    const verificarAlarmas = () => {
      const ahora = new Date();
      const yyyy = ahora.getFullYear();
      const mm = String(ahora.getMonth() + 1).padStart(2, '0');
      const dd = String(ahora.getDate()).padStart(2, '0');
      const hoyStr = `${yyyy}-${mm}-${dd}`;
      const horaActual = `${String(ahora.getHours()).padStart(2, '0')}:${String(
        ahora.getMinutes()
      ).padStart(2, '0')}`;

      const pendiente = recurrentes.find(
        (r) =>
          r.activo &&
          r.hora_programada <= horaActual &&
          r.ultima_fecha_disparo !== hoyStr &&
          !pospuestosRef.current.has(`${r.id}-${hoyStr}`)
      );

      if (pendiente) {
        setAlertaRecurrente(pendiente);
        if (ultimoSonidoIdRef.current !== `${pendiente.id}-${hoyStr}`) {
          ultimoSonidoIdRef.current = `${pendiente.id}-${hoyStr}`;
          reproducirAlertaSonora();
        }
      }
    };

    verificarAlarmas();
    const reloj = setInterval(verificarAlarmas, 5000);
    return () => clearInterval(reloj);
  }, [recurrentes]);

  const handleAsignar = async (viajeId) => {
    const domiciliarioId = seleccionPorViaje[viajeId];
    if (!domiciliarioId) {
      setFeedback({ tipo: 'error', texto: 'Selecciona un domiciliario antes de asignar.' });
      return;
    }

    setProcesandoViajeId(viajeId);
    setFeedback(null);
    try {
      await axiosClient.patch(`/viajes/${viajeId}/asignar`, {
        taxista_usuario_id: Number(domiciliarioId),
      });
      setFeedback({ tipo: 'ok', texto: `Servicio #${viajeId} asignado correctamente.` });
      await cargarTablero(true);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo asignar el servicio.',
      });
    } finally {
      setProcesandoViajeId(null);
    }
  };

  const handleCancelar = async (viajeId) => {
    setProcesandoViajeId(viajeId);
    setFeedback(null);
    try {
      await axiosClient.patch(`/viajes/${viajeId}/estado`, { estado: 'CANCELADO' });
      setFeedback({ tipo: 'ok', texto: `Solicitud #${viajeId} cancelada.` });
      await cargarTablero(true);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo cancelar la solicitud.',
      });
    } finally {
      setProcesandoViajeId(null);
    }
  };

  const handleCrearServicioBase = async (e) => {
    e.preventDefault();
    if (!descBase.trim() || !domBaseId) {
      setFeedback({
        tipo: 'error',
        texto: 'Escribe la descripción del servicio base y selecciona un domiciliario.',
      });
      return;
    }

    setCreandoBase(true);
    setFeedback(null);
    try {
      const { data } = await axiosClient.post('/viajes/secretaria/servicio-base', {
        descripcion: descBase.trim(),
        taxista_usuario_id: Number(domBaseId),
      });
      setDescBase('');
      setDomBaseId('');
      setFeedback({
        tipo: 'ok',
        texto: `Servicio Base #${data?.id || ''} asignado correctamente.`,
      });
      await cargarTablero(true);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo asignar el servicio base.',
      });
    } finally {
      setCreandoBase(false);
    }
  };

  const handleCrearRecurrente = async (e) => {
    e.preventDefault();
    if (!formRecurrente.hora_programada) {
      setFeedback({ tipo: 'error', texto: 'Selecciona la hora diaria en el reloj.' });
      return;
    }
    setGuardandoRecurrente(true);
    setFeedback(null);
    try {
      await axiosClient.post('/viajes/secretaria/recurrentes', {
        hora_programada: formRecurrente.hora_programada,
        nombre_cliente: formRecurrente.nombre_cliente.trim(),
        telefono_cliente: formRecurrente.telefono_cliente.trim() || null,
        direccion_origen: formRecurrente.direccion_origen.trim() || null,
        actividad: formRecurrente.actividad.trim(),
      });
      setFormRecurrente({
        hora_programada: '',
        nombre_cliente: '',
        telefono_cliente: '',
        direccion_origen: '',
        actividad: '',
      });
      setFeedback({ tipo: 'ok', texto: 'Servicio recurrente guardado correctamente.' });
      await cargarTablero(true);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo guardar el servicio recurrente.',
      });
    } finally {
      setGuardandoRecurrente(false);
    }
  };

  const handleEliminarRecurrente = async (id) => {
    try {
      await axiosClient.delete(`/viajes/secretaria/recurrentes/${id}`);
      if (alertaRecurrente?.id === id) setAlertaRecurrente(null);
      await cargarTablero(true);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo eliminar el servicio recurrente.',
      });
    }
  };

  const handleAsignarAlertaRecurrente = async (e) => {
    e.preventDefault();
    if (!alertaRecurrente || !domAlertaId) return;
    setAsignandoAlerta(true);
    setFeedback(null);
    try {
      await axiosClient.post(`/viajes/secretaria/recurrentes/${alertaRecurrente.id}/asignar`, {
        taxista_usuario_id: Number(domAlertaId),
      });
      setFeedback({
        tipo: 'ok',
        texto: `Servicio recurrente de ${alertaRecurrente.nombre_cliente} asignado correctamente.`,
      });
      setAlertaRecurrente(null);
      setDomAlertaId('');
      await cargarTablero(true);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo asignar el servicio recurrente.',
      });
    } finally {
      setAsignandoAlerta(false);
    }
  };

  const handlePosponerAlerta = () => {
    if (!alertaRecurrente) return;
    const ahora = new Date();
    const hoyStr = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(
      ahora.getDate()
    ).padStart(2, '0')}`;
    pospuestosRef.current.add(`${alertaRecurrente.id}-${hoyStr}`);
    setAlertaRecurrente(null);
    setDomAlertaId('');
  };

  const handleRegistrarDomiciliario = async (e) => {
    e.preventDefault();
    setGuardandoDom(true);
    setFeedback(null);
    try {
      await axiosClient.post('/auth/crear', {
        nombre: formDom.nombre.trim(),
        telefono: formDom.telefono.trim(),
        email: formDom.email.trim().toLowerCase() || null,
        contrasena: formDom.contrasena,
        rol: 'TAXISTA',
        acepto_politicas: true,
        datos_taxista: {
          placa: formDom.placa.trim().toUpperCase(),
          modelo_vehiculo: formDom.modelo_vehiculo.trim() || null,
          numero_licencia: formDom.numero_licencia.trim() || null,
        },
      });
      setModalDomAbierto(false);
      setFormDom({
        nombre: '',
        telefono: '',
        email: '',
        contrasena: '',
        placa: '',
        modelo_vehiculo: '',
        numero_licencia: '',
      });
      setFeedback({ tipo: 'ok', texto: 'Domiciliario registrado correctamente.' });
      await cargarTablero(true);
    } catch (err) {
      const detail = err.response?.data?.detail;
      const textoError = Array.isArray(detail)
        ? detail.map((d) => d.msg || JSON.stringify(d)).join(' | ')
        : typeof detail === 'string'
        ? detail
        : 'Error al registrar domiciliario.';
      setFeedback({ tipo: 'error', texto: textoError });
    } finally {
      setGuardandoDom(false);
    }
  };

  const disponiblesCount = datos.domiciliarios.filter(
    (d) => String(d.estado_servicio || '').toLowerCase() === 'disponible' && !d.en_servicio
  ).length;

  const esAdmin = String(user?.rol || '').toUpperCase() === 'ADMIN';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Encabezado */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-slate-900 border border-slate-800 p-4 rounded-2xl shadow-xl">
          <div className="flex items-center gap-3">
            <img
              src="/logo-ferrari.jpg"
              alt="DOMICILIOS FERRARI"
              className="h-12 w-12 rounded-full object-cover border-2 border-red-500 shadow-lg shrink-0"
            />
            <div>
              <h1 className="text-lg md:text-xl font-extrabold text-white flex items-center gap-2">
                <span>Despacho Secretaría —</span>
                <span className="text-red-500">DOMICILIOS FERRARI</span>
              </h1>
              <p className="text-xs text-slate-400 flex items-center gap-2">
                <Headset className="h-3.5 w-3.5 text-red-400" />
                <span>
                  Sesión: <strong className="text-slate-200">{user?.nombre}</strong> ({user?.rol})
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                  <Radio className="h-3 w-3 animate-pulse" /> En vivo
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setModalDomAbierto(true)}
              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Registrar Domiciliario
            </button>
            {esAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Panel Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => cargarTablero(false)}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            <BotonLogout />
          </div>
        </header>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
              feedback.tipo === 'error'
                ? 'bg-red-500/15 border-red-500/40 text-red-300'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            }`}
          >
            <span>{feedback.texto}</span>
            <button type="button" onClick={() => setFeedback(null)} className="underline text-[11px]">
              Cerrar
            </button>
          </div>
        )}

        {/* Alerta automática de Servicio Recurrente */}
        {alertaRecurrente && (
          <section className="bg-red-950/90 border-2 border-red-500 rounded-2xl p-4 shadow-2xl space-y-3 animate-pulse">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-red-300 font-black text-sm">
                <BellRing className="h-5 w-5 text-amber-400" />
                <span>
                  ¡ALERTA SERVICIO RECURRENTE ({alertaRecurrente.hora_programada})!
                </span>
              </div>
              <button
                type="button"
                onClick={handlePosponerAlerta}
                className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
              >
                Posponer hoy
              </button>
            </div>

            <div className="bg-slate-950/80 border border-red-500/40 rounded-xl p-3 text-xs space-y-1">
              <p className="font-bold text-white text-sm">
                Cliente: {alertaRecurrente.nombre_cliente}
                {alertaRecurrente.telefono_cliente && (
                  <span className="ml-2 text-emerald-400 font-mono">
                    · {alertaRecurrente.telefono_cliente}
                  </span>
                )}
              </p>
              {alertaRecurrente.direccion_origen && (
                <p className="text-slate-300">
                  <strong>Dirección:</strong> {alertaRecurrente.direccion_origen}
                </p>
              )}
              <p className="text-amber-300">
                <strong>Actividad:</strong> {alertaRecurrente.actividad}
              </p>
            </div>

            <form onSubmit={handleAsignarAlertaRecurrente} className="flex flex-col sm:flex-row gap-2">
              <select
                required
                value={domAlertaId}
                onChange={(e) => setDomAlertaId(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              >
                <option value="">-- Seleccionar domiciliario para asignar --</option>
                {datos.domiciliarios.map((dom) => (
                  <option key={dom.id} value={dom.id} disabled={dom.en_servicio}>
                    {dom.nombre} ({dom.placa}) ·{' '}
                    {dom.en_servicio
                      ? 'OCUPADO EN SERVICIO'
                      : String(dom.estado_servicio || 'inactivo').toUpperCase()}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={asignandoAlerta}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {asignandoAlerta ? 'Asignando...' : 'Asignar Ahora'}
              </button>
            </form>
          </section>
        )}

        {/* KPIs rápidos */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <p className="text-xs text-slate-400">Solicitudes por asignar</p>
            <p className="text-2xl font-black text-red-400 mt-1">{datos.pendientes.length}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <p className="text-xs text-slate-400">Servicios en curso</p>
            <p className="text-2xl font-black text-amber-400 mt-1">{datos.en_curso.length}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <p className="text-xs text-slate-400">Domiciliarios libres</p>
            <p className="text-2xl font-black text-emerald-400 mt-1">
              {disponiblesCount}{' '}
              <span className="text-xs text-slate-400 font-normal">
                / {datos.domiciliarios.length} activos
              </span>
            </p>
          </div>
        </section>

        {/* Barra de porcentajes de servicios por domiciliario (hoy) */}
        <BarraPorcentajeDomiciliarios estadisticas={datos.estadisticas_dia} />

        {/* Servicios Base (pedidos externos a la app) */}
        <section className="bg-slate-900 border border-red-500/40 rounded-2xl p-4 shadow-lg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-red-400 flex items-center gap-2">
              <Bike className="h-4 w-4" /> Servicios Base (Manual / Teléfono / WhatsApp)
            </h2>
            <span className="text-[11px] text-slate-400">
              Registra servicios externos y asígnalos directo al domiciliario
            </span>
          </div>

          <form onSubmit={handleCrearServicioBase} className="flex flex-col md:flex-row gap-2.5">
            <input
              type="text"
              required
              maxLength={150}
              value={descBase}
              onChange={(e) => setDescBase(e.target.value)}
              placeholder="Descripción del servicio (ej. Recoger paquete en Centro y llevar a Pablo VI)..."
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-red-500"
            />

            <select
              required
              value={domBaseId}
              onChange={(e) => setDomBaseId(e.target.value)}
              className="md:w-72 px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-red-500"
            >
              <option value="">-- Seleccionar domiciliario --</option>
              {datos.domiciliarios.map((dom) => (
                <option key={dom.id} value={dom.id} disabled={dom.en_servicio}>
                  {dom.nombre} ({dom.placa}) ·{' '}
                  {dom.en_servicio
                    ? 'OCUPADO EN SERVICIO'
                    : String(dom.estado_servicio || 'inactivo').toUpperCase()}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={creandoBase}
              className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <CheckCircle2 className="h-4 w-4" />
              {creandoBase ? 'Asignando...' : 'Asignar Servicio Base'}
            </button>
          </form>
        </section>

        {/* Servicios Recurrentes */}
        <section className="bg-slate-900 border border-amber-500/40 rounded-2xl p-4 shadow-lg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-2">
              <CalendarClock className="h-4 w-4" /> Servicios Recurrentes (Con Alerta por Hora)
            </h2>
            <span className="text-[11px] text-slate-400">
              Registra hora, datos personales y actividad; a la hora indicada sonará la alerta
            </span>
          </div>

          <form onSubmit={handleCrearRecurrente} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-2">
              <RelojSelectorHora
                value={formRecurrente.hora_programada}
                onChange={(hora) =>
                  setFormRecurrente({ ...formRecurrente, hora_programada: hora })
                }
              />
            </div>
            <input
              type="text"
              required
              placeholder="Nombre del cliente *"
              value={formRecurrente.nombre_cliente}
              onChange={(e) =>
                setFormRecurrente({ ...formRecurrente, nombre_cliente: e.target.value })
              }
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <input
              type="tel"
              placeholder="Teléfono"
              value={formRecurrente.telefono_cliente}
              onChange={(e) =>
                setFormRecurrente({ ...formRecurrente, telefono_cliente: e.target.value })
              }
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <input
              type="text"
              placeholder="Dirección / Lugar"
              value={formRecurrente.direccion_origen}
              onChange={(e) =>
                setFormRecurrente({ ...formRecurrente, direccion_origen: e.target.value })
              }
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <input
              type="text"
              required
              placeholder="Actividad a realizar *"
              value={formRecurrente.actividad}
              onChange={(e) =>
                setFormRecurrente({ ...formRecurrente, actividad: e.target.value })
              }
              className="md:col-span-3 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={guardandoRecurrente}
              className="md:col-span-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{guardandoRecurrente ? '...' : 'Guardar'}</span>
            </button>
          </form>

          {recurrentes.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
              {recurrentes.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-mono font-extrabold">
                        {r.hora_programada}
                      </span>
                      <span className="font-bold text-white truncate">{r.nombre_cliente}</span>
                      {r.telefono_cliente && (
                        <span className="text-slate-400 font-mono text-[11px]">
                          {r.telefono_cliente}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-300 truncate mt-0.5">
                      {r.actividad}
                      {r.direccion_origen ? ` · ${r.direccion_origen}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleEliminarRecurrente(r.id)}
                    title="Eliminar servicio recurrente"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Tablero principal */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Columna izquierda: Solicitudes pendientes */}
          <section className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-red-400 flex items-center gap-2 border-b border-slate-800 pb-2.5">
              <Clock className="h-4 w-4" /> Solicitudes entrantes de clientes
            </h2>

            {datos.pendientes.length === 0 ? (
              <div className="py-10 text-center text-slate-500 text-xs">
                No hay solicitudes pendientes por asignar en este momento.
              </div>
            ) : (
              <div className="space-y-3">
                {datos.pendientes.map((sol) => (
                  <div
                    key={sol.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      sol.es_prioridad_vip
                        ? 'bg-amber-500/10 border-amber-500/40'
                        : 'bg-slate-800/60 border-slate-700/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono font-bold text-slate-400">
                            #{sol.id}
                          </span>
                          <span className="text-sm font-extrabold text-white">
                            {sol.pasajero_nombre || 'Cliente'}
                          </span>
                          {sol.es_prioridad_vip && (
                            <span className="text-[10px] bg-amber-500 text-slate-950 font-extrabold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                              <Zap className="h-3 w-3" /> VIP
                            </span>
                          )}
                        </div>
                        {sol.pasajero_telefono && (
                          <p className="text-xs text-slate-300 font-mono flex items-center gap-1 mt-0.5">
                            <Phone className="h-3 w-3 text-emerald-400" /> {sol.pasajero_telefono}
                          </p>
                        )}
                      </div>

                      <span className="text-[11px] text-slate-400 font-mono">
                        {sol.creado_en
                          ? new Date(sol.creado_en).toLocaleTimeString('es-CO', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : ''}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs bg-slate-950/60 p-2.5 rounded-lg border border-slate-800">
                      <p className="text-slate-200 flex items-start gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-red-400 shrink-0 mt-0.5" />
                        <span>
                          <strong>Origen:</strong> {sol.direccion_origen}{' '}
                          {sol.barrio_origen && `(${sol.barrio_origen})`}
                        </span>
                      </p>
                      <p className="text-slate-300 flex items-start gap-1.5">
                        <Bike className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          <strong>Destino / Servicio:</strong> {sol.destino_texto || 'A convenir'}
                        </span>
                      </p>
                    </div>

                    {Array.isArray(sol.preferencias_vip) && sol.preferencias_vip.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {sol.preferencias_vip.map((p, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] bg-slate-900 text-amber-200 border border-amber-500/30 px-2 py-0.5 rounded-full"
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                    )}

                    {Array.isArray(sol.paradas) && sol.paradas.length > 1 && (
                      <p className="text-[11px] text-slate-300 flex items-center gap-1">
                        <Route className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        <span>
                          <strong>Paradas:</strong> {sol.paradas.map((p) => p.nombre).join(' → ')}
                        </span>
                      </p>
                    )}

                    {/* Selector de domiciliario y botones */}
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <select
                        value={seleccionPorViaje[sol.id] || ''}
                        onChange={(e) =>
                          setSeleccionPorViaje((prev) => ({ ...prev, [sol.id]: e.target.value }))
                        }
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-red-500"
                      >
                        <option value="">-- Seleccionar domiciliario --</option>
                        {datos.domiciliarios.map((dom) => (
                          <option
                            key={dom.id}
                            value={dom.id}
                            disabled={dom.en_servicio}
                          >
                            {dom.nombre} ({dom.placa}) ·{' '}
                            {dom.en_servicio
                              ? 'OCUPADO EN SERVICIO'
                              : String(dom.estado_servicio || 'inactivo').toUpperCase()}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={procesandoViajeId === sol.id}
                        onClick={() => handleAsignar(sol.id)}
                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Asignar Moto
                      </button>

                      <button
                        type="button"
                        disabled={procesandoViajeId === sol.id}
                        onClick={() => handleCancelar(sol.id)}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-red-500/20 text-slate-300 hover:text-red-300 border border-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="h-4 w-4" />
                        Cancelar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Columna derecha: Domiciliarios y Servicios en Curso */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-2 border-b border-slate-800 pb-2.5">
                <Bike className="h-4 w-4" /> Servicios asignados en curso
              </h2>

              {datos.en_curso.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  No hay servicios en curso actualmente.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {datos.en_curso.map((v) => (
                    <div
                      key={v.id}
                      className="p-3 rounded-xl bg-slate-800/60 border border-slate-700 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white">
                          #{v.id} · {v.pasajero_nombre}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          {v.estado}
                        </span>
                      </div>
                      <p className="text-slate-300">
                        Moto: <strong className="text-red-400">{v.taxista_nombre}</strong> (
                        <span className="font-mono">{v.taxista_placa}</span>)
                      </p>
                      <p className="text-slate-400 truncate">
                        {v.direccion_origen} → {v.destino_texto || 'A convenir'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-2 border-b border-slate-800 pb-2.5">
                <Users className="h-4 w-4" /> Estado de domiciliarios
              </h2>

              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {datos.domiciliarios.map((d) => {
                  const libre =
                    String(d.estado_servicio || '').toLowerCase() === 'disponible' && !d.en_servicio;
                  return (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-800/50 border border-slate-800 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {d.nombre}{' '}
                          <span className="text-amber-400 font-mono">({d.placa})</span>
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono">{d.telefono}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            d.pagado
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-red-500/15 text-red-300'
                          }`}
                        >
                          {d.pagado ? 'PAGADO' : 'NO PAGADO'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            d.en_servicio
                              ? 'bg-amber-500/20 text-amber-300'
                              : libre
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-700 text-slate-400'
                          }`}
                        >
                          {d.en_servicio
                            ? 'EN SERVICIO'
                            : String(d.estado_servicio || 'INACTIVO').toUpperCase()}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* Modal Registrar Domiciliario */}
      {modalDomAbierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 text-white space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-extrabold text-red-400 flex items-center gap-2">
                <Bike className="h-4 w-4" /> Registrar Nuevo Domiciliario
              </h3>
              <button
                type="button"
                onClick={() => setModalDomAbierto(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRegistrarDomiciliario} className="space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="Nombre completo *"
                value={formDom.nombre}
                onChange={(e) => setFormDom({ ...formDom, nombre: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
              />
              <input
                type="tel"
                required
                placeholder="Teléfono móvil *"
                value={formDom.telefono}
                onChange={(e) => setFormDom({ ...formDom, telefono: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
              />
              <input
                type="email"
                placeholder="Correo electrónico"
                value={formDom.email}
                onChange={(e) => setFormDom({ ...formDom, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Contraseña (mín. 6 caracteres) *"
                value={formDom.contrasena}
                onChange={(e) => setFormDom({ ...formDom, contrasena: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
              />
              <div className="space-y-2.5 pt-2 border-t border-slate-800">
                <input
                  type="text"
                  required
                  minLength={6}
                  placeholder="Placa de la moto (ej. TMP400) *"
                  value={formDom.placa}
                  onChange={(e) => setFormDom({ ...formDom, placa: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white uppercase font-mono focus:outline-none focus:border-red-500"
                />
                <input
                  type="text"
                  placeholder="Modelo de la moto (opcional)"
                  value={formDom.modelo_vehiculo}
                  onChange={(e) => setFormDom({ ...formDom, modelo_vehiculo: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
                />
                <input
                  type="text"
                  placeholder="Número de licencia (opcional)"
                  value={formDom.numero_licencia}
                  onChange={(e) => setFormDom({ ...formDom, numero_licencia: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalDomAbierto(false)}
                  className="px-4 py-2 rounded-xl text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoDom}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {guardandoDom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PanelSecretaria;
