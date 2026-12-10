import { deleteField, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Datos PRIVADOS de verificación (DNI, fotos). Viven en verificaciones/{uid},
 * nunca en usuarios/{uid}, porque usuarios/{uid} lo leen pantallas públicas.
 * Solo el dueño y el Admin deben poder leer esta colección (se aplicará en firestore.rules).
 */
export const CAMPOS_PRIVADOS_VERIFICACION = ['dniNumero', 'fotoDniUrl', 'fotoPlacaUrl'] as const;

export interface VerificacionPrivada {
  uid: string;
  tipo?: 'chofer';
  estado?: 'pendiente' | 'verificado' | 'rechazado';
  dniNumero?: string;
  fotoDniUrl?: string;
  fotoPlacaUrl?: string;
  declaracionAceptada?: boolean;
}

/** Guarda la postulación privada del chofer en verificaciones/{uid}. */
export async function guardarVerificacionChofer(
  uid: string,
  datos: { dniNumero: string; fotoDniUrl: string; fotoPlacaUrl: string; declaracionAceptada: boolean }
): Promise<void> {
  await setDoc(
    doc(db, 'verificaciones', uid),
    {
      uid,
      tipo: 'chofer',
      estado: 'pendiente',
      ...datos,
      enviadoEn: serverTimestamp(),
    },
    { merge: true }
  );
}

/** Marca la verificación como revisada por el Admin. */
export async function marcarVerificacionRevisada(
  uid: string,
  estado: 'verificado' | 'rechazado',
  revisadoPor: string
): Promise<void> {
  await setDoc(
    doc(db, 'verificaciones', uid),
    { uid, estado, revisadoPor, revisadoEn: serverTimestamp() },
    { merge: true }
  );
}

/** true si el documento público todavía guarda datos privados (cuentas antiguas). */
export function tieneDatosPrivadosLegacy(usuario: Record<string, any> | null | undefined): boolean {
  if (!usuario) return false;
  return CAMPOS_PRIVADOS_VERIFICACION.some(
    (campo) => usuario[campo] !== undefined && usuario[campo] !== null && usuario[campo] !== ''
  );
}

/**
 * Migra (en un solo batch) los datos privados que cuentas antiguas aún tienen en usuarios/{uid}
 * hacia verificaciones/{uid} y los borra del documento público.
 */
export async function migrarDatosPrivadosLegacy(
  uid: string,
  usuario: Record<string, any>
): Promise<boolean> {
  if (!tieneDatosPrivadosLegacy(usuario)) return false;

  const privados: Record<string, unknown> = {};
  const borrar: Record<string, unknown> = {};
  for (const campo of CAMPOS_PRIVADOS_VERIFICACION) {
    if (usuario[campo] !== undefined && usuario[campo] !== null && usuario[campo] !== '') {
      privados[campo] = usuario[campo];
    }
    borrar[campo] = deleteField();
  }

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'verificaciones', uid),
    {
      uid,
      tipo: 'chofer',
      estado: usuario.estadoVerificacion === 'verificado' ? 'verificado' : 'pendiente',
      ...privados,
      migradoEn: serverTimestamp(),
    },
    { merge: true }
  );
  batch.update(doc(db, 'usuarios', uid), borrar);
  await batch.commit();
  return true;
}
