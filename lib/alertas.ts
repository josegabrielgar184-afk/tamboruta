import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

/**
 * ⛈️ Alerta del pueblo (Modo Lluvia): un solo aviso activable desde el Panel Admin.
 *
 * Se guarda en configuracion/alerta_pueblo (lectura pública; hoy solo el Super Admin escribe).
 * Además se copia en el celular (AsyncStorage → localStorage en la web) para verla sin señal,
 * y la lee también /offline.html cuando la app no puede abrir.
 * Vence sola: pasada la hora "venceEn" deja de mostrarse aunque nadie la apague.
 */

export type TipoAlerta = 'lluvia' | 'luz' | 'trocha' | 'agua' | 'otro';
export type NivelAlerta = 'aviso' | 'urgente';

export interface AlertaPueblo {
  activa: boolean;
  tipo: TipoAlerta;
  nivel: NivelAlerta;
  titulo: string;
  texto: string;
  creadaEn: number;
  venceEn: number;
  actualizadaPor?: string;
}

export const TIPOS_ALERTA: { id: TipoAlerta; emoji: string; etiqueta: string; ejemplo: string }[] = [
  { id: 'lluvia', emoji: '⛈️', etiqueta: 'Lluvia fuerte', ejemplo: 'Lluvia fuerte en CP3 y Tambo. Evita salir si no es necesario.' },
  { id: 'luz', emoji: '💡', etiqueta: 'Sin luz', ejemplo: 'Corte de luz en CP3 desde las 6 pm. Enosa trabaja en la zona.' },
  { id: 'trocha', emoji: '🚧', etiqueta: 'Trocha cortada', ejemplo: 'Trocha a Hualtaco cortada por el barro. Usa la vía de San Juan.' },
  { id: 'agua', emoji: '💧', etiqueta: 'Sin agua', ejemplo: 'Sin agua en CP3 hasta mañana. Guarda agua.' },
  { id: 'otro', emoji: '📢', etiqueta: 'Aviso', ejemplo: 'Aviso importante para el pueblo.' },
];

export function infoTipoAlerta(tipo?: string) {
  return TIPOS_ALERTA.find((t) => t.id === tipo) ?? TIPOS_ALERTA[TIPOS_ALERTA.length - 1];
}

export const COLORES_ALERTA: Record<NivelAlerta, { fondo: string; borde: string; texto: string }> = {
  aviso: { fondo: '#fef3c7', borde: '#f59e0b', texto: '#78350f' },
  urgente: { fondo: '#dc2626', borde: '#991b1b', texto: '#ffffff' },
};

export const CLAVE_ALERTA_LOCAL = 'tr_alerta_pueblo';
const REF_ALERTA = () => doc(db, 'configuracion', 'alerta_pueblo');

export function alertaVigente(a?: AlertaPueblo | null): a is AlertaPueblo {
  return Boolean(a && a.activa && typeof a.venceEn === 'number' && a.venceEn > Date.now());
}

/**
 * Alerta vigente, en vivo. Si no hay señal, muestra la última copia guardada.
 * `desdeCopia` = true cuando se está mostrando la copia local.
 */
export function useAlertaPueblo(): { alerta: AlertaPueblo | null; desdeCopia: boolean } {
  const [alerta, setAlerta] = useState<AlertaPueblo | null>(null);
  const [desdeCopia, setDesdeCopia] = useState(false);

  useEffect(() => {
    let activo = true;
    // 1) Copia local al instante (sirve sin señal)
    AsyncStorage.getItem(CLAVE_ALERTA_LOCAL)
      .then((crudo) => {
        if (!activo || !crudo) return;
        const guardada = JSON.parse(crudo) as AlertaPueblo;
        setAlerta((actual) => actual ?? guardada);
        setDesdeCopia(true);
      })
      .catch(() => {});

    // 2) En vivo desde Firestore (también usa su caché sin señal)
    const unsub = onSnapshot(
      REF_ALERTA(),
      { includeMetadataChanges: true },
      (snap) => {
        if (!activo) return;
        // Sin señal Firestore puede responder "vacío desde caché": no borrar la copia del celular
        if (snap.metadata.fromCache && !snap.exists()) return;
        const data = snap.exists() ? (snap.data() as AlertaPueblo) : null;
        setAlerta(data);
        setDesdeCopia(snap.metadata.fromCache);
        if (!snap.metadata.fromCache) {
          if (data) AsyncStorage.setItem(CLAVE_ALERTA_LOCAL, JSON.stringify(data)).catch(() => {});
          else AsyncStorage.removeItem(CLAVE_ALERTA_LOCAL).catch(() => {});
        }
      },
      () => {}
    );

    // Revisa el vencimiento cada minuto
    const t = setInterval(() => setAlerta((a) => (a ? { ...a } : a)), 60000);
    return () => {
      activo = false;
      unsub();
      clearInterval(t);
    };
  }, []);

  return { alerta: alertaVigente(alerta) ? alerta : null, desdeCopia };
}

/** Panel Admin: publicar o actualizar la alerta (vence sola en `horas`). */
export async function publicarAlerta(datos: {
  tipo: TipoAlerta;
  nivel: NivelAlerta;
  titulo: string;
  texto: string;
  horas: number;
  autor: string;
}) {
  const ahora = Date.now();
  const alerta: AlertaPueblo = {
    activa: true,
    tipo: datos.tipo,
    nivel: datos.nivel,
    titulo: datos.titulo.trim().slice(0, 80),
    texto: datos.texto.trim().slice(0, 400),
    creadaEn: ahora,
    venceEn: ahora + Math.max(1, datos.horas) * 60 * 60 * 1000,
    actualizadaPor: datos.autor,
  };
  await setDoc(REF_ALERTA(), alerta);
  return alerta;
}

export async function apagarAlerta(autor: string) {
  await setDoc(REF_ALERTA(), { activa: false, venceEn: 0, actualizadaPor: autor }, { merge: true });
}

/** "hace 12 min", "hace 2 h" */
export function haceCuantoMs(ms?: number): string {
  if (!ms) return '';
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}

/** Texto listo para pegar en grupos de WhatsApp (lleva el enlace con ?ref=wa). */
export function textoAlertaWhatsApp(a: AlertaPueblo, urlBase: string): string {
  const t = infoTipoAlerta(a.tipo);
  const urgente = a.nivel === 'urgente' ? '🚨 URGENTE · ' : '';
  return (
    `${urgente}${t.emoji} ${a.titulo || t.etiqueta}\n\n${a.texto}\n\n` +
    `📇 Teléfonos de emergencia y avisos del pueblo en TamboRuta 👉 ${urlBase}/?ref=wa`
  );
}
