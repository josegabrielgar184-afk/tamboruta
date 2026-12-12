import { useEffect, useState } from 'react';
import {
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { whatsappPe } from '@/lib/contacto';

/**
 * 🔒 Celulares PRIVADOS (Bloque 6). El perfil público usuarios/{uid} ya no guarda números.
 *
 *  usuarios/{uid}/privado/contacto  { celular, yape }   → solo el dueño y el staff
 *  usuarios/{uid}/privado/negocio   { whatsapp }        → tiendas: público SOLO si la tienda está
 *                                                         verificada y con plan Plata u Oro vigente
 *                                                         (lo mismo que pide el botón 💬 WhatsApp directo)
 *  chats/{viajeId}/privado/contacto { choferCelular }   → el chofer lo copia al abrir el viaje;
 *                                                         solo lo leen los 2 participantes mientras
 *                                                         el viaje está 'en_curso' (y el staff)
 *
 * firestore.rules verifica que choferCelular sea EXACTAMENTE el celular privado del chofer.
 */

/** Campos que ya NO pueden estar en el perfil público (firestore.rules solo deja borrarlos) */
export const CAMPOS_CONTACTO_PUBLICO_LEGACY = ['celular', 'telefono', 'whatsappTienda', 'yapeTienda'] as const;

export interface ContactoPrivado {
  celular?: string;
  yape?: string;
}

const refContacto = (uid: string) => doc(db, 'usuarios', uid, 'privado', 'contacto');
const refNegocio = (uid: string) => doc(db, 'usuarios', uid, 'privado', 'negocio');
const refContactoViaje = (viajeId: string) => doc(db, 'chats', viajeId, 'privado', 'contacto');

/** "987 654 321" → "51987654321"; si no es celular peruano, solo los dígitos (máx. 15). */
export function normalizarCelular(texto?: string | null): string {
  const t = String(texto || '').trim();
  if (!t) return '';
  return whatsappPe(t) || t.replace(/\D/g, '').slice(0, 15);
}

/** Para mostrar: "51987654321" → "987 654 321" */
export function celularLegible(numero?: string | null): string {
  const d = String(numero || '').replace(/\D/g, '');
  const local = d.length === 11 && d.startsWith('51') ? d.slice(2) : d;
  return local.length === 9 ? `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : local;
}

export async function leerMiContactoPrivado(uid: string): Promise<ContactoPrivado | null> {
  try {
    const s = await getDoc(refContacto(uid));
    return s.exists() ? (s.data() as ContactoPrivado) : null;
  } catch {
    return null;
  }
}

/**
 * Guarda el celular / Yape en privado. Para tiendas además publica el WhatsApp de negocio
 * (que solo se ve con el beneficio activo) y marca `tieneWhatsapp` en el perfil público
 * (sin el número), para que la app sepa si mostrar el botón.
 */
export async function guardarContactoPrivado(
  uid: string,
  datos: ContactoPrivado,
  rol?: string | null
): Promise<void> {
  const cambios: Record<string, unknown> = { actualizadoEn: serverTimestamp() };
  if (datos.celular !== undefined) cambios.celular = normalizarCelular(datos.celular);
  if (datos.yape !== undefined) cambios.yape = String(datos.yape || '').replace(/\D/g, '').slice(0, 15);
  await setDoc(refContacto(uid), cambios, { merge: true });

  if (rol === 'tienda' && datos.celular !== undefined) {
    const wa = whatsappPe(datos.celular);
    if (wa) await setDoc(refNegocio(uid), { whatsapp: wa, actualizadoEn: serverTimestamp() });
    await updateDoc(doc(db, 'usuarios', uid), { tieneWhatsapp: Boolean(wa) }).catch(() => {});
  }
}

function valorLegacy(perfil: Record<string, any>, campo: string): string {
  const v = perfil?.[campo];
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
}

/** true si el perfil público aún tiene algún campo de celular (aunque esté vacío) */
export function tieneContactoPublicoLegacy(perfil: Record<string, any> | null | undefined): boolean {
  if (!perfil) return false;
  return CAMPOS_CONTACTO_PUBLICO_LEGACY.some((c) => perfil[c] !== undefined);
}

/**
 * Cuentas antiguas: mueve celular/teléfono/Yape del perfil público al documento privado y los
 * borra del público (en un solo lote). Se llama solo al iniciar sesión. Nunca pisa un dato
 * privado que ya exista.
 */
export async function migrarContactoPublico(uid: string, perfil: Record<string, any>): Promise<boolean> {
  if (!tieneContactoPublicoLegacy(perfil)) return false;
  const numero =
    valorLegacy(perfil, 'whatsappTienda') || valorLegacy(perfil, 'celular') || valorLegacy(perfil, 'telefono');
  const yape = valorLegacy(perfil, 'yapeTienda');
  const actual = (await leerMiContactoPrivado(uid)) || {};

  const batch = writeBatch(db);
  const privado: Record<string, unknown> = {};
  if (numero && !actual.celular) privado.celular = normalizarCelular(numero);
  if (yape && !actual.yape) privado.yape = yape.replace(/\D/g, '').slice(0, 15);
  if (Object.keys(privado).length) {
    batch.set(refContacto(uid), { ...privado, actualizadoEn: serverTimestamp() }, { merge: true });
  }

  const borrar: Record<string, unknown> = {};
  CAMPOS_CONTACTO_PUBLICO_LEGACY.forEach((c) => {
    if (perfil[c] !== undefined) borrar[c] = deleteField();
  });
  if (perfil.rol === 'tienda') {
    const wa = whatsappPe(String(privado.celular || actual.celular || ''));
    if (wa) batch.set(refNegocio(uid), { whatsapp: wa, actualizadoEn: serverTimestamp() });
    borrar.tieneWhatsapp = Boolean(wa);
  }
  batch.update(doc(db, 'usuarios', uid), borrar);
  await batch.commit();
  return true;
}

// ---------------------------------------------------------------------------
// 💬 WhatsApp de negocio de tiendas (con caché por sesión)
// ---------------------------------------------------------------------------
const cacheNegocio = new Map<string, Promise<string | null>>();

/** Número de WhatsApp de la tienda (51XXXXXXXXX) o null si no tiene el beneficio activo. */
export function whatsappNegocio(tiendaUid: string): Promise<string | null> {
  if (!tiendaUid) return Promise.resolve(null);
  let p = cacheNegocio.get(tiendaUid);
  if (!p) {
    p = getDoc(refNegocio(tiendaUid))
      .then((s) => (s.exists() ? whatsappPe((s.data() as any).whatsapp) : null))
      .catch(() => null);
    cacheNegocio.set(tiendaUid, p);
    // Si falla (sin señal), que se pueda reintentar
    p.then((v) => {
      if (!v) cacheNegocio.delete(tiendaUid);
    });
  }
  return p;
}

/** Precarga (al abrir la tienda o el pedido) para que el toque abra WhatsApp al instante. */
export function useWhatsappNegocio(tiendaUid?: string | null, activo = true): string | null {
  const [numero, setNumero] = useState<string | null>(null);
  useEffect(() => {
    setNumero(null);
    if (!tiendaUid || !activo) return;
    let vivo = true;
    whatsappNegocio(tiendaUid).then((n) => {
      if (vivo) setNumero(n);
    });
    return () => {
      vivo = false;
    };
  }, [tiendaUid, activo]);
  return numero;
}

// ---------------------------------------------------------------------------
// 📞 Celular del chofer durante un viaje activo
// ---------------------------------------------------------------------------
/** El chofer copia SU celular privado al viaje (las reglas validan que sea el suyo). */
export async function publicarCelularEnViaje(viajeId: string, choferUid: string): Promise<void> {
  try {
    const mio = await leerMiContactoPrivado(choferUid);
    const celular = mio?.celular || '';
    if (!celular) return;
    const actual = await getDoc(refContactoViaje(viajeId)).catch(() => null);
    if (actual?.exists() && (actual.data() as any).choferCelular === celular) return;
    await setDoc(refContactoViaje(viajeId), { choferCelular: celular, actualizadoEn: serverTimestamp() });
  } catch {
    // Sin celular o viaje ya cerrado: el pasajero usa el chat
  }
}

/** Pasajero: escucha el celular del chofer SOLO mientras el viaje está en curso. */
export function useCelularChoferEnViaje(viajeId?: string | null, activo = true): string | null {
  const [numero, setNumero] = useState<string | null>(null);
  useEffect(() => {
    setNumero(null);
    if (!viajeId || !activo) return;
    const unsub = onSnapshot(
      refContactoViaje(viajeId),
      (s) => setNumero(s.exists() ? whatsappPe((s.data() as any).choferCelular) : null),
      () => setNumero(null)
    );
    return () => unsub();
  }, [viajeId, activo]);
  return numero;
}
