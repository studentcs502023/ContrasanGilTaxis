import React, { useState, useEffect } from 'react';
import { Clock, Check, X } from 'lucide-react';

const HORAS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTOS_RAPIDOS = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

const aFormato12 = (hhmm) => {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) {
    return { hora12: 8, minuto: '00', ampm: 'AM' };
  }
  const [hStr, mStr] = hhmm.split(':');
  const h24 = parseInt(hStr, 10);
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const hora12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hora12, minuto: mStr, ampm };
};

const aFormato24 = (hora12, minuto, ampm) => {
  let h24 = Number(hora12) % 12;
  if (ampm === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;
};

export const RelojSelectorHora = ({ value, onChange }) => {
  const [abierto, setAbierto] = useState(false);
  const inicial = aFormato12(value);
  const [hora12, setHora12] = useState(inicial.hora12);
  const [minuto, setMinuto] = useState(inicial.minuto);
  const [ampm, setAmpm] = useState(inicial.ampm);

  useEffect(() => {
    if (value) {
      const parsed = aFormato12(value);
      setHora12(parsed.hora12);
      setMinuto(parsed.minuto);
      setAmpm(parsed.ampm);
    }
  }, [value]);

  const confirmarHora = () => {
    onChange(aFormato24(hora12, minuto, ampm));
    setAbierto(false);
  };

  const etiquetaMostrada = value
    ? `${String(inicial.hora12).padStart(2, '0')}:${inicial.minuto} ${inicial.ampm}`
    : 'Hora diaria *';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={`w-full px-3 py-2 rounded-xl bg-slate-950 border text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
          value
            ? 'border-amber-500/70 text-amber-300'
            : 'border-slate-700 text-slate-400 hover:border-amber-500/60'
        }`}
      >
        <span className="font-mono truncate">{etiquetaMostrada}</span>
        <Clock className="h-4 w-4 text-amber-400 shrink-0" />
      </button>

      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs bg-slate-900 border border-amber-500/40 rounded-2xl p-4 shadow-2xl space-y-4 text-white">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Clock className="h-4 w-4" /> Asignar hora diaria
              </span>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Visor digital del reloj */}
            <div className="flex items-center justify-center gap-2 bg-slate-950 border border-slate-800 rounded-xl py-3">
              <span className="text-3xl font-black font-mono text-white">
                {String(hora12).padStart(2, '0')}:{minuto}
              </span>
              <div className="flex flex-col gap-1">
                {['AM', 'PM'].map((periodo) => (
                  <button
                    key={periodo}
                    type="button"
                    onClick={() => setAmpm(periodo)}
                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                      ampm === periodo
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {periodo}
                  </button>
                ))}
              </div>
            </div>

            {/* Selector de Hora (1-12) */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase text-slate-400">Hora</p>
              <div className="grid grid-cols-6 gap-1.5">
                {HORAS_12.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHora12(h)}
                    className={`py-1.5 rounded-lg text-xs font-mono font-bold cursor-pointer ${
                      hora12 === h
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {String(h).padStart(2, '0')}
                  </button>
                ))}
              </div>
            </div>

            {/* Selector de Minutos */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase text-slate-400">Minutos</p>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={Number(minuto)}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                    setMinuto(String(v).padStart(2, '0'));
                  }}
                  className="w-14 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-center text-white"
                />
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {MINUTOS_RAPIDOS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMinuto(m)}
                    className={`py-1.5 rounded-lg text-xs font-mono font-bold cursor-pointer ${
                      minuto === m
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={confirmarHora}
              className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="h-4 w-4" /> Confirmar Hora ({String(hora12).padStart(2, '0')}:{minuto} {ampm})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default RelojSelectorHora;
