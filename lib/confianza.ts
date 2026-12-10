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
