import { Platform, Share } from 'react-native';
import { URL_WEB_PUBLICA } from '@/lib/productos';
import { CATEGORIA_AL_DIA, infoTema } from '@/lib/aldia';

/**
 * 💬 Compartir avisos del Mural y temas de Al Día por WhatsApp (o donde el vecino quiera).
 *
 * El enlace es corto y abre una pantalla propia: /t/<id>?ref=wa
 * El "?ref=" permite contar en el Pulso cuántos llegan desde WhatsApp, Facebook o TikTok.
 * Solo se comparten avisos PUBLICADOS (estado 'abierta'): nunca los que están en revisión.
 */

export type RefCompartir = 'wa' | 'fb' | 'tt';

function baseWeb(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    // En desarrollo (localhost) igual compartimos el dominio público
    const origen = window.location.origin;
    if (/localhost|127\.0\.0\.1/.test(origen)) return URL_WEB_PUBLICA;
    return origen;
  }
  return URL_WEB_PUBLICA;
}

export function urlPublicacion(pubId: string, ref: RefCompartir = 'wa'): string {
  return `${baseWeb()}/t/${encodeURIComponent(pubId)}?ref=${ref}`;
}

export function etiquetaPublicacion(pub: { categoria?: string; tema?: string }): string {
  if (pub.categoria === CATEGORIA_AL_DIA) return infoTema(pub.tema).corto;
  if (pub.categoria === 'chambas') return '💼 CHAMBA';
  if (pub.categoria === 'perdidos') return '🔍 PERDIDO';
  return '📢 AVISO';
}

function recortar(texto: string, max: number): string {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1).trimEnd()}…` : limpio;
}

export function textoParaCompartir(pub: {
  id: string;
  categoria?: string;
  tema?: string;
  descripcion?: string;
  encuesta?: { pregunta?: string; opciones?: string[] } | null;
}): string {
  if (pub.encuesta?.pregunta && Array.isArray(pub.encuesta.opciones)) {
    const ops = pub.encuesta.opciones.map((o) => `▫️ ${o}`).join('\n');
    return (
      `📊 LA PREGUNTA DE HOY en CP3 y Tambo\n\n${recortar(pub.encuesta.pregunta, 140)}\n${ops}\n\n` +
      `🗳️ Vota en 1 toque y mira los resultados: ${urlPublicacion(pub.id, 'wa')}`
    );
  }
  const titular = `${etiquetaPublicacion(pub)}: ${recortar(pub.descripcion || '', 140)}`;
  const cabecera =
    pub.categoria === CATEGORIA_AL_DIA ? '🔥 Lo que pasa hoy en CP3 y Tambo\n\n' : '';
  return `${cabecera}${titular}\n\n👉 Míralo en TamboRuta: ${urlPublicacion(pub.id, 'wa')}`;
}

export type ResultadoCompartir = 'compartido' | 'whatsapp' | 'cancelado' | 'no_publicado' | 'error';

function abrirWhatsApp(mensaje: string): ResultadoCompartir {
  if (typeof window === 'undefined') return 'error';
  const url = `https://wa.me/?text=${encodeURIComponent(mensaje)}`;
  const ventana = window.open(url, '_blank');
  // Dentro de navegadores internos window.open puede estar bloqueado
  if (!ventana) window.location.href = url;
  return 'whatsapp';
}

/**
 * - App nativa: menú de compartir del celular.
 * - Chrome / Safari: menú de compartir del sistema (incluye WhatsApp, Facebook, TikTok…).
 * - Dentro de WhatsApp/Facebook o navegadores sin menú: abre WhatsApp con el texto listo.
 */
export async function compartirPublicacion(pub: {
  id: string;
  estado?: string;
  categoria?: string;
  tema?: string;
  descripcion?: string;
  encuesta?: { pregunta?: string; opciones?: string[] } | null;
}): Promise<ResultadoCompartir> {
  if (pub.estado !== 'abierta') return 'no_publicado';
  const mensaje = textoParaCompartir(pub);

  if (Platform.OS !== 'web') {
    try {
      const r = await Share.share({ message: mensaje });
      return r.action === Share.dismissedAction ? 'cancelado' : 'compartido';
    } catch {
      return 'error';
    }
  }

  const nav: any = typeof navigator !== 'undefined' ? navigator : null;
  if (nav?.share) {
    try {
      // Solo "text" (con el enlace adentro): algunas apps ignoran el texto si se manda "url" aparte
      await nav.share({ text: mensaje });
      return 'compartido';
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'cancelado';
      // Otro error (permiso, navegador interno): seguimos con WhatsApp directo
    }
  }
  return abrirWhatsApp(mensaje);
}
