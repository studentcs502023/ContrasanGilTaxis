import React from 'react';
import { BarChart3, Bike } from 'lucide-react';

export const BarraPorcentajeDomiciliarios = ({ estadisticas }) => {
  const totalDia = estadisticas?.total_dia || 0;
  const lista = estadisticas?.por_domiciliario || [];

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-red-500" />
          Porcentaje de servicios hoy por domiciliario
        </h2>
        <span className="px-3 py-1 rounded-full bg-red-600/20 border border-red-500/40 text-red-300 text-xs font-extrabold">
          Total hoy: {totalDia} {totalDia === 1 ? 'servicio' : 'servicios'}
        </span>
      </div>

      {lista.length === 0 ? (
        <p className="text-xs text-slate-500 text-center py-3">
          No hay domiciliarios registrados para mostrar estadísticas.
        </p>
      ) : (
        <div className="space-y-3">
          {lista.map((item) => {
            const pct = Number(item.porcentaje || 0);
            return (
              <div key={item.taxista_id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-200 flex items-center gap-1.5 min-w-0">
                    <Bike className="h-3.5 w-3.5 text-red-400 shrink-0" />
                    <span className="truncate">{item.nombre}</span>
                    <span className="text-amber-400 font-mono text-[11px]">({item.placa})</span>
                  </span>
                  <span className="font-mono text-slate-300 shrink-0">
                    <strong className="text-white">{item.total_servicios}</strong> servicios ·{' '}
                    <strong className="text-red-400">{pct}%</strong>
                  </span>
                </div>

                <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden border border-slate-700/70">
                  <div
                    className="h-full bg-gradient-to-r from-red-600 to-amber-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default BarraPorcentajeDomiciliarios;
