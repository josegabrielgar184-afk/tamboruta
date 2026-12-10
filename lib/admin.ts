/**
 * Correos del Super Admin. Solo sirven para MOSTRAR el panel en la interfaz:
 * la app ya no escribe esSuperAdmin ni roles privilegiados desde el cliente.
 * El permiso real debe venir de firestore.rules / custom claims.
 */
export const SUPERADMIN_EMAILS = ['garricraft@gmail.com', 'josegabriel@gmail.com'];

/**
 * true solo si el correo es de Super Admin Y está verificado por Firebase
 * (evita que alguien registre ese correo con contraseña sin verificarlo).
 */
export function esCorreoSuperAdmin(
  email: string | null | undefined,
  emailVerificado: boolean | null | undefined
): boolean {
  const norm = (email || '').trim().toLowerCase();
  return Boolean(norm) && emailVerificado === true && SUPERADMIN_EMAILS.includes(norm);
}
