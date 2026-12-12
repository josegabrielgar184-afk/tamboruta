import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

/**
 * 🎁 Sorteo o promo de la semana (Panel Admin → Pueblo).
 * Vive en configuracion/sorteo: lo lee cualquiera (también sin cuenta) y solo lo escribe el
 * Super Admin (firestore.rules ya lo cubre: configuracion = solo Super Admin).
 * 1 sola lectura por apertura de la app, con copia local para verlo sin señal.
 */
export interface SorteoSemana {
  activo: boolean;
  texto: string;
  tiendaUid: string;
  tiendaNombre: string;
  venceEn: number;
  actualizadoPor?: string;
}

const REF = () => doc(db, 'configuracion', 'sorteo');
const CLAVE_LOCAL = 'tr_sorteo_semana';

export function sorteoVigente(s: SorteoSemana | null | undefined, ahora = Date.now()): s is SorteoSemana {
  return Boolean(s && s.activo && s.texto && s.tiendaUid && Number(s.venceEn) > ahora);
}

/** Sorteo vigente (o null). */
export function useSorteoSemana(): SorteoSemana | null {
  const [sorteo, setSorteo] = useState<SorteoSemana | null>(null);
  useEffect(() => {
    let vivo = true;
    AsyncStorage.getItem(CLAVE_LOCAL)
      .then((c) => {
        if (vivo && c) setSorteo((x) => x ?? JSON.parse(c));
      })
      .catch(() => {});
    const unsub = onSnapshot(
      REF(),
      (snap) => {
        if (!vivo) return;
        if (snap.metadata.fromCache && !snap.exists()) return;
        const d = snap.exists() ? (snap.data() as SorteoSemana) : null;
        setSorteo(d);
        if (!snap.metadata.fromCache) {
          if (d) AsyncStorage.setItem(CLAVE_LOCAL, JSON.stringify(d)).catch(() => {});
          else AsyncStorage.removeItem(CLAVE_LOCAL).catch(() => {});
        }
      },
      () => {}
    );
    return () => {
      vivo = false;
      unsub();
    };
  }, []);
  return sorteoVigente(sorteo) ? sorteo : null;
}

export async function guardarSorteo(
  datos: { activo: boolean; texto: string; tiendaUid: string; tiendaNombre: string; dias: number },
  autor: string
): Promise<void> {
  await setDoc(REF(), {
    activo: datos.activo,
    texto: datos.texto.trim().slice(0, 120),
    tiendaUid: datos.tiendaUid,
    tiendaNombre: datos.tiendaNombre.trim().slice(0, 60),
    venceEn: Date.now() + Math.min(31, Math.max(1, datos.dias)) * 24 * 60 * 60 * 1000,
    actualizadoPor: autor,
  });
}
