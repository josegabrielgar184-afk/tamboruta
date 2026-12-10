import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { VerificacionPrivada } from '@/lib/verificaciones';

/**
 * Solo para el Panel Admin: escucha verificaciones/{uid} pendientes y las devuelve por uid.
 */
export function useVerificacionesPendientes(activo: boolean): Record<string, VerificacionPrivada> {
  const [porUid, setPorUid] = useState<Record<string, VerificacionPrivada>>({});

  useEffect(() => {
    if (!activo) {
      setPorUid({});
      return;
    }
    const q = query(collection(db, 'verificaciones'), where('estado', '==', 'pendiente'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const mapa: Record<string, VerificacionPrivada> = {};
        snap.forEach((d) => {
          mapa[d.id] = { uid: d.id, ...(d.data() as Omit<VerificacionPrivada, 'uid'>) };
        });
        setPorUid(mapa);
      },
      () => setPorUid({})
    );
    return () => unsub();
  }, [activo]);

  return porUid;
}
