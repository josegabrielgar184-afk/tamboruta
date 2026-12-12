import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  doc,
  FieldPath,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { getPartesPeru } from '@/lib/metricas';
import { esDispositivoStaff, fechaPeruHaceDias, idDispositivo } from '@/lib/visitas';

/**
 * 👥 Audiencia real, cuidando el plan gratuito Spark:
 *
 *  presencia/{uid}            { tipo:'cuenta', nombre, rol, ultimaActividad, semanas.{sAAAA_WW}.{seg,ses,dias} }
 *  presencia/inv_{dispositivo} { tipo:'invitado', ultimaActividad }
 *     → "🟢 Conectados ahora" y ranking semanal. Máximo 1 escritura cada 3 minutos con la app
 *       abierta, más 1 al ocultarla (duración de la sesión). El staff no se cuenta.
 *
 *  metricas_diarias/{fecha}.sesiones.{n,seg}   → duración promedio de sesión
 *  metricas_diarias/{fecha}.secciones.{x}      → qué buscan (1 vez por celular, por día y por sección)
 *  visitas_diarias/{fecha}/dispositivos/{id}.nuevo → nuevos vs. recurrentes (lib/visitas.ts)
 */

export type SeccionApp = 'mototaxis' | 'tienda' | 'aldia' | 'encuesta';

export const SECCIONES_APP: { id: SeccionApp; etiqueta: string }[] = [
  { id: 'mototaxis', etiqueta: '🛵 Abrieron "Pedir mototaxi"' },
  { id: 'tienda', etiqueta: '🛒 Entraron a Tienda' },
  { id: 'aldia', etiqueta: '🔥 Entraron a Al Día' },
  { id: 'encuesta', etiqueta: '📊 Votaron la encuesta' },
];

const LATIDO_MS = 3 * 60 * 1000;
const SESION_MIN_MS = 8 * 1000;
const SESION_MAX_MS = 3 * 60 * 60 * 1000;
const CLAVE_ULT_LATIDO = 'tr_presencia_ultimo';
const CLAVE_DIA_PRESENCIA = 'tr_presencia_dia';

/** Semana ISO en hora de Perú: "s2026_50" */
export function semanaActual(fecha = getPartesPeru().fecha): string {
  const [a, m, d] = fecha.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, d));
  const diaSemana = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - diaSemana);
  const inicioAnio = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const semana = Math.ceil(((t.getTime() - inicioAnio.getTime()) / 86400000 + 1) / 7);
  return `s${t.getUTCFullYear()}_${String(semana).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Registro desde la app (no traba nada si falla)
// ---------------------------------------------------------------------------
const estado = {
  iniciado: false,
  uid: null as string | null,
  nombre: '',
  rol: '',
  staff: false,
  visibleDesde: null as number | null,
  ultimoLatido: 0,
};

async function leerNumero(clave: string): Promise<number> {
  try {
    return Number((await AsyncStorage.getItem(clave)) || 0) || 0;
  } catch {
    return 0;
  }
}

async function noContar(): Promise<boolean> {
  return estado.staff || (await esDispositivoStaff());
}

async function latido(forzar = false): Promise<void> {
  try {
    if (await noContar()) return;
    const ahora = Date.now();
    if (!estado.ultimoLatido) estado.ultimoLatido = await leerNumero(CLAVE_ULT_LATIDO);
    if (!forzar && ahora - estado.ultimoLatido < LATIDO_MS) return;
    estado.ultimoLatido = ahora;
    AsyncStorage.setItem(CLAVE_ULT_LATIDO, String(ahora)).catch(() => {});
    if (estado.uid) {
      await setDoc(
        doc(db, 'presencia', estado.uid),
        {
          tipo: 'cuenta',
          nombre: estado.nombre.slice(0, 60),
          rol: estado.rol.slice(0, 20),
          ultimaActividad: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const id = await idDispositivo();
      await setDoc(doc(db, 'presencia', `inv_${id}`), { tipo: 'invitado', ultimaActividad: serverTimestamp() });
    }
  } catch {
    // Las métricas nunca deben trabar la app
  }
}

async function registrarSesion(duracionMs: number): Promise<void> {
  try {
    if (duracionMs < SESION_MIN_MS) return;
    if (await noContar()) return;
    const seg = Math.round(Math.min(duracionMs, SESION_MAX_MS) / 1000);
    const { fecha } = getPartesPeru();
    // Con la caché persistente de Firestore, si el celular cierra la app antes de enviar,
    // la escritura sale la próxima vez que se abra.
    setDoc(
      doc(db, 'metricas_diarias', fecha),
      { fecha, sesiones: { n: increment(1), seg: increment(seg) } },
      { merge: true }
    ).catch(() => {});

    if (estado.uid) {
      const sem = semanaActual(fecha);
      let primerDiaHoy = false;
      try {
        const clave = `${CLAVE_DIA_PRESENCIA}_${estado.uid}`;
        if ((await AsyncStorage.getItem(clave)) !== fecha) {
          primerDiaHoy = true;
          await AsyncStorage.setItem(clave, fecha);
        }
      } catch {}
      estado.ultimoLatido = Date.now();
      AsyncStorage.setItem(CLAVE_ULT_LATIDO, String(estado.ultimoLatido)).catch(() => {});
      setDoc(
        doc(db, 'presencia', estado.uid),
        {
          tipo: 'cuenta',
          nombre: estado.nombre.slice(0, 60),
          rol: estado.rol.slice(0, 20),
          ultimaActividad: serverTimestamp(),
          semanas: {
            [sem]: {
              seg: increment(seg),
              ses: increment(1),
              ...(primerDiaHoy ? { dias: increment(1) } : {}),
            },
          },
        },
        { merge: true }
      ).catch(() => {});
    }
  } catch {}
}

function alMostrar() {
  if (estado.visibleDesde === null) estado.visibleDesde = Date.now();
  latido(false);
}

function alOcultar() {
  if (estado.visibleDesde === null) return;
  const dur = Date.now() - estado.visibleDesde;
  estado.visibleDesde = null;
  registrarSesion(dur);
}

function engancharEventos() {
  if (estado.iniciado) return;
  estado.iniciado = true;
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') alMostrar();
      else alOcultar();
    });
    window.addEventListener('pagehide', alOcultar);
    if (document.visibilityState === 'visible') alMostrar();
  } else {
    AppState.addEventListener('change', (s) => (s === 'active' ? alMostrar() : alOcultar()));
    if (AppState.currentState === 'active') alMostrar();
  }
  // Con la app abierta: latido como máximo cada 3 minutos (se revisa cada minuto)
  setInterval(() => {
    if (estado.visibleDesde !== null) latido(false);
  }, 60 * 1000);
}

/** Llamar desde app/_layout.tsx cuando ya se sabe quién es el usuario (o que es invitado). */
export function configurarAudiencia(usuario: { uid?: string; nombre?: string; rol?: string } | null, esStaff: boolean) {
  const uidNuevo = usuario?.uid || null;
  const cambio = uidNuevo !== estado.uid;
  estado.uid = uidNuevo;
  estado.nombre = String(usuario?.nombre || 'Vecino');
  estado.rol = String(usuario?.rol || 'cliente');
  estado.staff = esStaff;
  engancharEventos();
  // Al iniciar sesión, aparecer de inmediato en "Conectados ahora"
  if (cambio && uidNuevo && estado.visibleDesde !== null) latido(true);
}

/** Qué buscan: 1 vez por celular, por día y por sección. */
export async function marcarSeccion(seccion: SeccionApp): Promise<void> {
  const { fecha } = getPartesPeru();
  const clave = `tr_seccion_${fecha}_${seccion}`;
  try {
    if (await esDispositivoStaff()) return;
    if ((await AsyncStorage.getItem(clave)) === '1') return;
    await AsyncStorage.setItem(clave, '1');
    await setDoc(doc(db, 'metricas_diarias', fecha), { fecha, secciones: { [seccion]: increment(1) } }, { merge: true });
  } catch {}
}

// ---------------------------------------------------------------------------
// Lecturas del Panel Admin (las reglas solo dejan leer al staff)
// ---------------------------------------------------------------------------
export interface Conectado {
  id: string;
  nombre: string;
  rol: string;
  haceMin: number;
}

/** 🟢 Activos en los últimos 10 minutos (1 lectura por persona conectada, mínimo 1). */
export async function leerConectados(): Promise<{ cuentas: Conectado[]; invitados: number }> {
  const desde = Timestamp.fromMillis(Date.now() - 10 * 60 * 1000);
  const snap = await getDocs(
    query(collection(db, 'presencia'), where('ultimaActividad', '>=', desde), orderBy('ultimaActividad', 'desc'), limit(80))
  );
  const cuentas: Conectado[] = [];
  let invitados = 0;
  snap.docs.forEach((d) => {
    const x = d.data() as any;
    if (x.tipo === 'invitado') {
      invitados++;
      return;
    }
    const ms = x.ultimaActividad?.toMillis?.() ?? Date.now();
    cuentas.push({
      id: d.id,
      nombre: x.nombre || 'Vecino',
      rol: x.rol || 'cliente',
      haceMin: Math.max(0, Math.round((Date.now() - ms) / 60000)),
    });
  });
  return { cuentas, invitados };
}

export interface ActivoSemana {
  id: string;
  nombre: string;
  rol: string;
  minutos: number;
  sesiones: number;
  dias: number;
}

/** 🏆 Los 10 más activos de la semana (10 lecturas). */
export async function leerRankingSemana(): Promise<ActivoSemana[]> {
  const sem = semanaActual();
  const snap = await getDocs(
    query(collection(db, 'presencia'), orderBy(new FieldPath('semanas', sem, 'seg'), 'desc'), limit(10))
  );
  return snap.docs.map((d) => {
    const x = d.data() as any;
    const s = x.semanas?.[sem] || {};
    return {
      id: d.id,
      nombre: x.nombre || 'Vecino',
      rol: x.rol || 'cliente',
      minutos: Math.round(Number(s.seg || 0) / 60),
      sesiones: Number(s.ses || 0),
      dias: Number(s.dias || 0),
    };
  });
}

async function contarSeguro(q: ReturnType<typeof query>): Promise<number | null> {
  try {
    return (await getCountFromServer(q)).data().count;
  } catch {
    return null;
  }
}

function sumar(v: (number | null)[]): number | null {
  return v.every((x) => x === null) ? null : v.reduce<number>((t, x) => t + (x ?? 0), 0);
}

/** 00:00 de Perú (UTC-5) de una fecha AAAA-MM-DD */
function inicioDiaPeru(fecha: string): Timestamp {
  const [a, m, d] = fecha.split('-').map(Number);
  return Timestamp.fromMillis(Date.UTC(a, m - 1, d, 5, 0, 0));
}

export interface NuevosRecurrentes {
  hoyNuevos: number | null;
  hoyRecurrentes: number | null;
  semanaNuevos: number | null;
  semanaRecurrentes: number | null;
  cuentasHoy: number | null;
  cuentasSemana: number | null;
}

/** 🆕 vs 🔄 — conteos en el servidor sin descargar documentos (16 lecturas). */
export async function leerNuevosRecurrentes(): Promise<NuevosRecurrentes> {
  const fechas = Array.from({ length: 7 }, (_, i) => fechaPeruHaceDias(i));
  const [nuevos, recurrentes, cuentasHoy, cuentasSemana] = await Promise.all([
    Promise.all(
      fechas.map((f) => contarSeguro(query(collection(db, 'visitas_diarias', f, 'dispositivos'), where('nuevo', '==', true))))
    ),
    Promise.all(
      fechas.map((f) => contarSeguro(query(collection(db, 'visitas_diarias', f, 'dispositivos'), where('nuevo', '==', false))))
    ),
    contarSeguro(query(collection(db, 'usuarios'), where('createdAt', '>=', inicioDiaPeru(fechas[0])))),
    contarSeguro(query(collection(db, 'usuarios'), where('createdAt', '>=', inicioDiaPeru(fechas[6])))),
  ]);
  return {
    hoyNuevos: nuevos[0],
    hoyRecurrentes: recurrentes[0],
    semanaNuevos: sumar(nuevos),
    semanaRecurrentes: sumar(recurrentes),
    cuentasHoy,
    cuentasSemana,
  };
}

export interface ResumenUso {
  hoy: { sesiones: number; segundos: number; secciones: Partial<Record<SeccionApp, number>> };
  semana: { sesiones: number; segundos: number; secciones: Partial<Record<SeccionApp, number>> };
}

/** ⏱️ y 📊 desde metricas_diarias de los últimos 7 días (7 lecturas). */
export async function leerResumenUso(): Promise<ResumenUso> {
  const fechas = Array.from({ length: 7 }, (_, i) => fechaPeruHaceDias(i));
  const docs = await Promise.all(
    fechas.map((f) =>
      getDoc(doc(db, 'metricas_diarias', f))
        .then((s) => (s.exists() ? (s.data() as any) : {}))
        .catch(() => ({}))
    )
  );
  const vacio = () => ({ sesiones: 0, segundos: 0, secciones: {} as Partial<Record<SeccionApp, number>> });
  const hoy = vacio();
  const semana = vacio();
  docs.forEach((d, i) => {
    const n = Number(d?.sesiones?.n || 0);
    const seg = Number(d?.sesiones?.seg || 0);
    semana.sesiones += n;
    semana.segundos += seg;
    if (i === 0) {
      hoy.sesiones = n;
      hoy.segundos = seg;
    }
    SECCIONES_APP.forEach(({ id }) => {
      const v = Number(d?.secciones?.[id] || 0);
      semana.secciones[id] = (semana.secciones[id] || 0) + v;
      if (i === 0) hoy.secciones[id] = v;
    });
  });
  return { hoy, semana };
}

/** "3 min 20 s" */
export function textoDuracion(segundos: number): string {
  if (!segundos || segundos < 1) return '–';
  const m = Math.floor(segundos / 60);
  const s = Math.round(segundos % 60);
  return m > 0 ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}
