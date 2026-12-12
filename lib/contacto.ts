import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, increment, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { getPartesPeru } from '@/lib/metricas';
import { esCuentaVerificada } from '@/lib/confianza';
import { estadoPlan } from '@/lib/membresias';
import { esDispositivoStaff } from '@/lib/visitas';

/**
 * 📞 Contacto medido en 1–2 toques: llamadas al chofer, WhatsApp a la central y WhatsApp
 * directo de tiendas. Cada toque se cuenta (para el Pulso y para mostrar a la tienda su valor).
 *
 * Conteos:
 *  - metricas_diarias/{fecha}.contactos.{tipo} y .contactosTienda.{uid}  → funciona YA (Panel Admin)
 *  - contactos_tienda/{uid}_{AAAA-MM}.total → lo que ve cada tienda en su panel (regla del Bloque 6:
 *    solo sube de 1 en 1 y solo la tienda dueña y el staff lo leen).
 *
 * 🔒 Los números ya no están en el perfil público: ver lib/contactoPrivado.ts.
 */

export type TipoContacto = 'llamada_chofer' | 'central_whatsapp' | 'whatsapp_tienda';

/** Planes que incluyen "💬 WhatsApp directo" (Plata y superiores) */
export const PLANES_CON_WHATSAPP = ['plata', 'platino', 'oro', 'premium'];

// ---------------------------------------------------------------------------
// Teléfonos y WhatsApp
// ---------------------------------------------------------------------------
/** "987 654 321" / "+51 987654321" → "51987654321" (formato de wa.me). null si no es válido. */
export function whatsappPe(texto?: string | null): string | null {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 9 && d.startsWith('9')) d = `51${d}`;
  return /^519\d{8}$/.test(d) ? d : null;
}

/** Celular de un perfil antiguo (antes del Bloque 6 vivía en el perfil público) */
export function celularDePerfil(p: any): string | null {
  return whatsappPe(p?.whatsappTienda || p?.celular || p?.telefono || null);
}

export function abrirWhatsApp(numero51: string, mensaje: string) {
  const url = `https://wa.me/${numero51}?text=${encodeURIComponent(mensaje)}`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const v = window.open(url, '_blank');
    if (!v) window.location.href = url;
    return;
  }
  Linking.openURL(url).catch(() => {});
}

export function llamarA(numero51: string) {
  const local = numero51.startsWith('51') ? `+${numero51}` : numero51;
  Linking.openURL(`tel:${local}`).catch(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.href = `tel:${local}`;
  });
}

// ---------------------------------------------------------------------------
// Conteo de contactos (no traba la app si falla)
// ---------------------------------------------------------------------------
function mesActual(): string {
  return getPartesPeru().fecha.slice(0, 7); // AAAA-MM
}

/**
 * Registra un contacto. Para tiendas cuenta 1 vez por celular, por tienda y por día
 * ("vecinos que te contactaron", no toques repetidos).
 */
export async function registrarContacto(tipo: TipoContacto, tiendaUid?: string): Promise<void> {
  try {
    if (await esDispositivoStaff()) return;
    const { fecha } = getPartesPeru();
    if (tipo === 'whatsapp_tienda' && tiendaUid) {
      const clave = `tr_contacto_${fecha}_${tiendaUid}`;
      if ((await AsyncStorage.getItem(clave)) === '1') return;
      await AsyncStorage.setItem(clave, '1');
    }
    await setDoc(
      doc(db, 'metricas_diarias', fecha),
      {
        fecha,
        contactos: { [tipo]: increment(1) },
        ...(tipo === 'whatsapp_tienda' && tiendaUid ? { contactosTienda: { [tiendaUid]: increment(1) } } : {}),
      },
      { merge: true }
    );
    if (tipo === 'whatsapp_tienda' && tiendaUid) {
      const mes = mesActual();
      // contactos_tienda (Bloque 6): +1 por vecino y por día; falla en silencio sin señal
      setDoc(
        doc(db, 'contactos_tienda', `${tiendaUid}_${mes}`),
        { tiendaUid, mes, total: increment(1) },
        { merge: true }
      ).catch(() => {});
    }
  } catch {
    // Las métricas nunca deben trabar un contacto
  }
}

/** Panel de la tienda: cuántos vecinos la contactaron este mes (null = aún no disponible). */
export async function leerContactosTiendaMes(tiendaUid: string): Promise<number | null> {
  try {
    const snap = await getDoc(doc(db, 'contactos_tienda', `${tiendaUid}_${mesActual()}`));
    return snap.exists() ? Number((snap.data() as any).total || 0) : 0;
  } catch {
    return null; // sin señal (o reglas del Bloque 6 aún no publicadas)
  }
}

/** Panel Admin: contactos del mes en curso (suma de los días; ≤ 31 lecturas). */
export async function leerContactosDelMes(): Promise<{
  porTipo: Record<TipoContacto, number>;
  porTienda: Record<string, number>;
  hoy: Record<TipoContacto, number>;
}> {
  const { fecha } = getPartesPeru();
  const [a, m, d] = fecha.split('-').map(Number);
  const dias = Array.from({ length: d }, (_, i) => `${a}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
  const vacio = (): Record<TipoContacto, number> => ({ llamada_chofer: 0, central_whatsapp: 0, whatsapp_tienda: 0 });
  const porTipo = vacio();
  const hoy = vacio();
  const porTienda: Record<string, number> = {};
  const docs = await Promise.all(
    dias.map((f) =>
      getDoc(doc(db, 'metricas_diarias', f))
        .then((s) => ({ f, data: s.exists() ? (s.data() as any) : null }))
        .catch(() => ({ f, data: null }))
    )
  );
  docs.forEach(({ f, data }) => {
    if (!data) return;
    const c = data.contactos || {};
    (Object.keys(porTipo) as TipoContacto[]).forEach((k) => {
      const n = Number(c[k] || 0);
      porTipo[k] += n;
      if (f === fecha) hoy[k] += n;
    });
    Object.entries(data.contactosTienda || {}).forEach(([uid, n]) => {
      porTienda[uid] = (porTienda[uid] || 0) + (Number(n) || 0);
    });
  });
  return { porTipo, porTienda, hoy };
}

// ---------------------------------------------------------------------------
// 💬 WhatsApp directo de tiendas (verificadas + plan Plata u Oro vigente)
// ---------------------------------------------------------------------------
export function tiendaTieneWhatsappDirecto(t: any): boolean {
  if (!t || t.rol !== 'tienda') return false;
  if (!esCuentaVerificada(t)) return false;
  if (!PLANES_CON_WHATSAPP.includes(String(t.plan || ''))) return false;
  if (estadoPlan(t).tipo === 'vencido') return false;
  // tieneWhatsapp: la tienda guardó su celular (privado). celularDePerfil: cuentas aún sin migrar.
  return t.tieneWhatsapp === true || Boolean(celularDePerfil(t));
}

export function mensajeWhatsappTienda(nombreTienda: string, producto?: { nombre?: string; precio?: any } | null) {
  const precio = producto?.precio != null && Number(producto.precio) > 0 ? ` (S/ ${producto.precio})` : '';
  return producto?.nombre
    ? `Hola ${nombreTienda} 👋, te escribo desde TamboRuta 🛵. ¿Tienen ${producto.nombre}${precio}?`
    : `Hola ${nombreTienda} 👋, te escribo desde TamboRuta 🛵. Quisiera hacer una consulta.`;
}

// ---------------------------------------------------------------------------
// 📲 Central de mototaxis (cuando no hay choferes en línea)
// ---------------------------------------------------------------------------
export interface CentralWhatsApp {
  activa: boolean;
  whatsapp: string; // 51XXXXXXXXX
  nombre: string;
}

const CLAVE_CENTRAL = 'tr_central_whatsapp';

export function useCentralWhatsApp(): CentralWhatsApp | null {
  const [central, setCentral] = useState<CentralWhatsApp | null>(null);
  useEffect(() => {
    let activo = true;
    AsyncStorage.getItem(CLAVE_CENTRAL)
      .then((c) => {
        if (activo && c) setCentral((x) => x ?? JSON.parse(c));
      })
      .catch(() => {});
    const unsub = onSnapshot(
      doc(db, 'configuracion', 'central'),
      (snap) => {
        if (!activo) return;
        if (snap.metadata.fromCache && !snap.exists()) return;
        const d = snap.exists() ? (snap.data() as CentralWhatsApp) : null;
        setCentral(d);
        if (!snap.metadata.fromCache) {
          if (d) AsyncStorage.setItem(CLAVE_CENTRAL, JSON.stringify(d)).catch(() => {});
          else AsyncStorage.removeItem(CLAVE_CENTRAL).catch(() => {});
        }
      },
      () => {}
    );
    return () => {
      activo = false;
      unsub();
    };
  }, []);
  return central && central.activa && whatsappPe(central.whatsapp) ? central : null;
}

export async function guardarCentral(datos: { whatsapp: string; nombre: string; activa: boolean }, autor: string) {
  const numero = whatsappPe(datos.whatsapp);
  if (datos.activa && !numero) throw new Error('numero_invalido');
  await setDoc(doc(db, 'configuracion', 'central'), {
    activa: datos.activa,
    whatsapp: numero || '',
    nombre: datos.nombre.trim().slice(0, 60) || 'Central TamboRuta',
    actualizadoEn: Date.now(),
    actualizadoPor: autor,
  });
}

/** Mensaje armado para la central con lo que el vecino ya eligió (o en blanco para completar). */
export function mensajeCentral(d: {
  origen?: string;
  destino?: string;
  precio?: string | number;
  modalidad?: 'compartido' | 'solo';
  nombre?: string;
}) {
  const lineas = [
    '🛵 Hola, quiero un mototaxi (lo pido desde TamboRuta).',
    `📍 Recojo: ${d.origen?.trim() || '(escribe dónde estás)'}`,
    `🏁 Destino: ${d.destino?.trim() || '(escribe a dónde vas)'}`,
  ];
  if (d.precio) lineas.push(`💰 Pago: S/ ${d.precio}`);
  if (d.modalidad) lineas.push(d.modalidad === 'solo' ? '🚀 Viaje solo' : '👥 Viaje compartido');
  if (d.nombre) lineas.push(`🙋 ${d.nombre}`);
  return lineas.join('\n');
}
