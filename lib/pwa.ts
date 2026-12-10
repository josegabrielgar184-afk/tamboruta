import { Platform } from 'react-native';

/**
 * Ayudas para instalar TamboRuta como app desde el navegador (PWA).
 * Todo es seguro de llamar en Android/iOS nativo: ahí simplemente devuelve "no aplica".
 */

export type SistemaMovil = 'android' | 'ios' | 'otro';

export interface InfoNavegador {
  /** Corre en un navegador web (no en la app nativa) */
  esWeb: boolean;
  so: SistemaMovil;
  esMovil: boolean;
  /** Navegador interno de WhatsApp, Facebook, Instagram, Messenger, TikTok… (no permite instalar) */
  enNavegadorInterno: boolean;
  nombreNavegadorInterno: string | null;
  /** Safari de iPhone/iPad (instala con Compartir → Agregar a inicio) */
  esSafariIOS: boolean;
}

function userAgent(): string {
  if (typeof navigator === 'undefined') return '';
  return navigator.userAgent || '';
}

export function detectarNavegador(): InfoNavegador {
  const esWeb = Platform.OS === 'web' && typeof window !== 'undefined';
  if (!esWeb) {
    return {
      esWeb: false,
      so: Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'otro',
      esMovil: true,
      enNavegadorInterno: false,
      nombreNavegadorInterno: null,
      esSafariIOS: false,
    };
  }

  const ua = userAgent();
  // iPadOS 13+ se presenta como Mac, pero con pantalla táctil
  const esIPadComoMac =
    /Macintosh/.test(ua) && typeof navigator !== 'undefined' && (navigator as any).maxTouchPoints > 1;
  const so: SistemaMovil = /Android/i.test(ua)
    ? 'android'
    : /iPhone|iPad|iPod/i.test(ua) || esIPadComoMac
      ? 'ios'
      : 'otro';
  const esMovil = so !== 'otro' || /Mobi/i.test(ua);

  let nombreNavegadorInterno: string | null = null;
  if (/WhatsApp/i.test(ua)) nombreNavegadorInterno = 'WhatsApp';
  else if (/Instagram/i.test(ua)) nombreNavegadorInterno = 'Instagram';
  else if (/FB_IAB|FBAN|FBAV|FB4A|FBIOS/i.test(ua)) nombreNavegadorInterno = 'Facebook';
  else if (/musical_ly|TikTok|BytedanceWebview/i.test(ua)) nombreNavegadorInterno = 'TikTok';
  else if (/Line\//i.test(ua)) nombreNavegadorInterno = 'Line';
  else if (so === 'android' && /; wv\)/.test(ua)) nombreNavegadorInterno = 'otra app';
  else if (so === 'ios' && !/Safari\//.test(ua) && !estaInstalada()) {
    // En iPhone, las vistas web dentro de otras apps no dicen "Safari/"
    nombreNavegadorInterno = 'otra app';
  }

  const enNavegadorInterno = nombreNavegadorInterno !== null;
  const esSafariIOS =
    so === 'ios' && !enNavegadorInterno && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);

  return { esWeb, so, esMovil, enNavegadorInterno, nombreNavegadorInterno, esSafariIOS };
}

/** true si TamboRuta se abrió desde el ícono instalado (pantalla completa, sin barra del navegador) */
export function estaInstalada(): boolean {
  if (Platform.OS !== 'web') return true; // la app nativa ya está "instalada"
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    if (window.matchMedia?.('(display-mode: fullscreen)').matches) return true;
    if (window.matchMedia?.('(display-mode: minimal-ui)').matches) return true;
    if ((navigator as any).standalone === true) return true; // iPhone
  } catch {}
  return false;
}

/** El aviso de instalación que Chrome guardó (lo captura public/index.html antes de cargar React) */
export function obtenerAvisoInstalacion(): any | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return (window as any).__trInstalarPrompt ?? null;
}

/**
 * Abre el cuadro oficial "Instalar TamboRuta" de Chrome.
 * Devuelve 'aceptada' | 'rechazada' | 'no_disponible'.
 */
export async function lanzarInstalacion(): Promise<'aceptada' | 'rechazada' | 'no_disponible'> {
  const aviso = obtenerAvisoInstalacion();
  if (!aviso || typeof aviso.prompt !== 'function') return 'no_disponible';
  try {
    await aviso.prompt();
    const eleccion = await aviso.userChoice;
    // Chrome solo deja usar cada aviso una vez
    (window as any).__trInstalarPrompt = null;
    if (eleccion?.outcome === 'accepted') {
      try {
        localStorage.setItem('tr_app_instalada', '1');
      } catch {}
      return 'aceptada';
    }
    return 'rechazada';
  } catch {
    return 'no_disponible';
  }
}

/**
 * Enlace "intent" de Android: desde el navegador interno de WhatsApp/Facebook
 * abre la misma página directamente en Chrome (donde sí se puede instalar).
 */
export function urlAbrirEnChrome(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const { host, pathname, search } = window.location;
    return `intent://${host}${pathname}${search}#Intent;scheme=https;package=com.android.chrome;end`;
  } catch {
    return null;
  }
}
