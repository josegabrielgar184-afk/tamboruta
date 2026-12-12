import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 🪶 Modo liviano: gasta menos datos cuando la señal es mala.
 *
 * Se activa solo si el celular avisa señal lenta (2G) o "ahorro de datos" (Chrome Android),
 * o a mano desde Perfil. En modo liviano: el mapa empieza oculto y las fotos se piden más chicas.
 * Las fotos SIEMPRE se piden comprimidas a Cloudinary (f_auto, q_auto, ancho justo).
 */

const CLAVE_MANUAL = 'tr_modo_liviano'; // '1' forzado · '0' apagado · null automático

type Preferencia = 'auto' | 'si' | 'no';

function conexionLentaDelNavegador(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const c: any = (navigator as any).connection;
  if (!c) return false;
  if (c.saveData === true) return true;
  return c.effectiveType === 'slow-2g' || c.effectiveType === '2g';
}

let estadoGlobal = { preferencia: 'auto' as Preferencia, lenta: conexionLentaDelNavegador() };
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

let iniciado = false;
function iniciar() {
  if (iniciado) return;
  iniciado = true;
  AsyncStorage.getItem(CLAVE_MANUAL)
    .then((v) => {
      estadoGlobal = { ...estadoGlobal, preferencia: v === '1' ? 'si' : v === '0' ? 'no' : 'auto' };
      avisar();
    })
    .catch(() => {});
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    const c: any = (navigator as any).connection;
    c?.addEventListener?.('change', () => {
      estadoGlobal = { ...estadoGlobal, lenta: conexionLentaDelNavegador() };
      avisar();
    });
  }
}

export function useModoLiviano(): {
  liviano: boolean;
  automatico: boolean;
  preferencia: Preferencia;
  cambiarPreferencia: (p: Preferencia) => void;
} {
  const [, forzar] = useState(0);
  useEffect(() => {
    iniciar();
    const f = () => forzar((n) => n + 1);
    oyentes.add(f);
    return () => {
      oyentes.delete(f);
    };
  }, []);
  const { preferencia, lenta } = estadoGlobal;
  const liviano = preferencia === 'si' || (preferencia === 'auto' && lenta);
  return {
    liviano,
    automatico: preferencia === 'auto' && lenta,
    preferencia,
    cambiarPreferencia: (p) => {
      estadoGlobal = { ...estadoGlobal, preferencia: p };
      if (p === 'auto') AsyncStorage.removeItem(CLAVE_MANUAL).catch(() => {});
      else AsyncStorage.setItem(CLAVE_MANUAL, p === 'si' ? '1' : '0').catch(() => {});
      avisar();
    },
  };
}

/** Lectura directa (sin hook) para funciones sueltas. */
export function esModoLiviano(): boolean {
  const { preferencia, lenta } = estadoGlobal;
  return preferencia === 'si' || (preferencia === 'auto' && lenta);
}

/**
 * Foto comprimida de Cloudinary con el ancho justo para donde se muestra.
 * Ej: .../image/upload/v123/abc.jpg → .../image/upload/f_auto,q_auto,w_400,c_limit/v123/abc.jpg
 * En modo liviano: más chica y con calidad baja. Otras URLs se devuelven igual.
 */
export function imagenLigera(url: string | null | undefined, ancho: number): string {
  const u = String(url || '');
  if (!u.includes('res.cloudinary.com') || !u.includes('/image/upload/')) return u;
  const [antes, despues] = u.split('/image/upload/');
  // Si ya trae transformaciones (algo como "w_300,..." antes de la versión), no tocar
  if (/^[a-z]{1,3}_[^/]+\//.test(despues) && !/^v\d+\//.test(despues)) return u;
  const liviano = esModoLiviano();
  const w = Math.round(liviano ? Math.min(ancho, 320) : ancho);
  const q = liviano ? 'q_auto:low' : 'q_auto';
  return `${antes}/image/upload/f_auto,${q},w_${w},c_limit/${despues}`;
}
