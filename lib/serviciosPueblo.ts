import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

/**
 * 📇 Servicios del Pueblo: teléfonos útiles con 📞 Llamar en 1 toque.
 *
 * - Los nacionales (105, 116, 106) vienen precargados en el código: siempre están, aun sin señal.
 * - Los locales (posta, comisaría, municipalidad, Enosa, EPS Grau, paraderos…) se editan desde
 *   el Panel Admin y se guardan en configuracion/servicios_pueblo (lectura pública).
 * - Copia local en el celular para verlos sin señal (también la lee /offline.html).
 * - Un servicio sin número no se muestra a los vecinos (sí al Admin, para completarlo).
 */

export type CategoriaServicio = 'emergencia' | 'salud' | 'seguridad' | 'servicios' | 'transporte' | 'municipal';

export interface ServicioPueblo {
  id: string;
  nombre: string;
  telefono: string;
  categoria: CategoriaServicio;
  nota?: string;
  /** Los nacionales no se pueden borrar desde el panel */
  fijo?: boolean;
}

export const CATEGORIAS_SERVICIO: { id: CategoriaServicio; etiqueta: string }[] = [
  { id: 'emergencia', etiqueta: '🚨 Emergencias' },
  { id: 'salud', etiqueta: '🏥 Salud' },
  { id: 'seguridad', etiqueta: '👮 Seguridad' },
  { id: 'servicios', etiqueta: '💡 Luz y agua' },
  { id: 'municipal', etiqueta: '🏛️ Municipalidad' },
  { id: 'transporte', etiqueta: '🛵 Paraderos y transporte' },
];

/** Números nacionales del Perú (gratuitos) */
export const SERVICIOS_NACIONALES: ServicioPueblo[] = [
  { id: 'pnp-105', nombre: 'Policía Nacional', telefono: '105', categoria: 'emergencia', nota: 'Emergencias policiales', fijo: true },
  { id: 'bomberos-116', nombre: 'Bomberos', telefono: '116', categoria: 'emergencia', nota: 'Incendios y rescates', fijo: true },
  { id: 'samu-106', nombre: 'SAMU (ambulancia)', telefono: '106', categoria: 'emergencia', nota: 'Urgencias médicas', fijo: true },
];

/** Espacios para completar desde el Panel Admin (sin número no se muestran al público) */
export const SERVICIOS_LOCALES_BASE: ServicioPueblo[] = [
  { id: 'posta', nombre: 'Posta / Centro de salud', telefono: '', categoria: 'salud' },
  { id: 'comisaria', nombre: 'Comisaría de Tambogrande', telefono: '', categoria: 'seguridad' },
  { id: 'serenazgo', nombre: 'Serenazgo', telefono: '', categoria: 'seguridad' },
  { id: 'municipalidad', nombre: 'Municipalidad', telefono: '', categoria: 'municipal' },
  { id: 'defensa-civil', nombre: 'Defensa Civil (municipal)', telefono: '', categoria: 'municipal' },
  { id: 'enosa', nombre: 'Enosa · emergencias de luz', telefono: '', categoria: 'servicios' },
  { id: 'eps-grau', nombre: 'EPS Grau · agua', telefono: '', categoria: 'servicios' },
  { id: 'paradero-cp3', nombre: 'Paradero de mototaxis CP3', telefono: '', categoria: 'transporte' },
];

export const CLAVE_SERVICIOS_LOCAL = 'tr_servicios_pueblo';
const REF_SERVICIOS = () => doc(db, 'configuracion', 'servicios_pueblo');

function soloDigitos(t: string) {
  return String(t || '').replace(/[^\d+]/g, '');
}

/** Lista completa: nacionales + locales (los del Admin reemplazan a los de base por id). */
function combinar(locales: ServicioPueblo[] | null | undefined): ServicioPueblo[] {
  const porId = new Map<string, ServicioPueblo>();
  SERVICIOS_LOCALES_BASE.forEach((s) => porId.set(s.id, s));
  (locales || []).forEach((s) => {
    if (s && s.id && !s.fijo) porId.set(s.id, { ...s, telefono: soloDigitos(s.telefono) });
  });
  return [...SERVICIOS_NACIONALES, ...porId.values()];
}

/**
 * Servicios del pueblo. `incluirVacios` = true en el Panel Admin (para completar números).
 */
export function useServiciosPueblo(incluirVacios = false): ServicioPueblo[] {
  const [locales, setLocales] = useState<ServicioPueblo[] | null>(null);

  useEffect(() => {
    let activo = true;
    AsyncStorage.getItem(CLAVE_SERVICIOS_LOCAL)
      .then((crudo) => {
        if (!activo || !crudo) return;
        const guardado = JSON.parse(crudo);
        if (Array.isArray(guardado?.locales)) setLocales((l) => l ?? guardado.locales);
      })
      .catch(() => {});

    const unsub = onSnapshot(
      REF_SERVICIOS(),
      (snap) => {
        if (!activo) return;
        // Sin señal Firestore puede responder "vacío desde caché": no borrar la copia del celular
        if (snap.metadata.fromCache && !snap.exists()) return;
        const lista = snap.exists() ? ((snap.data() as any).lista as ServicioPueblo[]) || [] : [];
        setLocales(lista);
        if (!snap.metadata.fromCache) {
          // La copia local guarda la lista COMPLETA (la usa también /offline.html)
          const completa = combinar(lista).filter((s) => s.telefono);
          AsyncStorage.setItem(
            CLAVE_SERVICIOS_LOCAL,
            JSON.stringify({ locales: lista, completa, guardadoEn: Date.now() })
          ).catch(() => {});
        }
      },
      () => {}
    );
    return () => {
      activo = false;
      unsub();
    };
  }, []);

  const todos = combinar(locales);
  return incluirVacios ? todos : todos.filter((s) => s.telefono);
}

/** Panel Admin: guarda los servicios locales (los nacionales no se guardan, viven en el código). */
export async function guardarServiciosLocales(lista: ServicioPueblo[], autor: string) {
  const limpia = lista
    .filter((s) => !s.fijo && s.nombre.trim())
    .map((s) => ({
      id: s.id,
      nombre: s.nombre.trim().slice(0, 60),
      telefono: soloDigitos(s.telefono).slice(0, 15),
      categoria: s.categoria,
      ...(s.nota?.trim() ? { nota: s.nota.trim().slice(0, 80) } : {}),
    }));
  await setDoc(REF_SERVICIOS(), { lista: limpia, actualizadoEn: Date.now(), actualizadoPor: autor });
}

/** 📞 Llamar en 1 toque */
export function llamar(telefono: string) {
  const t = soloDigitos(telefono);
  if (!t) return;
  Linking.openURL(`tel:${t}`).catch(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.href = `tel:${t}`;
  });
}
