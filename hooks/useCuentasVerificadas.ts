import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';

/**
 * Lista de tiendas o choferes VERIFICADOS por TamboRuta (estadoVerificacion = 'verificado').
 *
 * Una sola consulta por rol, compartida por todas las pantallas y renovada cada 5 minutos,
 * para pintar el sello 🛡️ en tarjetas de productos y ofertas sin leer perfil por perfil.
 * Las reglas ya lo permiten: los perfiles con rol 'tienda' o 'chofer' son públicos.
 */

type RolVerificable = 'tienda' | 'chofer';

const VIGENCIA_MS = 5 * 60 * 1000;
const cache: Record<
  RolVerificable,
  { ids: Set<string>; datos: Map<string, any>; en: number; pendiente?: Promise<Set<string>> }
> = {
  tienda: { ids: new Set(), datos: new Map(), en: 0 },
  chofer: { ids: new Set(), datos: new Map(), en: 0 },
};

async function cargar(rol: RolVerificable): Promise<Set<string>> {
  const c = cache[rol];
  if (Date.now() - c.en < VIGENCIA_MS) return c.ids;
  if (c.pendiente) return c.pendiente;
  c.pendiente = getDocs(
    query(
      collection(db, 'usuarios'),
      where('rol', '==', rol),
      where('estadoVerificacion', '==', 'verificado')
    )
  )
    .then((snap) => {
      c.ids = new Set(snap.docs.map((d) => d.id));
      c.datos = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...(d.data() as any) }]));
      c.en = Date.now();
      return c.ids;
    })
    .catch(() => c.ids)
    .finally(() => {
      c.pendiente = undefined;
    });
  return c.pendiente;
}

/** Devuelve el conjunto de uids verificados de ese rol (vacío mientras carga). */
export function useCuentasVerificadas(rol: RolVerificable): Set<string> {
  const [ids, setIds] = useState<Set<string>>(cache[rol].ids);
  useEffect(() => {
    let activo = true;
    const refrescar = () =>
      cargar(rol).then((r) => {
        if (activo) setIds(new Set(r));
      });
    refrescar();
    const t = setInterval(refrescar, VIGENCIA_MS);
    return () => {
      activo = false;
      clearInterval(t);
    };
  }, [rol]);
  return ids;
}

/**
 * Datos de las cuentas verificadas (plan, vencimiento, celular…), por uid.
 * Lo usa el botón "💬 WhatsApp directo" sin leer perfil por perfil.
 */
export function useDatosVerificados(rol: RolVerificable): Map<string, any> {
  const ids = useCuentasVerificadas(rol);
  // Se recalcula cuando cambia la lista de verificados
  return ids.size >= 0 ? cache[rol].datos : new Map();
}

/** Para el panel Admin: fuerza a recargar la lista después de verificar o retirar un sello. */
export function invalidarCuentasVerificadas() {
  cache.tienda.en = 0;
  cache.chofer.en = 0;
}
