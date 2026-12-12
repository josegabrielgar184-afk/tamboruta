/**
 * Escudo Anti-Estafas de TamboRuta: verificación, bloqueos, límite de pedidos
 * pendientes y filtro de contactos externos en los chats.
 */

/** Máximo de reservas de Tienda (o pedidos de moto) esperando respuesta a la vez. */
export const LIMITE_PENDIENTES = 2;

/** Una cuenta está verificada solo si el Admin la aprobó (estadoVerificacion = 'verificado'). */
export function esCuentaVerificada(perfil?: { estadoVerificacion?: string | null } | null): boolean {
  return perfil?.estadoVerificacion === 'verificado';
}

/**
 * Qué revisó el equipo en persona al verificar (lo pone el Admin al dar el sello).
 * Ej: { dni: true, local: true } para tiendas · { dni: true, placa: true } para choferes.
 */
export interface DetalleVerificacion {
  dni?: boolean;
  local?: boolean;
  placa?: boolean;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];

/** "DNI y local revisados · dic 2026" (vacío si no hay detalle guardado). */
export function textoDetalleVerificacion(perfil?: {
  verificacionDetalle?: DetalleVerificacion | null;
  verificadoEn?: number | null;
} | null): string {
  const d = perfil?.verificacionDetalle || {};
  const partes: string[] = [];
  if (d.dni) partes.push('DNI');
  if (d.local) partes.push('local');
  if (d.placa) partes.push('placa');
  let texto = '';
  if (partes.length === 1) texto = `${partes[0]} revisado`;
  else if (partes.length > 1)
    texto = `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]} revisados`;
  texto = texto.charAt(0).toUpperCase() + texto.slice(1);
  const en = perfil?.verificadoEn;
  if (typeof en === 'number' && en > 0) {
    const f = new Date(en);
    texto += `${texto ? ' · ' : 'Verificado en '}${MESES[f.getMonth()]} ${f.getFullYear()}`;
  }
  return texto;
}

/** Las 4 reglas de oro contra estafas (tarjeta "🛡️ Cómo no caer en estafas"). */
export const REGLAS_ANTIESTAFA: { emoji: string; titulo: string; detalle: string }[] = [
  {
    emoji: '🙅',
    titulo: 'No adelantes dinero',
    detalle: 'Paga al recibir. Nadie de confianza te pide un adelanto por Yape para "separar" algo.',
  },
  {
    emoji: '📲',
    titulo: 'Revisa el Yape en TU app',
    detalle: 'Una captura de pantalla se puede falsificar. Si vendes, confirma que el dinero llegó a tu Yape.',
  },
  {
    emoji: '🛡️',
    titulo: 'Busca el sello verde',
    detalle: 'El equipo de TamboRuta visitó esa tienda o revisó ese chofer en persona. 👤 Vecino = sin verificar.',
  },
  {
    emoji: '🚩',
    titulo: 'Desconfía de lo regalado',
    detalle: 'Precios muy bajos, apuro ("solo hoy") o "encontré tu mascota, yapéame el envío" son estafas típicas.',
  },
];

/** true si el Admin suspendió o bloqueó la cuenta y la sanción sigue vigente. */
export function estaBloqueado(perfil?: { bloqueadoHasta?: unknown } | null): boolean {
  const hasta = perfil?.bloqueadoHasta;
  return typeof hasta === 'number' && hasta > Date.now();
}

/** Texto corto del tiempo de sanción: "hasta el 17/12, 3:40 p. m." o "de forma indefinida". */
export function textoBloqueo(perfil?: { bloqueadoHasta?: unknown } | null): string {
  const hasta = perfil?.bloqueadoHasta;
  if (typeof hasta !== 'number') return '';
  // Más de 5 años = bloqueo permanente
  if (hasta - Date.now() > 5 * 365 * 24 * 60 * 60 * 1000) return 'de forma indefinida';
  try {
    return `hasta el ${new Date(hasta).toLocaleString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      hour: 'numeric',
      minute: '2-digit',
    })}`;
  } catch {
    return 'por unos días';
  }
}

/** Valor para bloquear "para siempre" (el Admin puede quitarlo cuando quiera). */
export const BLOQUEO_PERMANENTE_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/**
 * Filtro anti-estafa de los chats de Tienda: bloquea enlaces, apps de mensajería y
 * números de celular para que nadie lleve la venta (o el pago) fuera de TamboRuta.
 */
export function revisarMensajeChat(texto: string): { valido: boolean; razon: string } {
  const t = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

  const enlace =
    /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|pe|io|me|ly|link|xyz|site|shop|app)\b|wa\.me|bit\.ly|t\.me|tinyurl)/;
  if (enlace.test(t)) {
    return {
      valido: false,
      razon: 'Por tu seguridad no se permiten enlaces. Nunca pagues desde un enlace que te envíen.',
    };
  }

  const soloDigitos = t.replace(/[\s.\-()]/g, '');
  if (/(?:\+?51)?9\d{8}/.test(soloDigitos)) {
    return {
      valido: false,
      razon: 'Por tu seguridad no se comparten celulares. Coordina y confirma todo aquí en TamboRuta.',
    };
  }

  if (/\b(whatsapp|wasap|wsp|telegram)\b/.test(t)) {
    return {
      valido: false,
      razon: 'Mantén la conversación en TamboRuta: así queda registro si algo sale mal.',
    };
  }

  return { valido: true, razon: '' };
}
