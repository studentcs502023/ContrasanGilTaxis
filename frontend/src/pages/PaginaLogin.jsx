import React from 'react';
import { Bike } from 'lucide-react';
import { FormLogin } from '../components/FormLogin';
import { ContactoWhatsappFerrari } from '../components/ContactoWhatsappFerrari';

export const PaginaLogin = () => {
  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-slate-950 p-4 gap-5">
      <div className="text-center flex flex-col items-center">
        <img
          src="/logo-ferrari.jpg"
          alt="Logo DOMICILIOS FERRARI"
          className="w-28 h-28 rounded-full object-cover border-2 border-red-500 shadow-2xl mb-3"
        />
        <div className="inline-flex items-center gap-2 text-red-500">
          <Bike className="h-6 w-6" />
          <h1 className="text-3xl font-black tracking-tight text-white">
            DOMICILIOS <span className="text-red-500">FERRARI</span>
          </h1>
        </div>
        <p className="text-sm text-slate-400 mt-1">
          Servicio de motos y domicilios en San Gil · Inicia sesión para continuar
        </p>
      </div>

      <FormLogin />

      <ContactoWhatsappFerrari />
    </div>
  );
};

export default PaginaLogin;
