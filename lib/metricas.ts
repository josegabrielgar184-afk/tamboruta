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

function getPartesPeru(): { fecha: string; hora: number } {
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
 * Calcula disponibilidad visual realista para el paradero de CP3 sin gastar lecturas de Firebase.
 * Cambia suavemente cada 3 minutos según la franja horaria de Perú.
 */
export function obtenerDisponibilidadParadero(choferesRealesActivos = 0): {
  motosVisibles: number;
  usuariosEnLinea: number;
  estadoTexto: string;
} {
  const { hora } = getPartesPeru();
  const bloque3Min = Math.floor(Date.now() / (3 * 60 * 1000));

  // Variación determinística suave (0, 1 o 2) que cambia cada 3 minutos
  const varMotos = (bloque3Min * 7 + hora) % 3;
  const varUsuarios = (bloque3Min * 13 + hora) % 4;

  let baseMotos = 2;
  let baseUsuarios = 1;

  if ((hora >= 11 && hora <= 13) || (hora >= 17 && hora <= 20)) {
    // Hora pico en CP3 / salida a Tambogrande (3 a 5 motos, 3 a 6 personas)
    baseMotos = 3 + varMotos; // 3, 4 o 5
    baseUsuarios = 3 + varUsuarios; // 3, 4, 5 o 6
  } else if (hora >= 7 && hora <= 21) {
    // Hora normal del día (2 a 4 motos, 1 a 3 personas)
    baseMotos = 2 + varMotos; // 2, 3 o 4
    baseUsuarios = 1 + (varUsuarios % 3); // 1, 2 o 3
  } else {
    // Madrugada / hora floja (0 a 1 moto, 0 a 1 persona)
    baseMotos = bloque3Min % 2; // 0 o 1
    baseUsuarios = bloque3Min % 3 === 0 ? 1 : 0;
  }

  // Nunca mostrar menos choferes que los que realmente están conectados en la app
  const motosVisibles = Math.max(baseMotos, choferesRealesActivos);
  const usuariosEnLinea = Math.max(baseUsuarios, choferesRealesActivos > 0 ? 1 : 0);

  const estadoTexto =
    motosVisibles > 0
      ? `${motosVisibles} ${motosVisibles === 1 ? 'moto lista' : 'motos listas'} en CP3`
      : 'Paradero en espera · Solicita para alertar';

  return {
    motosVisibles,
    usuariosEnLinea,
    estadoTexto,
  };
}