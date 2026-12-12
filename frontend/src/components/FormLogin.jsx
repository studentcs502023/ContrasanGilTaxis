import React, { useState } from 'react';
import { Phone, Lock, LogIn, Loader2, AlertCircle, KeyRound, X, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom'; // 1. Importar useNavigate
import { useAuth } from '../hooks/useAuth';
import axiosClient from '../api/axiosClient';

export const FormLogin = () => {
  const { login } = useAuth();
  const navigate = useNavigate(); // 2. Inicializar el hook de navegación

  const [formData, setFormData] = useState({
    telefono: '',
    contrasena: '',
  });

  const [cargando, setCargando] = useState(false);
  const [errorMensaje, setErrorMensaje] = useState(null);

  // Estados para "Olvidé mi contraseña"
  const [modalRecuperar, setModalRecuperar] = useState(false);
  const [pasoRecuperar, setPasoRecuperar] = useState(1); // 1: pedir código, 2: confirmar código + nueva clave
  const [identRecuperar, setIdentRecuperar] = useState('');
  const [codigoRecuperar, setCodigoRecuperar] = useState('');
  const [nuevaContrasena, setNuevaContrasena] = useState('');
  const [cargandoRecuperar, setCargandoRecuperar] = useState(false);
  const [msgRecuperar, setMsgRecuperar] = useState(null);

  // Extrae mensajes de error formateados del backend (FastAPI / Pydantic)
  const extraerError = (error) => {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail.map((e) => `${e.loc?.join('.') || 'campo'}: ${e.msg}`).join(' | ');
    }
    return error.message || 'Credenciales incorrectas. Verifica tu teléfono y contraseña.';
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errorMensaje) setErrorMensaje(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMensaje(null);

    if (!formData.telefono || !formData.contrasena) {
      setErrorMensaje('Por favor ingresa tu teléfono y contraseña.');
      return;
    }

    setCargando(true);
    try {
      // Petición al backend con el esquema LoginRequest
      await login({
        telefono: formData.telefono.trim(),
        contrasena: formData.contrasena,
      });

      // 3. Redirección explícita a la vista del mapa tras un inicio de sesión exitoso
      navigate('/mapa', { replace: true });
    } catch (err) {
      if (err.response?.status === 404) {
        navigate('/registro', {
          replace: true,
          state: { telefono: formData.telefono.trim(), esNuevo: true },
        });
        return;
      }
      setErrorMensaje(extraerError(err));
    } finally {
      setCargando(false);
    }
  };

  const abrirModalRecuperar = () => {
    setIdentRecuperar(formData.telefono.trim());
    setCodigoRecuperar('');
    setNuevaContrasena('');
    setPasoRecuperar(1);
    setMsgRecuperar(null);
    setModalRecuperar(true);
  };

  const handleSolicitarCodigo = async (e) => {
    e.preventDefault();
    if (!identRecuperar.trim()) return;
    setCargandoRecuperar(true);
    setMsgRecuperar(null);
    try {
      const { data } = await axiosClient.post('/auth/olvide-contrasena', {
        telefono_o_email: identRecuperar.trim(),
      });
      setMsgRecuperar({ tipo: 'ok', texto: data.mensaje });
      setPasoRecuperar(2);
    } catch (err) {
      setMsgRecuperar({ tipo: 'error', texto: extraerError(err) });
    } finally {
      setCargandoRecuperar(false);
    }
  };

  const handleRestablecerContrasena = async (e) => {
    e.preventDefault();
    setCargandoRecuperar(true);
    setMsgRecuperar(null);
    try {
      const { data } = await axiosClient.post('/auth/restablecer-contrasena', {
        telefono_o_email: identRecuperar.trim(),
        codigo: codigoRecuperar.trim(),
        nueva_contrasena: nuevaContrasena,
      });
      setMsgRecuperar({ tipo: 'ok', texto: data.mensaje });
      setTimeout(() => {
        setModalRecuperar(false);
      }, 1800);
    } catch (err) {
      setMsgRecuperar({ tipo: 'error', texto: extraerError(err) });
    } finally {
      setCargandoRecuperar(false);
    }
  };

  return (
    <div className="w-full max-w-md p-6 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl text-white">
      {/* Alerta de error */}
      {errorMensaje && (
        <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2 text-xs text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMensaje}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Campo Teléfono */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Teléfono Móvil
          </label>
          <div className="relative">
            <Phone className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
            <input
              type="tel"
              name="telefono"
              value={formData.telefono}
              onChange={handleChange}
              placeholder="Ej: 3101234567"
              required
              className="w-full pl-9 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 transition-colors"
            />
          </div>
        </div>

        {/* Campo Contraseña */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Contraseña
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
            <input
              type="password"
              name="contrasena"
              value={formData.contrasena}
              onChange={handleChange}
              placeholder="••••••••"
              required
              className="w-full pl-9 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 transition-colors"
            />
          </div>
        </div>

        {/* Botón de Ingreso */}
        <button
          type="submit"
          disabled={cargando}
          className="w-full mt-2 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm rounded-xl transition-colors shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {cargando ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-slate-950" />
              <span>Verificando credenciales...</span>
            </>
          ) : (
            <>
              <LogIn className="h-4 w-4" />
              <span>Iniciar Sesión</span>
            </>
          )}
        </button>
      </form>

      <div className="mt-4 pt-4 border-t border-slate-800 space-y-2 text-center">
        <button
          type="button"
          onClick={abrirModalRecuperar}
          className="text-xs text-slate-300 hover:text-amber-400 underline cursor-pointer inline-flex items-center gap-1"
        >
          <KeyRound className="h-3.5 w-3.5" /> ¿Olvidaste tu contraseña?
        </button>

        <p className="text-xs text-slate-400">
          ¿Eres usuario nuevo?{' '}
          <button
            type="button"
            onClick={() => navigate('/registro', { state: { telefono: formData.telefono.trim() } })}
            className="text-amber-400 hover:text-amber-300 font-bold underline cursor-pointer"
          >
            Regístrate aquí
          </button>
        </p>
      </div>

      {/* Modal Olvidé mi contraseña (Brevo OTP) */}
      {modalRecuperar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="text-sm font-bold text-amber-400 flex items-center gap-1.5">
                <KeyRound className="h-4 w-4" /> Recuperar Contraseña
              </h3>
              <button
                type="button"
                onClick={() => setModalRecuperar(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {msgRecuperar && (
              <div
                className={`p-2.5 rounded-xl text-xs border flex items-start gap-2 ${
                  msgRecuperar.tipo === 'error'
                    ? 'bg-red-500/15 border-red-500/40 text-red-300'
                    : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                }`}
              >
                {msgRecuperar.tipo === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{msgRecuperar.texto}</span>
              </div>
            )}

            {pasoRecuperar === 1 ? (
              <form onSubmit={handleSolicitarCodigo} className="space-y-3 text-xs">
                <p className="text-slate-400">
                  Ingresa tu teléfono o correo registrado y te enviaremos un código de verificación a tu Gmail.
                </p>
                <input
                  type="text"
                  required
                  value={identRecuperar}
                  onChange={(e) => setIdentRecuperar(e.target.value)}
                  placeholder="Teléfono o correo electrónico"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={cargandoRecuperar}
                  className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {cargandoRecuperar && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Enviar código al correo
                </button>
              </form>
            ) : (
              <form onSubmit={handleRestablecerContrasena} className="space-y-3 text-xs">
                <input
                  type="text"
                  required
                  value={codigoRecuperar}
                  onChange={(e) => setCodigoRecuperar(e.target.value)}
                  placeholder="Código de 6 dígitos"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono tracking-widest text-center focus:outline-none focus:border-amber-400"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={nuevaContrasena}
                  onChange={(e) => setNuevaContrasena(e.target.value)}
                  placeholder="Nueva contraseña (mín. 6 caracteres)"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={cargandoRecuperar}
                  className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {cargandoRecuperar && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Guardar nueva contraseña
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default FormLogin;