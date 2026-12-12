/**
 * Entrar con CELULAR + CLAVE DE 6 NÚMEROS (sin necesitar correo ni Gmail).
 *
 * Firebase Auth necesita un correo, así que por dentro cada celular usa un correo
 * interno que nadie ve ni recibe: 9XXXXXXXX@cel.tamboruta.app
 * El correo real (opcional) se guarda solo en el perfil, como contacto.
 *
 * Las cuentas antiguas con correo o Google siguen funcionando igual:
 * en "Entrar" se puede escribir el celular O el correo.
 */

const DOMINIO_CELULAR = 'cel.tamboruta.app';

/** Deja el celular peruano en 9 dígitos (acepta espacios, guiones y +51). */
export function normalizarCelularPe(texto: string): string | null {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('51')) d = d.slice(2);
  return /^9\d{8}$/.test(d) ? d : null;
}

export function correoInternoDeCelular(celular9: string): string {
  return `${celular9}@${DOMINIO_CELULAR}`;
}

export function esCorreoInterno(correo?: string | null): boolean {
  return String(correo || '').toLowerCase().endsWith(`@${DOMINIO_CELULAR}`);
}

export function esCorreoValido(texto: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(texto || '').trim());
}

/**
 * Convierte lo que escribió en "Celular o correo" al correo con el que entra a Firebase.
 * Devuelve null si no es ni celular válido ni correo.
 */
export function correoParaEntrar(texto: string): string | null {
  const t = String(texto || '').trim();
  if (t.includes('@')) return esCorreoValido(t) ? t.toLowerCase() : null;
  const cel = normalizarCelularPe(t);
  return cel ? correoInternoDeCelular(cel) : null;
}

const CLAVES_DEBILES = new Set([
  '123456',
  '654321',
  '123123',
  '121212',
  '112233',
  '000000',
  '111111',
  '222222',
  '333333',
  '444444',
  '555555',
  '666666',
  '777777',
  '888888',
  '999999',
]);

/** Clave de exactamente 6 números y no tan obvia. Devuelve el motivo si no sirve. */
export function problemaConClave(clave: string, celular9?: string | null): string | null {
  if (!/^\d{6}$/.test(clave)) return 'La clave debe tener 6 números.';
  if (CLAVES_DEBILES.has(clave)) return 'Esa clave es muy fácil de adivinar. Elige otros 6 números.';
  if (celular9 && celular9.endsWith(clave)) return 'No uses los últimos números de tu celular como clave.';
  return null;
}
