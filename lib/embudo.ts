import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, increment, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { getPartesPeru } from '@/lib/metricas';
import { esDispositivoStaff, fechaPeruHaceDias, origenDelDia, type OrigenVisita } from '@/lib/visitas';

/**
 * 🚪 Embudo de conversión: dónde se cae el vecino entre "llegó" y "hizo algo".
 *
 *   llegaron (visitas únicas) → chocaron con "crea tu cuenta" → abrieron la pantalla de cuenta
 *   → crearon cuenta / entraron → hicieron algo (pidieron moto, reservaron, comentaron, reaccionaron, publicaron)
 *
 * Cada paso cuenta UNA vez por celular y por día, separado por origen (wa, fb, tt, app, directo).
 * Se guarda en metricas_diarias/{fecha}.embudo.{origen}.{paso} (sin cambiar firestore.rules).
 * El equipo (staff) no se cuenta.
 */

export type PasoEmbudo =
  | 'muro' // tocó algo que pide cuenta
  | 'cuenta_vista' // abrió la pantalla de entrar / crear cuenta
  | 'navegador_interno' // llegó a esa pantalla dentro de Facebook / WhatsApp / TikTok
  | 'registro' // creó cuenta nueva
  | 'ingreso' // entró con una cuenta que ya tenía
  | 'accion'; // hizo algo de verdad

export const PASOS_EMBUDO: { id: PasoEmbudo | 'llegaron'; etiqueta: string }[] = [
  { id: 'llegaron', etiqueta: '👀 Llegaron' },
  { id: 'muro', etiqueta: '🧱 Les pedimos cuenta' },
  { id: 'cuenta_vista', etiqueta: '🚪 Abrieron "entrar"' },
  { id: 'registro', etiqueta: '🆕 Crearon cuenta' },
  { id: 'ingreso', etiqueta: '🔑 Entraron' },
  { id: 'accion', etiqueta: '✅ Hicieron algo' },
];

export const ORIGENES_EMBUDO: { id: OrigenVisita; etiqueta: string }[] = [
  { id: 'wa', etiqueta: 'WhatsApp' },
  { id: 'fb', etiqueta: 'Facebook' },
  { id: 'tt', etiqueta: 'TikTok' },
  { id: 'app', etiqueta: 'App' },
  { id: 'directo', etiqueta: 'Directo' },
];

const enCurso = new Set<string>();

/** Marca un paso del embudo (1 vez por celular, por día y por paso). No bloquea ni falla. */
export async function marcarPasoEmbudo(paso: PasoEmbudo): Promise<void> {
  const { fecha } = getPartesPeru();
  const clave = `tr_embudo_${fecha}_${paso}`;
  if (enCurso.has(clave)) return;
  enCurso.add(clave);
  try {
    if (await esDispositivoStaff()) return;
    if ((await AsyncStorage.getItem(clave)) === '1') return;
    const origen = await origenDelDia();
    await setDoc(
      doc(db, 'metricas_diarias', fecha),
      { fecha, embudo: { [origen]: { [paso]: increment(1) } } },
      { merge: true }
    );
    await AsyncStorage.setItem(clave, '1');
  } catch {
    // Las métricas nunca deben trabar la app
  } finally {
    enCurso.delete(clave);
  }
}

export type DatosEmbudo = Partial<Record<OrigenVisita, Partial<Record<PasoEmbudo, number>>>>;

/** Solo Panel Admin: embudo de hoy y suma de los últimos 7 días (7 lecturas). */
export async function leerEmbudo(): Promise<{ hoy: DatosEmbudo; semana: DatosEmbudo }> {
  const fechas = Array.from({ length: 7 }, (_, i) => fechaPeruHaceDias(i));
  const docs = await Promise.all(
    fechas.map((f) =>
      getDoc(doc(db, 'metricas_diarias', f))
        .then((s) => (s.exists() ? ((s.data() as any).embudo as DatosEmbudo) || {} : {}))
        .catch(() => ({}) as DatosEmbudo)
    )
  );
  const semana: DatosEmbudo = {};
  docs.forEach((d) => {
    Object.entries(d || {}).forEach(([origen, pasos]) => {
      const o = origen as OrigenVisita;
      semana[o] = semana[o] || {};
      Object.entries(pasos || {}).forEach(([paso, n]) => {
        const p = paso as PasoEmbudo;
        semana[o]![p] = (semana[o]![p] || 0) + (Number(n) || 0);
      });
    });
  });
  return { hoy: docs[0] || {}, semana };
}

/** Suma un paso para un origen (o todos si origen = 'todos'). */
export function valorEmbudo(datos: DatosEmbudo, origen: OrigenVisita | 'todos', paso: PasoEmbudo): number {
  if (origen !== 'todos') return Number(datos[origen]?.[paso] || 0);
  return ORIGENES_EMBUDO.reduce((t, o) => t + Number(datos[o.id]?.[paso] || 0), 0);
}
