import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Users,
  Bike,
  MessageSquare,
  Crown,
  Star,
  Plus,
  Search,
  RefreshCw,
  X,
  Loader2,
  UserPlus,
  Upload,
  Download,
  Headset,
} from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../hooks/useAuth';
import { BotonLogout } from '../components/BotonLogout';
import { BarraPorcentajeDomiciliarios } from '../components/BarraPorcentajeDomiciliarios';

export const PanelAdmin = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [resumen, setResumen] = useState({
    max_admins: 3,
    admins: [],
    secretarias: [],
    clientes: [],
    taxistas: [],
    opiniones: [],
    servicios_hoy: [],
    estadisticas_dia: { total_dia: 0, por_domiciliario: [] },
  });
  const [cargando, setCargando] = useState(true);
  const [tab, setTab] = useState('clientes'); // 'clientes' | 'taxistas' | 'opiniones' | 'admins'
  const [busqueda, setBusqueda] = useState('');

  // Modal de registro (TAXISTA o ADMIN)
  const [modalTipo, setModalTipo] = useState(null); // 'TAXISTA' | 'ADMIN' | null
  const [guardando, setGuardando] = useState(false);
  const [subiendoCsv, setSubiendoCsv] = useState(false);
  const [resultadoCsv, setResultadoCsv] = useState(null);
  const [actualizandoPagoId, setActualizandoPagoId] = useState(null);
  const csvInputRef = useRef(null);
  const [feedback, setFeedback] = useState(null);
  const [form, setForm] = useState({
    nombre: '',
    telefono: '',
    email: '',
    contrasena: '',
    placa: '',
    modelo_vehiculo: '',
    numero_licencia: '',
  });

  const cargarResumen = async () => {
    setCargando(true);
    try {
      const { data } = await axiosClient.get('/usuarios/admin/resumen');
      setResumen(data);
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo cargar el panel de administración.',
      });
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarResumen();
  }, []);

  const handleTogglePagadoTaxista = async (taxista) => {
    const nuevoEstado = !Boolean(taxista.pagado);
    setActualizandoPagoId(taxista.id);
    setFeedback(null);
    try {
      await axiosClient.patch(`/usuarios/admin/taxistas/${taxista.id}/pagado`, {
        pagado: nuevoEstado,
      });
      setResumen((prev) => ({
        ...prev,
        taxistas: prev.taxistas.map((t) =>
          t.id === taxista.id ? { ...t, pagado: nuevoEstado } : t
        ),
      }));
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo actualizar el estado de pago.',
      });
    } finally {
      setActualizandoPagoId(null);
    }
  };

  const totalAdmins = resumen.admins?.length || 0;
  const maxAdmins = resumen.max_admins || 3;
  const puedeAgregarAdmin = totalAdmins < maxAdmins;

  const totalVips = useMemo(
    () => (resumen.clientes || []).filter((c) => c.es_vip).length,
    [resumen.clientes]
  );

  const taxistasEnLinea = useMemo(
    () => (resumen.taxistas || []).filter((t) => String(t.estado_servicio).toUpperCase() === 'DISPONIBLE').length,
    [resumen.taxistas]
  );

  const promedioCalificacion = useMemo(() => {
    const ops = resumen.opiniones || [];
    if (!ops.length) return '0.0';
    const suma = ops.reduce((acc, o) => acc + Number(o.puntuacion || 0), 0);
    return (suma / ops.length).toFixed(1);
  }, [resumen.opiniones]);

  const abrirModal = (tipo) => {
    setForm({
      nombre: '',
      telefono: '',
      email: '',
      contrasena: '',
      placa: '',
      modelo_vehiculo: '',
      numero_licencia: '',
    });
    setFeedback(null);
    setResultadoCsv(null);
    setModalTipo(tipo);
  };

  const handleDescargarPlantillaCsv = () => {
    const contenido = [
      'nombre,telefono,email,contrasena,placa,modelo_vehiculo,numero_licencia',
      'Pedro Gomez,3101112233,pedro@ejemplo.com,123456,TMP101,Hyundai Atos 2019,1098765432',
      'Luis Perez,3104445566,,123456,TMP102,Kia Picanto 2021,',
    ].join('\n');
    const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'plantilla_taxistas_sangil.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportarCsv = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubiendoCsv(true);
    setFeedback(null);
    setResultadoCsv(null);

    try {
      const formData = new FormData();
      formData.append('archivo', file);
      const { data } = await axiosClient.post('/usuarios/admin/importar-taxistas-csv', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResultadoCsv(data);
      await cargarResumen();
    } catch (err) {
      setFeedback({
        tipo: 'error',
        texto: err.response?.data?.detail || 'No se pudo procesar el archivo CSV.',
      });
    } finally {
      setSubiendoCsv(false);
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const handleCrearUsuario = async (e) => {
    e.preventDefault();
    setGuardando(true);
    setFeedback(null);
    try {
      const payload = {
        nombre: form.nombre.trim(),
        telefono: form.telefono.trim(),
        email: form.email.trim().toLowerCase() || null,
        contrasena: form.contrasena,
        rol: modalTipo,
        acepto_politicas: true,
        datos_taxista:
          modalTipo === 'TAXISTA'
            ? {
                placa: form.placa.trim().toUpperCase(),
                modelo_vehiculo: form.modelo_vehiculo.trim() || null,
                numero_licencia: form.numero_licencia.trim() || null,
              }
            : null,
      };
      await axiosClient.post('/auth/crear', payload);
      setModalTipo(null);
      setFeedback({
        tipo: 'ok',
        texto: `${
          modalTipo === 'ADMIN'
            ? 'Administrador'
            : modalTipo === 'SECRETARIA'
            ? 'Secretaria'
            : 'Domiciliario'
        } registrado correctamente.`,
      });
      await cargarResumen();
    } catch (err) {
      const detail = err.response?.data?.detail;
      const textoError = Array.isArray(detail)
        ? detail.map((d) => d.msg || JSON.stringify(d)).join(' | ')
        : typeof detail === 'string'
        ? detail
        : 'Error al registrar usuario.';
      setFeedback({
        tipo: 'error',
        texto: textoError,
      });
    } finally {
      setGuardando(false);
    }
  };

  const q = busqueda.trim().toLowerCase();

  const clientesFiltrados = (resumen.clientes || []).filter(
    (c) =>
      !q ||
      String(c.nombre || '').toLowerCase().includes(q) ||
      String(c.telefono || '').toLowerCase().includes(q) ||
      String(c.email || '').toLowerCase().includes(q)
  );

  const taxistasFiltrados = (resumen.taxistas || []).filter(
    (t) =>
      !q ||
      String(t.nombre || '').toLowerCase().includes(q) ||
      String(t.placa || '').toLowerCase().includes(q) ||
      String(t.telefono || '').toLowerCase().includes(q)
  );

  const opinionesFiltradas = (resumen.opiniones || []).filter(
    (o) =>
      !q ||
      String(o.pasajero_nombre || '').toLowerCase().includes(q) ||
      String(o.taxista_nombre || '').toLowerCase().includes(q) ||
      String(o.taxista_placa || '').toLowerCase().includes(q) ||
      String(o.comentario || '').toLowerCase().includes(q)
  );

  const serviciosFiltrados = (resumen.servicios_hoy || []).filter(
    (s) =>
      !q ||
      String(s.domiciliario_nombre || '').toLowerCase().includes(q) ||
      String(s.domiciliario_placa || '').toLowerCase().includes(q) ||
      String(s.cliente_nombre || '').toLowerCase().includes(q) ||
      String(s.destino_texto || '').toLowerCase().includes(q) ||
      String(s.direccion_origen || '').toLowerCase().includes(q) ||
      String(s.estado || '').toLowerCase().includes(q)
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl">
          <div className="flex items-center gap-3">
            <img
              src="/logo-ferrari.jpg"
              alt="DOMICILIOS FERRARI"
              className="h-12 w-12 rounded-full object-cover border-2 border-red-500 shadow-lg shrink-0"
            />
            <div>
              <h1 className="text-xl font-extrabold text-white">
                Panel de Administración — <span className="text-red-500">DOMICILIOS FERRARI</span>
              </h1>
              <p className="text-xs text-slate-400">
                Sesión: <strong className="text-slate-200">{user?.nombre}</strong> (ADMIN)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={cargarResumen}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} />
              Actualizar
            </button>

            <button
              type="button"
              onClick={() => navigate('/secretaria')}
              className="px-3.5 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/40 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Headset className="h-4 w-4" /> Ir a Despacho
            </button>

            <button
              type="button"
              onClick={() => abrirModal('TAXISTA')}
              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Registrar Domiciliario
            </button>

            <button
              type="button"
              onClick={() => abrirModal('SECRETARIA')}
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Headset className="h-4 w-4" /> Registrar Secretaria
            </button>

            <button
              type="button"
              disabled={!puedeAgregarAdmin}
              onClick={() => abrirModal('ADMIN')}
              title={
                puedeAgregarAdmin
                  ? 'Agregar nuevo administrador'
                  : 'Límite alcanzado: máximo 3 administradores'
              }
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border ${
                puedeAgregarAdmin
                  ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/40 cursor-pointer'
                  : 'bg-slate-800 text-slate-500 border-slate-700 cursor-not-allowed'
              }`}
            >
              <UserPlus className="h-4 w-4" />
              Agregar Admin ({totalAdmins}/{maxAdmins})
            </button>

            <BotonLogout />
          </div>
        </header>

        {feedback && !modalTipo && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
              feedback.tipo === 'error'
                ? 'bg-red-500/15 border-red-500/40 text-red-300'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            }`}
          >
            <span>{feedback.texto}</span>
            <button type="button" onClick={() => setFeedback(null)} className="hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Tarjetas KPI */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Clientes Registrados</span>
              <Users className="h-4 w-4 text-blue-400" />
            </div>
            <p className="text-2xl font-extrabold text-white">{resumen.clientes.length}</p>
            <p className="text-[11px] text-amber-400 mt-1 flex items-center gap-1">
              <Crown className="h-3 w-3" /> {totalVips} clientes VIP activos
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Domiciliarios (Motos)</span>
              <Bike className="h-4 w-4 text-red-400" />
            </div>
            <p className="text-2xl font-extrabold text-white">{resumen.taxistas.length}</p>
            <p className="text-[11px] text-emerald-400 mt-1">{taxistasEnLinea} disponibles en línea</p>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Opiniones de Clientes</span>
              <MessageSquare className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-extrabold text-white">{resumen.opiniones.length}</p>
            <p className="text-[11px] text-amber-300 mt-1 flex items-center gap-1">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> Promedio {promedioCalificacion} / 5.0
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Administradores</span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-extrabold text-white">
              {totalAdmins} <span className="text-sm text-slate-400 font-normal">/ {maxAdmins}</span>
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              {puedeAgregarAdmin
                ? `Puedes agregar ${maxAdmins - totalAdmins} más`
                : 'Cupo máximo alcanzado'}
            </p>
          </div>
        </section>

        {/* Barra de porcentajes de servicios por domiciliario (hoy) */}
        <BarraPorcentajeDomiciliarios estadisticas={resumen.estadisticas_dia} />

        {/* Tabs y Buscador */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-4 border-b border-slate-800">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'servicios', label: `Servicios (${(resumen.servicios_hoy || []).length})` },
                { id: 'clientes', label: `Clientes (${resumen.clientes.length})` },
                { id: 'taxistas', label: `Domiciliarios (${resumen.taxistas.length})` },
                { id: 'secretarias', label: `Secretarias (${(resumen.secretarias || []).length})` },
                { id: 'opiniones', label: `Opiniones (${resumen.opiniones.length})` },
                { id: 'admins', label: `Admins (${totalAdmins}/${maxAdmins})` },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    tab === item.id
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab !== 'admins' && (
              <div className="relative w-full md:w-72">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar por nombre, placa, teléfono..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            {tab === 'servicios' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Fecha y Hora</th>
                    <th className="px-4 py-3">Domiciliario</th>
                    <th className="px-4 py-3">% del Día</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Destino / Descripción</th>
                    <th className="px-4 py-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {serviciosFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        No hay servicios registrados hoy.
                      </td>
                    </tr>
                  ) : (
                    serviciosFiltrados.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-slate-400">#{s.id}</td>
                        <td className="px-4 py-3 font-mono text-slate-300 whitespace-nowrap">
                          {s.creado_en
                            ? new Date(s.creado_en).toLocaleString('es-CO', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-white">
                          {s.domiciliario_nombre ? (
                            <>
                              {s.domiciliario_nombre}{' '}
                              {s.domiciliario_placa && (
                                <span className="text-amber-400 font-mono">
                                  ({s.domiciliario_placa})
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-500 italic">Sin asignar</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/40 text-red-300 font-mono font-bold text-[10px]">
                            {Number(s.porcentaje_domiciliario || 0)}%
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-300">{s.cliente_nombre || '—'}</td>
                        <td className="px-4 py-3 text-slate-200 max-w-xs">
                          <span className="block truncate">{s.destino_texto || 'A convenir'}</span>
                          {s.direccion_origen && (
                            <span className="block text-[10px] text-slate-400 truncate">
                              Origen: {s.direccion_origen}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              s.estado === 'FINALIZADO'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : s.estado === 'CANCELADO'
                                ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            }`}
                          >
                            {s.estado}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'clientes' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Nombre</th>
                    <th className="px-4 py-3">Teléfono</th>
                    <th className="px-4 py-3">Correo</th>
                    <th className="px-4 py-3">Barrio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {clientesFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        No hay clientes registrados para mostrar.
                      </td>
                    </tr>
                  ) : (
                    clientesFiltrados.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-semibold text-white">{c.nombre}</td>
                        <td className="px-4 py-3 font-mono text-slate-300">{c.telefono}</td>
                        <td className="px-4 py-3 text-slate-400">{c.email || '—'}</td>
                        <td className="px-4 py-3 text-slate-300">{c.barrio_frecuente || 'Centro'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'taxistas' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Conductor</th>
                    <th className="px-4 py-3">Teléfono</th>
                    <th className="px-4 py-3">Placa</th>
                    <th className="px-4 py-3">Vehículo</th>
                    <th className="px-4 py-3">Licencia</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Pago</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {taxistasFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        No hay taxistas registrados para mostrar.
                      </td>
                    </tr>
                  ) : (
                    taxistasFiltrados.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-semibold text-white">{t.nombre}</td>
                        <td className="px-4 py-3 font-mono text-slate-300">{t.telefono}</td>
                        <td className="px-4 py-3 font-mono font-bold text-amber-400">{t.placa}</td>
                        <td className="px-4 py-3 text-slate-300">{t.modelo_vehiculo || '—'}</td>
                        <td className="px-4 py-3 text-slate-400">{t.numero_licencia || '—'}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              String(t.estado_servicio).toUpperCase() === 'DISPONIBLE'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {t.estado_servicio || 'INACTIVO'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            disabled={actualizandoPagoId === t.id}
                            onClick={() => handleTogglePagadoTaxista(t)}
                            title="Clic para cambiar estado de pago"
                            className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide transition-colors cursor-pointer disabled:opacity-50 ${
                              t.pagado
                                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/50'
                                : 'bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/50'
                            }`}
                          >
                            {actualizandoPagoId === t.id
                              ? 'GUARDANDO...'
                              : t.pagado
                              ? 'PAGADO'
                              : 'NO PAGADO'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'opiniones' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Viaje</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Taxista</th>
                    <th className="px-4 py-3">Calificación</th>
                    <th className="px-4 py-3">Opinión</th>
                    <th className="px-4 py-3">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {opinionesFiltradas.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        Aún no hay opiniones registradas por los clientes.
                      </td>
                    </tr>
                  ) : (
                    opinionesFiltradas.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-slate-400">#{o.viaje_id}</td>
                        <td className="px-4 py-3 font-semibold text-white">{o.pasajero_nombre || 'Cliente'}</td>
                        <td className="px-4 py-3 text-slate-300">
                          {o.taxista_nombre || 'Conductor'}{' '}
                          {o.taxista_placa && (
                            <span className="text-amber-400 font-mono">({o.taxista_placa})</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-amber-400 font-bold">
                          <span className="inline-flex items-center gap-1">
                            {Array.from({ length: Number(o.puntuacion || 0) }).map((_, idx) => (
                              <Star key={idx} className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            ))}
                            <span className="ml-1">({o.puntuacion}/5)</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-300 max-w-xs">
                          {o.comentario || <span className="italic text-slate-500">Sin comentario</span>}
                        </td>
                        <td className="px-4 py-3 text-slate-400">
                          {o.creado_en ? new Date(o.creado_en).toLocaleDateString('es-CO') : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'secretarias' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Nombre</th>
                    <th className="px-4 py-3">Teléfono</th>
                    <th className="px-4 py-3">Correo</th>
                    <th className="px-4 py-3">Creado en</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(resumen.secretarias || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        Aún no hay secretarias registradas.
                      </td>
                    </tr>
                  ) : (
                    (resumen.secretarias || []).map((s) => (
                      <tr key={s.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-semibold text-sky-300 flex items-center gap-1.5">
                          <Headset className="h-3.5 w-3.5" /> {s.nombre}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300">{s.telefono}</td>
                        <td className="px-4 py-3 text-slate-400">{s.email || '—'}</td>
                        <td className="px-4 py-3 text-slate-400">
                          {s.creado_en ? new Date(s.creado_en).toLocaleDateString('es-CO') : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'admins' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Nombre</th>
                    <th className="px-4 py-3">Teléfono</th>
                    <th className="px-4 py-3">Correo</th>
                    <th className="px-4 py-3">Creado en</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(resumen.admins || []).map((a) => (
                    <tr key={a.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold text-amber-300 flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5" /> {a.nombre}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">{a.telefono}</td>
                      <td className="px-4 py-3 text-slate-400">{a.email || '—'}</td>
                      <td className="px-4 py-3 text-slate-400">
                        {a.creado_en ? new Date(a.creado_en).toLocaleDateString('es-CO') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* Modal para crear Taxista o Administrador (máx. 3) */}
      {modalTipo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 text-white space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-extrabold text-red-400 flex items-center gap-2">
                {modalTipo === 'ADMIN' ? (
                  <ShieldCheck className="h-4 w-4" />
                ) : modalTipo === 'SECRETARIA' ? (
                  <Headset className="h-4 w-4" />
                ) : (
                  <Bike className="h-4 w-4" />
                )}
                {modalTipo === 'ADMIN'
                  ? `Agregar Administrador (${totalAdmins}/${maxAdmins})`
                  : modalTipo === 'SECRETARIA'
                  ? 'Registrar Nueva Secretaria'
                  : 'Registrar Nuevo Domiciliario'}
              </h3>
              <button
                type="button"
                onClick={() => setModalTipo(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {feedback?.tipo === 'error' && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-300">
                {feedback.texto}
              </div>
            )}

            {modalTipo === 'TAXISTA' && (
              <div className="p-3 rounded-xl bg-slate-800/70 border border-amber-500/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-amber-300">Carga masiva por CSV</span>
                  <button
                    type="button"
                    onClick={handleDescargarPlantillaCsv}
                    className="text-[10px] text-slate-300 hover:text-amber-300 flex items-center gap-1 underline cursor-pointer"
                  >
                    <Download className="h-3 w-3" /> Plantilla CSV
                  </button>
                </div>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv"
                  onChange={handleImportarCsv}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={subiendoCsv}
                  onClick={() => csvInputRef.current?.click()}
                  className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  {subiendoCsv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {subiendoCsv ? 'Importando domiciliarios...' : 'Importar archivo CSV'}
                </button>
                {resultadoCsv && (
                  <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] space-y-1">
                    <p className="text-emerald-300 font-semibold">
                      Registrados: {resultadoCsv.registrados} / {resultadoCsv.total_filas}
                      {resultadoCsv.fallidos > 0 && (
                        <span className="text-amber-300"> · Omitidos: {resultadoCsv.fallidos}</span>
                      )}
                    </p>
                    {Array.isArray(resultadoCsv.errores) && resultadoCsv.errores.length > 0 && (
                      <ul className="max-h-20 overflow-y-auto text-[10px] text-red-300 space-y-0.5">
                        {resultadoCsv.errores.map((err, i) => (
                          <li key={i}>
                            Fila {err.fila} ({err.placa || err.telefono || 'sin dato'}): {err.motivo}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleCrearUsuario} className="space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="Nombre completo *"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
              />
              <input
                type="tel"
                required
                placeholder="Teléfono móvil *"
                value={form.telefono}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
              />
              <input
                type="email"
                placeholder="Correo electrónico"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Contraseña (mín. 6 caracteres) *"
                value={form.contrasena}
                onChange={(e) => setForm({ ...form, contrasena: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
              />

              {modalTipo === 'TAXISTA' && (
                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  <input
                    type="text"
                    required
                    placeholder="Placa de la moto (ej. TMP4) *"
                    value={form.placa}
                    onChange={(e) => setForm({ ...form, placa: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white uppercase font-mono focus:outline-none focus:border-red-500"
                  />
                  <input
                    type="text"
                    placeholder="Modelo de la moto (opcional)"
                    value={form.modelo_vehiculo}
                    onChange={(e) => setForm({ ...form, modelo_vehiculo: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-red-500"
                  />
                  <input
                    type="text"
                    placeholder="Número de licencia (opcional)"
                    value={form.numero_licencia}
                    onChange={(e) => setForm({ ...form, numero_licencia: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalTipo(null)}
                  className="px-4 py-2 rounded-xl text-slate-400 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  {guardando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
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

export default PanelAdmin;
