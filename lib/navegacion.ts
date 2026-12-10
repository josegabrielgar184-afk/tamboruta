import { Platform } from 'react-native';

/**
 * Recuerda a dónde volver después del login (por ejemplo, la tienda que el vecino abrió
 * desde un enlace compartido). Se guarda en memoria y, en la web, también en sessionStorage
 * para sobrevivir al inicio de sesión con Google.
 */
const CLAVE = 'tamboruta_volver_a';
let rutaRetorno: string | null = null;

function rutaValida(ruta: string | null | undefined): ruta is string {
  // Solo rutas internas de la app (nunca URLs externas)
  return typeof ruta === 'string' && ruta.startsWith('/') && !ruta.startsWith('//');
}

export function guardarRutaRetorno(ruta: string) {
  if (!rutaValida(ruta)) return;
  rutaRetorno = ruta;
  if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(CLAVE, ruta);
    } catch {}
  }
}

/** Devuelve la ruta guardada (una sola vez) y la borra. */
export function tomarRutaRetorno(): string | null {
  let ruta = rutaRetorno;
  rutaRetorno = null;
  if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') {
    try {
      ruta = ruta || sessionStorage.getItem(CLAVE);
      sessionStorage.removeItem(CLAVE);
    } catch {}
  }
  return rutaValida(ruta) ? ruta : null;
}
