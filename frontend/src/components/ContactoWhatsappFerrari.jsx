import React from 'react';
import { MessageCircle, Phone } from 'lucide-react';

export const CONTACTOS_FERRARI = [
  { numero: '322 922 4061', wa: '573229224061', etiqueta: 'Línea 1 · WhatsApp' },
  { numero: '317 414 3244', wa: '573174143244', etiqueta: 'Línea 2 · Celular / WhatsApp' },
  { numero: '304 664 8763', wa: '573046648763', etiqueta: 'Línea 3 · WhatsApp' },
];

const MENSAJE_WA = encodeURIComponent(
  'Hola DOMICILIOS FERRARI, necesito solicitar un servicio en moto en San Gil.'
);

export const ContactoWhatsappFerrari = ({ compacto = false }) => {
  return (
    <div
      className={`w-full ${
        compacto
          ? 'bg-slate-800/70 border border-slate-700/80 rounded-xl p-2.5 space-y-2'
          : 'max-w-md bg-slate-900/95 border border-red-500/30 rounded-2xl p-4 shadow-xl space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
            Contacto directo WhatsApp
          </span>
        </div>
        <span className="text-[10px] font-bold text-red-400">DOMICILIOS FERRARI</span>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        {CONTACTOS_FERRARI.map((c) => (
          <div
            key={c.wa}
            className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"
          >
            <div className="min-w-0">
              <p className="text-sm font-extrabold font-mono text-white tracking-wide">
                {c.numero}
              </p>
              {!compacto && (
                <p className="text-[10px] text-slate-400">{c.etiqueta}</p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={`tel:+${c.wa}`}
                title={`Llamar al ${c.numero}`}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              >
                <Phone className="h-3.5 w-3.5" />
              </a>
              <a
                href={`https://wa.me/${c.wa}?text=${MENSAJE_WA}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
