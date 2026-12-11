// src/api/geocodingService.js
import axios from 'axios';

// Búsqueda de direcciones delimitada a la zona de San Gil, Santander
export const buscarDireccionSanGil = async (query) => {
  if (!query || query.trim().length < 3) return [];

  try {
    const response = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: {
        q: `${query}, San Gil, Santander, Colombia`,
        format: 'json',
        addressdetails: 1,
        limit: 5,
      },
    });

    return response.data.map((item) => ({
      nombre: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
    }));
  } catch (error) {
    console.error('Error al autocompletar la dirección:', error);
    return [];
  }
};

let ultimaConsultaReverse = { key: '', texto: '' };

// Geocodificación inversa: convierte (lat, lng) en dirección o lugar legible (ej. Parque Principal, edificio, calle)
export const obtenerDireccionPorCoordenadas = async (lat, lng) => {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;

  const key = `${latNum.toFixed(4)},${lngNum.toFixed(4)}`;
  if (ultimaConsultaReverse.key === key && ultimaConsultaReverse.texto) {
    return ultimaConsultaReverse.texto;
  }

  try {
    const response = await axios.get('https://nominatim.openstreetmap.org/reverse', {
      params: {
        lat: latNum,
        lon: lngNum,
        format: 'json',
        addressdetails: 1,
        zoom: 18,
      },
    });

    const data = response.data || {};
    const addr = data.address || {};
    const lugar =
      addr.amenity ||
      addr.building ||
      addr.leisure ||
      addr.tourism ||
      addr.shop ||
      (addr.road ? `${addr.road}${addr.house_number ? ` #${addr.house_number}` : ''}` : null);
    const zona = addr.neighbourhood || addr.suburb || addr.quarter || addr.city || addr.town || addr.village;

    const texto = [lugar, zona].filter(Boolean).join(', ') || data.display_name?.split(',').slice(0, 2).join(', ') || null;
    if (texto) {
      ultimaConsultaReverse = { key, texto };
    }
    return texto;
  } catch (error) {
    console.error('Error en geocodificación inversa:', error);
    return null;
  }
};