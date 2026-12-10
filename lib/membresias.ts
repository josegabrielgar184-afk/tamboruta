import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Lógica ÚNICA de membresías y pruebas gratis de TamboRuta.
 * Todas las pantallas (Perfil, Panel Admin, onboarding y store) deben usar estas funciones.
 */

export const DIA_MS = 24 * 60 * 60 * 1000;

/** Días de prueba gratis: una sola vez por cuenta (chofer o tienda). */
export const DIAS_PRUEBA_GRATIS = 30;

export function calcularParametrosPlan(plan: string) {
  const limiteProductos =
    plan === 'premium' ? 999 : plan === 'oro' ? 40 : plan === 'platino' ? 25 : 12;
  const prioridadSegundos =
    plan === 'premium' || plan === 'oro' ? 30 : plan === 'platino' ? 15 : 0;
  const flashGratisMes = plan === 'premium' ? 2 : plan === 'oro' ? 1 : 0;
  return { limiteProductos, prioridadSegundos, flashGratisMes };
}

/**
 * Suma días sobre la fecha vigente si aún no vence; si ya venció (o no existe), cuenta desde hoy.
 * Nunca pisa días ya pagados.
 */
export function calcularNuevoVencimiento(
  fechaActual: unknown,
  dias: number,
  ahora: number = Date.now()
): number {
  const actual = typeof fechaActual === 'number' && Number.isFinite(fechaActual) ? fechaActual : 0;
  const base = actual > ahora ? actual : ahora;
  return base + Math.max(0, dias) * DIA_MS;
}

export interface ResultadoPrueba {
  /** true si se otorgaron los días gratis; false si la cuenta ya había usado su prueba. */
  otorgada: boolean;
  fechaVencimiento: number | null;
}

/**
 * Activa la prueba gratis UNA sola vez (marca pruebaUsada: true).
 * `datosExtra` se guarda siempre (p. ej. rol, nombreTienda, estadoVerificacion).
 * Si la cuenta no tiene plan, se asigna 'plata' con sus parámetros; si ya tiene uno, no se toca.
 */
export async function activarPruebaGratis(
  uid: string,
  datosExtra: Record<string, unknown> = {}
): Promise<ResultadoPrueba> {
  const ref = doc(db, 'usuarios', uid);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const data = (snap.exists() ? snap.data() : {}) as Record<string, any>;

    if (data.pruebaUsada === true) {
      if (Object.keys(datosExtra).length > 0) {
        tx.set(ref, datosExtra, { merge: true });
      }
      return {
        otorgada: false,
        fechaVencimiento: typeof data.fechaVencimiento === 'number' ? data.fechaVencimiento : null,
      };
    }

    const fechaVencimiento = calcularNuevoVencimiento(data.fechaVencimiento, DIAS_PRUEBA_GRATIS);
    const planBase = data.plan ? {} : { plan: 'plata', ...calcularParametrosPlan('plata') };

    tx.set(
      ref,
      {
        ...datosExtra,
        ...planBase,
        fechaVencimiento,
        pruebaUsada: true,
        pruebaActivadaEn: serverTimestamp(),
      },
      { merge: true }
    );
    return { otorgada: true, fechaVencimiento };
  });
}

/**
 * Activa o renueva un plan pagado sumando `dias` sobre la fecha vigente (uso del Admin).
 */
export async function extenderMembresia(
  uid: string,
  plan: string,
  dias: number,
  datosExtra: Record<string, unknown> = {}
): Promise<number> {
  const ref = doc(db, 'usuarios', uid);
  const { limiteProductos, prioridadSegundos, flashGratisMes } = calcularParametrosPlan(plan);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const data = (snap.exists() ? snap.data() : {}) as Record<string, any>;
    const fechaVencimiento = calcularNuevoVencimiento(data.fechaVencimiento, dias);
    tx.set(
      ref,
      {
        ...datosExtra,
        estadoMembresia: 'activa',
        plan,
        limiteProductos,
        prioridadSegundos,
        flashGratisMes,
        ventaja3Seg: plan === 'oro' || plan === 'premium',
        fechaVencimiento,
        pagoPendiente: false,
      },
      { merge: true }
    );
    return fechaVencimiento;
  });
}
