import { Platform } from 'react-native';
import { doc, setDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export type EventoMetrica =
  | 'visita_sesion'
  | 'clic_pedir_moto'
  | 'clic_reservar_tienda'
  | 'clic_login_google';

const eventosEnSesion = new Set<string>();

function getFechaHoy(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function registrarMetrica(
  evento: EventoMetrica,
  esInvitado: boolean,
  unaPorSesion = false
) {
  try {
    const fecha = getFechaHoy();
    const claveSesion = `${fecha}_${evento}_${esInvitado ? 'inv' : 'reg'}`;

    if (unaPorSesion) {
      if (eventosEnSesion.has(claveSesion)) return;
      if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') {
        if (sessionStorage.getItem(claveSesion)) return;
        sessionStorage.setItem(claveSesion, '1');
      }
      eventosEnSesion.add(claveSesion);
    }

    const campo = `${evento}_${esInvitado ? 'invitado' : 'registrado'}`;
    await setDoc(
      doc(db, 'metricas_diarias', fecha),
      {
        fecha,
        actualizadoEn: serverTimestamp(),
        [campo]: increment(1),
      },
      { merge: true }
    );
  } catch {}
}