import { Platform } from 'react-native';
import { doc, setDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export type EventoMetrica =
  | 'visita_sesion'
  | 'clic_pedir_moto'
  | 'clic_reservar_tienda'
  | 'clic_login_google';

export type RolMetrica = 'invitado' | 'cliente' | 'chofer' | 'vendedor' | 'admin';

const eventosEnSesion = new Set<string>();

export function getPartesPeru(): { fecha: string; hora: number } {
  const ahora = new Date();
  // Ajustar a hora de Perú (UTC-5) de forma consistente
  const utcMs = ahora.getTime() + ahora.getTimezoneOffset() * 60000;
  const peru = new Date(utcMs - 5 * 3600000);
  const yyyy = peru.getFullYear();
  const mm = String(peru.getMonth() + 1).padStart(2, '0');
  const dd = String(peru.getDate()).padStart(2, '0');
  return {
    fecha: `${yyyy}-${mm}-${dd}`,
    hora: peru.getHours(),
  };
}

export async function registrarMetrica(
  evento: EventoMetrica,
  esInvitado: boolean,
  unaPorSesion = false,
  rol: RolMetrica = esInvitado ? 'invitado' : 'cliente'
) {
  try {
    const { fecha, hora } = getPartesPeru();
    const horaKey = String(hora).padStart(2, '0');
    const claveSesion = `${fecha}_${evento}_${rol}`;

    if (unaPorSesion) {
      if (eventosEnSesion.has(claveSesion)) return;
      if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') {
        if (sessionStorage.getItem(claveSesion)) return;
        sessionStorage.setItem(claveSesion, '1');
      }
      eventosEnSesion.add(claveSesion);
    }

    const campo = `${evento}_${esInvitado ? 'invitado' : 'registrado'}`;
    const payload: Record<string, any> = {
      fecha,
      actualizadoEn: serverTimestamp(),
      [campo]: increment(1),
    };

    // Si es visita de sesión, guardar también desglose real por rol y franja horaria
    if (evento === 'visita_sesion') {
      payload[`roles.${rol}`] = increment(1);
      payload[`horas.${horaKey}`] = increment(1);
    }

    await setDoc(doc(db, 'metricas_diarias', fecha), payload, { merge: true });
  } catch {}
}

/**
 * Disponibilidad del paradero basada SOLO en choferes realmente conectados
 * (con ubicación y membresía vigente). Sin números simulados.
 */
export function obtenerDisponibilidadParadero(choferesRealesActivos = 0): {
  motosVisibles: number;
  estadoTexto: string;
} {
  const motosVisibles = Math.max(0, Math.floor(choferesRealesActivos));

  const estadoTexto =
    motosVisibles > 0
      ? `${motosVisibles} ${motosVisibles === 1 ? 'moto conectada' : 'motos conectadas'} cerca`
      : 'Pide y avisamos a los choferes cercanos';

  return { motosVisibles, estadoTexto };
}