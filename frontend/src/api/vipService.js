import axiosClient from './axiosClient';

export const vipService = {
  obtenerEstadoVip: async () => {
    const response = await axiosClient.get('/suscripciones-vip/mi-estado');
    return response.data;
  },

  iniciarPagoWompi: async (planId = 'VIP_30_DIAS') => {
    const response = await axiosClient.post('/suscripciones-vip/iniciar', {
      plan_id: planId,
    });
    return response.data;
  },

  verificarPagoWompi: async (referencia) => {
    const response = await axiosClient.get(`/suscripciones-vip/verificar-pago/${referencia}`);
    return response.data;
  },

  activarVipDemo: async (metodoPago = 'NEQUI', diasActivados = 30) => {
    const response = await axiosClient.post('/suscripciones-vip/activar-demo', {
      metodo_pago: metodoPago,
      dias_activados: diasActivados,
    });
    return response.data;
  },

  cancelarVip: async () => {
    const response = await axiosClient.post('/suscripciones-vip/cancelar');
    return response.data;
  },

  guardarPreferencias: async (preferencias) => {
    const response = await axiosClient.put('/suscripciones-vip/preferencias', preferencias);
    return response.data;
  },

  crearRuta: async (rutaData) => {
    const response = await axiosClient.post('/suscripciones-vip/rutas', rutaData);
    return response.data;
  },

  eliminarRuta: async (rutaId) => {
    const response = await axiosClient.delete(`/suscripciones-vip/rutas/${rutaId}`);
    return response.data;
  },

  pedirViajeExpress: async (rutaId, coords, barrio = 'Centro', alcanceGlobal = true) => {
    const response = await axiosClient.post(`/suscripciones-vip/viaje-express/${rutaId}`, {
      latitud_origen: coords?.lat ?? null,
      longitud_origen: coords?.lng ?? null,
      barrio_origen: barrio,
      alcance_global: alcanceGlobal,
    });
    return response.data;
  },
};

export default vipService;
