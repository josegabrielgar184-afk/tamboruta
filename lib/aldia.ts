import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { marcarPasoEmbudo } from '@/lib/embudo';

/**
 * 🔥 Al Día — lo que pasa en CP3 y Tambogrande.
 *
 * Se guarda en la colección "mural" como un aviso de comunidad más
 * (tipo: 'comunidad', categoria: 'aldia'), así reutiliza comentarios, reportes y moderación.
 *
 * Flujo:
 *  1. El vecino lo envía → estado 'en_revision' (solo lo ven él y el staff).
 *  2. El staff lo aprueba → 'abierta' (público) o lo rechaza → 'rechazada' con motivo.
 *  3. Los vecinos reaccionan 🔥 😂 😮 (1 reacción por persona, se puede cambiar o quitar).
 *  4. El admin puede fijar uno como "📌 Tema de la semana" (7 días arriba de todo).
 *
 * Temas, no personas: no se aprueban nombres de vecinos, acusaciones ni chismes.
 */

export const CATEGORIA_AL_DIA = 'aldia';

export type TemaAlDia = 'precios' | 'servicios' | 'ruta' | 'pregunta' | 'novedad';

export const TEMAS_AL_DIA: {
  id: TemaAlDia;
  etiqueta: string;
  corto: string;
  ejemplo: string;
}[] = [
  {
    id: 'precios',
    etiqueta: '💰 Precios',
    corto: '💰 PRECIOS',
    ejemplo: 'Ej: Hoy el kilo de limón está a S/ 4 en el mercado de Tambo.',
  },
  {
    id: 'servicios',
    etiqueta: '💡 Luz / Agua',
    corto: '💡 LUZ / AGUA',
    ejemplo: 'Ej: Sin agua en CP3 desde las 8am, dicen que vuelve en la tarde.',
  },
  {
    id: 'ruta',
    etiqueta: '🚧 Ruta / Tránsito',
    corto: '🚧 RUTA',
    ejemplo: 'Ej: Trocha a Hualtaco con barro por la lluvia, vayan con cuidado.',
  },
  {
    id: 'pregunta',
    etiqueta: '📊 Pregunta / Encuesta',
    corto: '📊 PREGUNTA',
    ejemplo: 'Ej: ¿Dónde venden el mejor ceviche de CP3? Respondan en los comentarios 👇',
  },
  {
    id: 'novedad',
    etiqueta: '📰 Novedad',
    corto: '📰 NOVEDAD',
    ejemplo: 'Ej: Este sábado hay campeonato de vóley en la losa de CP3.',
  },
];

export function infoTema(tema?: string) {
  return TEMAS_AL_DIA.find((t) => t.id === tema) ?? TEMAS_AL_DIA[TEMAS_AL_DIA.length - 1];
}

export const REGLAS_AL_DIA = {
  si: 'Precios, cortes de luz o agua, estado de las rutas, preguntas, eventos y novedades del pueblo.',
  no: 'Nombres o fotos de vecinos, acusaciones, chismes de personas o quejas contra un negocio (para eso usa ⚑ Reportar).',
};

// ---------------------------------------------------------------------------
// Reacciones 🔥 😂 😮
// ---------------------------------------------------------------------------
export type TipoReaccion = 'fuego' | 'risa' | 'asombro';

export const REACCIONES: { id: TipoReaccion; emoji: string }[] = [
  { id: 'fuego', emoji: '🔥' },
  { id: 'risa', emoji: '😂' },
  { id: 'asombro', emoji: '😮' },
];

const CLAVE_MIS_REACCIONES = 'tr_mis_reacciones_aldia';

/** Recuerda en el celular qué reacción puse en cada tema (solo para pintarla). */
export async function leerMisReacciones(): Promise<Record<string, TipoReaccion>> {
  try {
    const crudo = await AsyncStorage.getItem(CLAVE_MIS_REACCIONES);
    return crudo ? JSON.parse(crudo) : {};
  } catch {
    return {};
  }
}

async function guardarMiReaccion(pubId: string, tipo: TipoReaccion | null) {
  try {
    const actuales = await leerMisReacciones();
    if (tipo) actuales[pubId] = tipo;
    else delete actuales[pubId];
    // No dejar crecer la lista sin fin: guarda las 200 más recientes
    const claves = Object.keys(actuales);
    if (claves.length > 200) claves.slice(0, claves.length - 200).forEach((k) => delete actuales[k]);
    await AsyncStorage.setItem(CLAVE_MIS_REACCIONES, JSON.stringify(actuales));
  } catch {}
}

/**
 * Pone, cambia o quita mi reacción en un tema (1 por persona).
 * Escribe en un solo lote: mural/{id}/reacciones/{uid} + contador del tema.
 * Las reglas comprueban que el contador cambie exactamente lo que corresponde.
 * Devuelve la reacción que quedó (null si se quitó).
 */
export async function reaccionarAlDia(
  pubId: string,
  uid: string,
  tipo: TipoReaccion
): Promise<TipoReaccion | null> {
  const refVoto = doc(db, 'mural', pubId, 'reacciones', uid);
  const refTema = doc(db, 'mural', pubId);
  const snap = await getDoc(refVoto);
  const previa = snap.exists() ? ((snap.data() as any).tipo as TipoReaccion) : null;

  const lote = writeBatch(db);
  let quedo: TipoReaccion | null;

  if (previa === tipo) {
    // Tocó la misma: se quita
    lote.delete(refVoto);
    lote.update(refTema, { [`reacciones.${tipo}`]: increment(-1) });
    quedo = null;
  } else {
    lote.set(refVoto, { tipo, creadoEn: serverTimestamp() });
    const cambios: Record<string, any> = { [`reacciones.${tipo}`]: increment(1) };
    if (previa) cambios[`reacciones.${previa}`] = increment(-1);
    lote.update(refTema, cambios);
    quedo = tipo;
  }

  await lote.commit();
  marcarPasoEmbudo('accion');
  await guardarMiReaccion(pubId, quedo);
  return quedo;
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------
/** Temas esperando revisión (solo el staff puede leerlos). */
export function consultaAlDiaPorRevisar() {
  return query(
    collection(db, 'mural'),
    where('tipo', '==', 'comunidad'),
    where('categoria', '==', CATEGORIA_AL_DIA),
    where('estado', '==', 'en_revision')
  );
}

/** Mis temas de Al Día (incluye los que están en revisión o fueron rechazados). */
export function consultaMisTemasAlDia(uid: string) {
  return query(
    collection(db, 'mural'),
    where('creadorUid', '==', uid),
    where('categoria', '==', CATEGORIA_AL_DIA)
  );
}

/** ¿Este tema está fijado como "Tema de la semana" y sigue vigente? */
export function estaFijado(pub: any): boolean {
  return pub?.fijado === true && typeof pub?.fijadoHasta === 'number' && pub.fijadoHasta > Date.now();
}

/** Orden de Al Día: primero el fijado, luego el más reciente. */
export function ordenarAlDia<T extends { createdAt?: any }>(lista: T[]): T[] {
  return [...lista].sort((a: any, b: any) => {
    const fa = estaFijado(a) ? 1 : 0;
    const fb = estaFijado(b) ? 1 : 0;
    if (fa !== fb) return fb - fa;
    return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
  });
}

// ---------------------------------------------------------------------------
// Moderación (staff)
// ---------------------------------------------------------------------------
const HORA_MS = 60 * 60 * 1000;
const DIAS_FIJADO = 7;

/** Aprueba: se publica y su tiempo de vida (24 o 48 h) empieza a contar desde ahora. */
export async function aprobarTemaAlDia(pub: any, revisor: string) {
  const horas = Number(pub?.duracionHoras) > 0 ? Number(pub.duracionHoras) : 24;
  await updateDoc(doc(db, 'mural', pub.id), {
    estado: 'abierta',
    expiraEn: Date.now() + horas * HORA_MS,
    revisadoPor: revisor,
    revisadoEn: serverTimestamp(),
  });
}

export async function rechazarTemaAlDia(pubId: string, revisor: string, motivo: string) {
  await updateDoc(doc(db, 'mural', pubId), {
    estado: 'rechazada',
    motivoRechazo: motivo.trim().slice(0, 200) || 'No cumple las reglas de Al Día.',
    revisadoPor: revisor,
    revisadoEn: serverTimestamp(),
  });
}

/**
 * Fija un tema como "📌 Tema de la semana" por 7 días.
 * Solo puede haber uno: quita el fijado de los demás que se pasen en `fijadosActuales`.
 */
export async function fijarTemaDeLaSemana(pubId: string, fijadosActuales: { id: string }[]) {
  const lote = writeBatch(db);
  const hasta = Date.now() + DIAS_FIJADO * 24 * HORA_MS;
  fijadosActuales
    .filter((p) => p.id !== pubId)
    .forEach((p) => {
      lote.update(doc(db, 'mural', p.id), {
        fijado: false,
        fijadoHasta: null,
        expiraEn: Date.now() + 24 * HORA_MS,
      });
    });
  lote.update(doc(db, 'mural', pubId), { fijado: true, fijadoHasta: hasta, expiraEn: hasta });
  await lote.commit();
}

/** Quita el fijado: el tema sigue visible 24 h más y luego vence normal. */
export async function quitarTemaDeLaSemana(pubId: string) {
  await updateDoc(doc(db, 'mural', pubId), {
    fijado: false,
    fijadoHasta: null,
    expiraEn: Date.now() + 24 * HORA_MS,
  });
}

// ---------------------------------------------------------------------------
// Comentarios con contador real (💬 N) — sirve para Al Día y todo el Mural
// ---------------------------------------------------------------------------
/**
 * Agrega un comentario y sube el contador del aviso en el mismo lote.
 * Las reglas exigen ambas cosas juntas: así el 💬 de la portada siempre es real.
 */
export async function agregarComentarioMural(
  pubId: string,
  datos: { autorUid: string; autorNombre: string; texto: string }
) {
  const refComentario = doc(collection(db, 'mural', pubId, 'comentarios'));
  const lote = writeBatch(db);
  lote.set(refComentario, { ...datos, createdAt: serverTimestamp() });
  lote.update(doc(db, 'mural', pubId), {
    totalComentarios: increment(1),
    ultimoCambioComentarioId: refComentario.id,
  });
  await lote.commit();
  marcarPasoEmbudo('accion');
}

/** Borra un comentario y baja el contador (si el aviso ya cerró, borra sin tocar el contador). */
export async function borrarComentarioMural(pubId: string, comentarioId: string) {
  const lote = writeBatch(db);
  lote.delete(doc(db, 'mural', pubId, 'comentarios', comentarioId));
  lote.update(doc(db, 'mural', pubId), {
    totalComentarios: increment(-1),
    ultimoCambioComentarioId: comentarioId,
  });
  try {
    await lote.commit();
  } catch {
    await deleteDoc(doc(db, 'mural', pubId, 'comentarios', comentarioId));
  }
}

// ---------------------------------------------------------------------------
// "Lo más 🔥 de hoy"
// ---------------------------------------------------------------------------
export function totalReacciones(pub: any): number {
  const r = pub?.reacciones || {};
  return REACCIONES.reduce((t, x) => t + Math.max(0, Number(r[x.id] || 0)), 0);
}

export function totalComentarios(pub: any): number {
  return Math.max(0, Number(pub?.totalComentarios || 0));
}

/** Movimiento real de un tema: reacciones + comentarios (un comentario vale doble). */
export function puntajeTema(pub: any): number {
  return totalReacciones(pub) + totalComentarios(pub) * 2;
}

/** Fijado primero; luego el de más movimiento; a igual movimiento, el más reciente. */
export function ordenarPorMovimiento<T extends { createdAt?: any }>(lista: T[]): T[] {
  return [...lista].sort((a: any, b: any) => {
    const fa = estaFijado(a) ? 1 : 0;
    const fb = estaFijado(b) ? 1 : 0;
    if (fa !== fb) return fb - fa;
    const pa = puntajeTema(a);
    const pb = puntajeTema(b);
    if (pa !== pb) return pb - pa;
    return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
  });
}

/** "ahora", "hace 12 min", "hace 3 h", "hace 2 d" */
export function haceCuanto(createdAt: any): string {
  const ms = createdAt?.seconds ? createdAt.seconds * 1000 : 0;
  if (!ms) return 'ahora';
  const minutos = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (minutos < 1) return 'ahora';
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  return `hace ${Math.round(horas / 24)} d`;
}
