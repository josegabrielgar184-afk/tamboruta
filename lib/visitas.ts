import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  doc,
  getCountFromServer,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { getPartesPeru } from '@/lib/metricas';
import { estaInstalada } from '@/lib/pwa';

/**
 * Visitas ÚNICAS reales por día.
 *
 * Cada celular recibe un identificador aleatorio guardado en el propio equipo
 * (no es un dato personal: no lleva nombre, número ni ubicación).
 * Una vez al día crea UN solo documento:
 *
 *   visitas_diarias/{AAAA-MM-DD}/dispositivos/{idDispositivo}
 *
 * Así 1 vecino = 1 visita al día, aunque abra 10 pestañas o inicie sesión después.
 * El equipo (staff) no se cuenta, y su celular queda marcado para no contarse
 * aunque entre después sin sesión.
 */

export type OrigenVisita = 'wa' | 'fb' | 'tt' | 'app' | 'directo';

const CLAVE_ID = 'tr_dispositivo_id';
const CLAVE_STAFF = 'tr_dispositivo_staff';
const CLAVE_ULTIMO_DIA = 'tr_visita_ultimo_dia';

/** Lee el origen de la URL apenas carga la app (antes de que el router la cambie) */
function leerOrigenInicial(): OrigenVisita {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'app';
  try {
    const params = new URLSearchParams(window.location.search || '');
    const ref = (params.get('ref') || '').toLowerCase();
    if (ref === 'wa' || ref === 'whatsapp') return 'wa';
    if (ref === 'fb' || ref === 'facebook') return 'fb';
    if (ref === 'tt' || ref === 'tiktok') return 'tt';
    if (params.get('origen') === 'app' || estaInstalada()) return 'app';

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    if (/WhatsApp/i.test(ua)) return 'wa';
    if (/FB_IAB|FBAN|FBAV|FB4A|FBIOS|Instagram/i.test(ua)) return 'fb';
    if (/musical_ly|TikTok|BytedanceWebview|trill_/i.test(ua)) return 'tt';

    const referente = typeof document !== 'undefined' ? document.referrer || '' : '';
    if (/whatsapp/i.test(referente)) return 'wa';
    if (/facebook|fb\.com|instagram/i.test(referente)) return 'fb';
    if (/tiktok/i.test(referente)) return 'tt';
  } catch {}
  return 'directo';
}

const ORIGEN_INICIAL: OrigenVisita = leerOrigenInicial();

function plataformaActual(): 'web' | 'android' | 'ios' {
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'ios') return 'ios';
  return 'web';
}

async function leer(clave: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(clave);
  } catch {
    return null;
  }
}

async function guardar(clave: string, valor: string): Promise<void> {
  try {
    await AsyncStorage.setItem(clave, valor);
  } catch {}
}

async function borrar(clave: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(clave);
  } catch {}
}

function generarId(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(22);
  try {
    (globalThis as any).crypto?.getRandomValues?.(bytes);
  } catch {}
  if (bytes.every((b) => b === 0)) {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let id = '';
  bytes.forEach((b) => {
    id += abc[b % abc.length];
  });
  return id;
}

const CLAVE_PRIMER_DIA = 'tr_primer_dia';

/**
 * Día de la primera visita de este celular. Si ya tenía identificador (venía de antes de
 * medir esto), cuenta como recurrente ("antes"). Llamar ANTES de crear el identificador.
 */
async function diaPrimeraVisita(fecha: string): Promise<string> {
  const guardado = await leer(CLAVE_PRIMER_DIA);
  if (guardado) return guardado;
  const yaVenia = Boolean((await leer(CLAVE_ID)) || (await leer(CLAVE_ULTIMO_DIA)));
  const dia = yaVenia ? 'antes' : fecha;
  await guardar(CLAVE_PRIMER_DIA, dia);
  return dia;
}

/** Identificador anónimo de este celular (lo usa "Conectados ahora" para los invitados). */
export async function idDispositivo(): Promise<string> {
  return obtenerIdDispositivo();
}

async function obtenerIdDispositivo(): Promise<string> {
  const guardado = await leer(CLAVE_ID);
  if (guardado && /^[a-z0-9]{16,40}$/.test(guardado)) return guardado;
  const nuevo = generarId();
  await guardar(CLAVE_ID, nuevo);
  return nuevo;
}

/** ¿Este celular está marcado como del equipo (staff)? No se cuenta en métricas. */
export async function esDispositivoStaff(): Promise<boolean> {
  return (await leer(CLAVE_STAFF)) === '1';
}

const CLAVE_ORIGEN_DIA = 'tr_origen_del_dia';

/**
 * Origen con el que este celular llegó HOY (wa, fb, tt, app o directo).
 * Se fija con la primera apertura del día, para que el embudo no cambie de origen
 * si después recarga la página o vuelve a entrar sin el ?ref=.
 */
export async function origenDelDia(): Promise<OrigenVisita> {
  const { fecha } = getPartesPeru();
  try {
    const crudo = await leer(CLAVE_ORIGEN_DIA);
    const guardado = crudo ? JSON.parse(crudo) : null;
    if (guardado?.fecha === fecha && typeof guardado.origen === 'string') {
      // Un enlace con ?ref= de otra red manda sobre "directo"
      if (guardado.origen === 'directo' && ORIGEN_INICIAL !== 'directo') {
        await guardar(CLAVE_ORIGEN_DIA, JSON.stringify({ fecha, origen: ORIGEN_INICIAL }));
        return ORIGEN_INICIAL;
      }
      return guardado.origen as OrigenVisita;
    }
  } catch {}
  await guardar(CLAVE_ORIGEN_DIA, JSON.stringify({ fecha, origen: ORIGEN_INICIAL }));
  return ORIGEN_INICIAL;
}

let registrando = false;

/**
 * Registra la visita única de hoy. Llamar cuando ya se sabe si hay sesión.
 * - Staff: marca este celular como del equipo y no cuenta nada.
 * - Usuario normal con sesión: quita la marca (el celular cambió de dueño o el ayudante fue dado de baja).
 * - Invitado: respeta la marca de staff.
 */
export async function registrarVisitaUnica(opciones: {
  esStaff: boolean;
  conSesion: boolean;
}): Promise<void> {
  if (registrando) return;
  registrando = true;
  const { fecha } = getPartesPeru();
  try {
    if (opciones.esStaff) {
      await guardar(CLAVE_STAFF, '1');
      return;
    }
    if (opciones.conSesion) {
      await borrar(CLAVE_STAFF);
    } else if ((await leer(CLAVE_STAFF)) === '1') {
      return;
    }

    if ((await leer(CLAVE_ULTIMO_DIA)) === fecha) return;

    // 🆕 vs 🔄: ¿es el primer día de este celular en TamboRuta?
    const primerDia = await diaPrimeraVisita(fecha);
    const id = await obtenerIdDispositivo();
    await setDoc(doc(db, 'visitas_diarias', fecha, 'dispositivos', id), {
      fecha,
      nuevo: primerDia === fecha,
      origen: ORIGEN_INICIAL,
      registrado: opciones.conSesion,
      plataforma: plataformaActual(),
      instalada: estaInstalada(),
      creadoEn: serverTimestamp(),
    });
    await guardar(CLAVE_ULTIMO_DIA, fecha);
  } catch (e: any) {
    // Si el documento de hoy ya existía (otra pestaña se adelantó), las reglas
    // rechazan la "edición": la visita ya está contada.
    if (e?.code === 'permission-denied') await guardar(CLAVE_ULTIMO_DIA, fecha);
  } finally {
    registrando = false;
  }
}

/** Fecha de Perú (AAAA-MM-DD) de hace N días */
export function fechaPeruHaceDias(dias: number): string {
  const { fecha } = getPartesPeru();
  const [a, m, d] = fecha.split('-').map(Number);
  const base = new Date(Date.UTC(a, m - 1, d - dias));
  return base.toISOString().slice(0, 10);
}

export interface ResumenVisitas {
  hoyUnicos: number | null;
  hoyWhatsapp: number | null;
  hoyApp: number | null;
  hoyFacebook: number | null;
  hoyTiktok: number | null;
  semanaUnicos: number | null;
  semanaWhatsapp: number | null;
  /** Visitantes únicos por día, del más antiguo (hace 6 días) a hoy */
  porDia: { fecha: string; unicos: number | null }[];
}

async function contar(fecha: string, origen?: OrigenVisita): Promise<number | null> {
  try {
    const ref = collection(db, 'visitas_diarias', fecha, 'dispositivos');
    const q = origen ? query(ref, where('origen', '==', origen)) : query(ref);
    const snap = await getCountFromServer(q);
    return snap.data().count;
  } catch {
    return null;
  }
}

function sumar(valores: (number | null)[]): number | null {
  if (valores.every((v) => v === null)) return null;
  return valores.reduce<number>((t, v) => t + (v ?? 0), 0);
}

/**
 * Solo para el Panel Admin (las reglas solo dejan contar al staff).
 * Cuenta en el servidor sin descargar documentos: ~17 lecturas por actualización.
 */
export async function obtenerResumenVisitas(): Promise<ResumenVisitas> {
  const fechas = Array.from({ length: 7 }, (_, i) => fechaPeruHaceDias(6 - i));
  const hoy = fechas[fechas.length - 1];

  const [unicos, whatsapp, hoyApp, hoyFacebook, hoyTiktok] = await Promise.all([
    Promise.all(fechas.map((f) => contar(f))),
    Promise.all(fechas.map((f) => contar(f, 'wa'))),
    contar(hoy, 'app'),
    contar(hoy, 'fb'),
    contar(hoy, 'tt'),
  ]);

  return {
    hoyUnicos: unicos[unicos.length - 1],
    hoyWhatsapp: whatsapp[whatsapp.length - 1],
    hoyApp,
    hoyFacebook,
    hoyTiktok,
    semanaUnicos: sumar(unicos),
    semanaWhatsapp: sumar(whatsapp),
    porDia: fechas.map((f, i) => ({ fecha: f, unicos: unicos[i] })),
  };
}
