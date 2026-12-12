import { Platform, Share } from 'react-native';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Lógica ÚNICA de productos de Tienda: categorías, precios, stock,
 * publicación/edición y enlace para compartir la tienda.
 * Respeta firestore.rules (tiendaPlan = plan real, flash = false al crear, nombre ≤ 120).
 */

// ---------------------------------------------------------------------------
// Categorías de lo que compra la gente (no tipos de local)
// ---------------------------------------------------------------------------
export const CATEGORIAS_PRODUCTO = [
  'Comida',
  'Abarrotes',
  'Pollería/Carnes',
  'Gas',
  'Farmacia',
  'Ferretería',
  'Ropa',
  'Otros',
] as const;

export type CategoriaProducto = (typeof CATEGORIAS_PRODUCTO)[number];

export const CATEGORIA_POR_DEFECTO: CategoriaProducto = 'Abarrotes';

/** Productos antiguos usaban tipos de local: se muestran en la categoría equivalente. */
const CATEGORIAS_ANTIGUAS: Record<string, CategoriaProducto> = {
  'pollerías': 'Pollería/Carnes',
  'pollerias': 'Pollería/Carnes',
  'carnicerías': 'Pollería/Carnes',
  'carnicerias': 'Pollería/Carnes',
  'bodegas': 'Abarrotes',
  'ferreterías': 'Ferretería',
  'ferreterias': 'Ferretería',
  'farmacias': 'Farmacia',
};

export function normalizarCategoria(valor?: string | null): CategoriaProducto {
  const limpio = String(valor || '').trim();
  const exacta = CATEGORIAS_PRODUCTO.find((c) => c === limpio);
  if (exacta) return exacta;
  return CATEGORIAS_ANTIGUAS[limpio.toLowerCase()] ?? 'Otros';
}

// ---------------------------------------------------------------------------
// Texto, precio y stock
// ---------------------------------------------------------------------------
/** Minúsculas y sin tildes, para buscar "pollo" y encontrar "Pollería". */
export function normalizarTexto(texto?: string | null): string {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Acepta "3,50", "3.50", "S/ 3,50". Vacío o inválido = null ("Consultar"). */
export function parsearPrecio(texto?: string | null): number | null {
  const limpio = String(texto ?? '')
    .replace(/s\/\.?/i, '')
    .replace(/\s/g, '')
    .replace(',', '.');
  if (!limpio) return null;
  const n = Number(limpio);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Stock: número entero ≥ 0. Vacío = null (la tienda no controla stock).
 * 0 es válido y significa "Agotado".
 */
export function parsearStock(texto?: string | null): number | null {
  const limpio = String(texto ?? '').trim();
  if (!limpio) return null;
  const n = Number(limpio.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

export function estaAgotado(stock?: number | null): boolean {
  return typeof stock === 'number' && stock <= 0;
}

/** "Agotado", "Quedan 5" o "" si la tienda no controla stock. */
export function textoStock(stock?: number | null): string {
  if (typeof stock !== 'number') return '';
  if (stock <= 0) return 'Agotado';
  return `Quedan ${stock}`;
}

export function textoPrecio(precio?: number | null): string {
  if (typeof precio !== 'number' || !Number.isFinite(precio) || precio <= 0) return 'Consultar';
  return Number.isInteger(precio) ? `S/ ${precio}` : `S/ ${precio.toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Publicar y editar (una sola función para Tienda y Reservas)
// ---------------------------------------------------------------------------
export interface DatosProducto {
  nombre: string;
  descripcion?: string;
  precioTexto?: string;
  stockTexto?: string;
  categoria?: string;
  imagenUrl?: string | null;
}

export async function publicarProducto(
  uid: string,
  perfil: Record<string, any> | null | undefined,
  datos: DatosProducto
): Promise<string> {
  const nombre = datos.nombre.trim().slice(0, 120);
  if (!nombre) throw new Error('Escribe el nombre del producto.');

  const ref = await addDoc(collection(db, 'productos'), {
    tiendaUid: uid,
    tiendaNombre: perfil?.nombreTienda || perfil?.nombre || 'Tienda Local',
    // Debe coincidir con usuarios/{uid}.plan (firestore.rules)
    tiendaPlan: perfil?.plan || 'plata',
    nombre,
    descripcion: (datos.descripcion || '').trim(),
    precio: parsearPrecio(datos.precioTexto),
    stock: parsearStock(datos.stockTexto),
    flash: false,
    flashExpiraEn: null,
    activo: true,
    categoria: normalizarCategoria(datos.categoria),
    imagenUrl: datos.imagenUrl || null,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function actualizarProducto(productoId: string, datos: DatosProducto): Promise<void> {
  const nombre = datos.nombre.trim().slice(0, 120);
  if (!nombre) throw new Error('El nombre no puede quedar vacío.');
  await updateDoc(doc(db, 'productos', productoId), {
    nombre,
    descripcion: (datos.descripcion || '').trim(),
    precio: parsearPrecio(datos.precioTexto),
    stock: parsearStock(datos.stockTexto),
    categoria: normalizarCategoria(datos.categoria),
  });
}

// ---------------------------------------------------------------------------
// Compartir el enlace del catálogo (sin abrir WhatsApp directamente)
// ---------------------------------------------------------------------------
/** Dominio público de la versión web (Vercel). Confirmar si se usa otro dominio. */
// Hosting gratuito en Cloudflare Pages (ver wrangler.toml). Cambiar aquí si se usa dominio propio.
export const URL_WEB_PUBLICA = 'https://tamboruta.pages.dev';

/**
 * Enlace general para invitar por WhatsApp. El "?ref=wa" permite que el Pulso Admin
 * cuente cuántos vecinos llegaron desde WhatsApp (no guarda quién lo compartió).
 */
export const URL_INVITACION_WHATSAPP = `${URL_WEB_PUBLICA}/?ref=wa`;

/** Enlace para el perfil (bio) de TikTok: en TikTok solo ese enlace se puede tocar. */
export const URL_INVITACION_TIKTOK = `${URL_WEB_PUBLICA}/?ref=tt`;

export function urlTiendaPublica(vendedorId: string, ref?: 'wa'): string {
  const base =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : URL_WEB_PUBLICA;
  const sufijo = ref ? `?ref=${ref}` : '';
  return `${base}/tienda/${encodeURIComponent(vendedorId)}${sufijo}`;
}

export type ResultadoCompartir = 'compartido' | 'copiado' | 'mostrado' | 'cancelado';

/**
 * Comparte el enlace del catálogo de la tienda dentro de TamboRuta.
 * - Celular: hoja de compartir nativa del sistema (el vendedor elige dónde).
 * - Web: hoja de compartir del navegador si existe; si no, copia el enlace al portapapeles;
 *   y como último recurso lo muestra para copiarlo a mano.
 */
export async function compartirEnlaceTienda(
  vendedorId: string,
  nombreTienda: string
): Promise<ResultadoCompartir> {
  // Casi siempre se comparte por WhatsApp: el enlace lleva ?ref=wa para medirlo en el Pulso
  const url = urlTiendaPublica(vendedorId, 'wa');
  const mensaje = `🛒 ${nombreTienda} en TamboRuta: mira el catálogo y haz tu pedido aquí ${url}`;

  if (Platform.OS !== 'web') {
    const res = await Share.share({ message: mensaje, url, title: nombreTienda });
    return res.action === Share.dismissedAction ? 'cancelado' : 'compartido';
  }

  const nav: any = typeof navigator !== 'undefined' ? navigator : null;
  if (nav?.share) {
    try {
      await nav.share({ title: nombreTienda, text: mensaje, url });
      return 'compartido';
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'cancelado';
    }
  }
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(url);
      return 'copiado';
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.prompt('Copia el enlace de tu tienda:', url);
  }
  return 'mostrado';
}
