/**
 * TamboRuta · Vistas previas al compartir (Cloudflare Pages Functions)
 *
 * WhatsApp y Facebook NO ejecutan la app: solo leen las etiquetas og:* del HTML.
 * Esta función corre SOLO en /t/<id> y /tienda/<id> (ver public/_routes.json), lee el aviso
 * o la tienda desde la API pública de Firestore y escribe en el <head>:
 *   og:title (titular real) · og:description · og:image (foto comprimida < 300 KB vía Cloudinary)
 * Luego entrega la MISMA app de siempre: el vecino la usa igual que antes.
 *
 * La foto NO se enlaza directo a Cloudinary: og:image apunta a /vista/<tipo>/<id>.jpg (mismo
 * dominio, JPG real, 1200×630). Así WhatsApp/Facebook siempre reciben un image/jpeg rápido:
 *  - se "precalienta" mientras el robot lee el HTML (Cloudinary genera la versión 1200×630 la
 *    primera vez y eso puede tardar más de lo que espera WhatsApp),
 *  - queda en la caché de Cloudflare 24 h, y
 *  - lleva ?v=<huella de la foto>: si la foto cambia, WhatsApp pide la nueva.
 *
 * - Sin login: Firestore aplica las reglas como a un invitado (solo avisos publicados y tiendas).
 * - Caché de 5 minutos por aviso/tienda para no gastar lecturas de Firestore.
 * - Si algo falla, se entrega la app normal con la tarjeta genérica de TamboRuta (nunca se rompe).
 */

const PROYECTO = 'e-rincondedos';
// Clave web pública de Firebase (la misma que va dentro de la app; no es secreta)
const CLAVE_WEB = 'AIzaSyAwnzysIaVPTJ4ccJE8FMKFnqyssmz0kQ8';
const FIRESTORE_REAL = `https://firestore.googleapis.com/v1/projects/${PROYECTO}/databases/(default)/documents`;
// Solo para pruebas locales (wrangler pages dev --binding FIRESTORE_PRUEBA=...): en producción no existe
let FIRESTORE = FIRESTORE_REAL;
const CACHE_SEG = 300;

const ETIQUETA_TEMA = {
  precios: '💰 PRECIOS',
  servicios: '💡 LUZ / AGUA',
  ruta: '🚧 RUTA',
  pregunta: '📊 PREGUNTA',
  novedad: '📰 NOVEDAD',
};
const ETIQUETA_CATEGORIA = { chambas: '💼 CHAMBA', perdidos: '🔍 PERDIDO', avisos: '📢 AVISO' };
const IMAGEN_CATEGORIA = { aldia: 'aldia', chambas: 'chambas', perdidos: 'perdidos', avisos: 'avisos' };

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function escapar(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

function recortar(t, max) {
  const limpio = String(t || '').replace(/\s+/g, ' ').trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1).trimEnd()}…` : limpio;
}

/** Convierte un documento REST de Firestore a un objeto simple. */
function valor(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('mapValue' in v) return campos(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor);
  return undefined;
}
function campos(fields) {
  const o = {};
  for (const k of Object.keys(fields || {})) o[k] = valor(fields[k]);
  return o;
}

/**
 * Foto de Cloudinary lista para tarjeta: JPG REAL (f_jpg, nunca f_auto/WebP), 1200×630 recortada.
 * calidad 'good' (por defecto) o 'eco' (respaldo si la buena pesa más de lo que tolera WhatsApp).
 * Otras URLs (fuera de Cloudinary) no se usan: podrían pesar mucho o no ser JPG.
 */
export function imagenTarjeta(url, calidad = 'good') {
  const u = String(url || '');
  if (!u.includes('res.cloudinary.com') || !u.includes('/image/upload/')) return null;
  const [antes, despues] = u.split('/image/upload/');
  // Quita transformaciones previas (p. ej. f_auto,q_auto,w_900) antes de la versión v123…
  const sinTransformar = despues.replace(/^([a-z]{1,3}_[^/]+\/)+(?=v\d+\/)/, '');
  // Si la foto original no es .jpg, se pide la misma ruta terminada en .jpg (Cloudinary convierte)
  const comoJpg = sinTransformar.replace(/\.(webp|png|jpe?g|heic|heif|avif|gif)$/i, '') + '.jpg';
  return `${antes}/image/upload/f_jpg,q_auto:${calidad},w_1200,h_630,c_fill,g_center/${comoJpg}`;
}

/** Huella corta de un texto (para ?v= de la imagen) */
export function huella(t) {
  let h = 5381;
  const s = String(t || '');
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const MAX_BYTES_WHATSAPP = 300 * 1024;
const OPCIONES_CACHE_IMAGEN = { cf: { cacheEverything: true, cacheTtl: 86400 } };

async function conCache(clave, cargar) {
  const cache = caches.default;
  const llave = new Request(`https://cache.tamboruta.interno/${clave}`);
  const guardado = await cache.match(llave);
  if (guardado) return guardado.json();
  const datos = await cargar();
  if (datos) {
    await cache.put(
      llave,
      new Response(JSON.stringify(datos), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SEG}` },
      })
    );
  }
  return datos;
}

async function leerDocumento(ruta) {
  const res = await fetch(`${FIRESTORE}/${ruta}?key=${CLAVE_WEB}`);
  if (!res.ok) return null; // 403 = no es público (en revisión, rechazado, privado) · 404 = no existe
  const json = await res.json();
  return campos(json.fields || {});
}

async function primerProductoConFoto(tiendaUid) {
  const res = await fetch(`${FIRESTORE}:runQuery?key=${CLAVE_WEB}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'productos' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'tiendaUid' },
            op: 'EQUAL',
            value: { stringValue: tiendaUid },
          },
        },
        limit: 10,
      },
    }),
  });
  if (!res.ok) return null;
  const filas = await res.json();
  for (const f of Array.isArray(filas) ? filas : []) {
    if (!f.document) continue;
    const p = campos(f.document.fields || {});
    if (p.activo !== false && p.imagenUrl) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Armado de la tarjeta
// ---------------------------------------------------------------------------
async function tarjetaTema(id, origen) {
  const pub = await conCache(`tema/${id}`, () => leerDocumento(`mural/${encodeURIComponent(id)}`));
  if (!pub || pub.tipo !== 'comunidad' || pub.estado !== 'abierta') return null;
  const esAlDia = pub.categoria === 'aldia';
  const etiqueta = esAlDia
    ? ETIQUETA_TEMA[pub.tema] || '🔥 AL DÍA'
    : ETIQUETA_CATEGORIA[pub.categoria] || '📢 AVISO';
  const foto = imagenTarjeta(pub.fotoUrl);
  const respaldo = `/og/${IMAGEN_CATEGORIA[pub.categoria] || 'general'}.jpg`;
  if (pub.encuesta && pub.encuesta.pregunta) {
    const ops = Array.isArray(pub.encuesta.opciones) ? pub.encuesta.opciones.join(' · ') : '';
    return {
      titulo: `📊 La pregunta de hoy: ${recortar(pub.encuesta.pregunta, 80)}`,
      descripcion: `${recortar(ops, 90)} — Vota en 1 toque en TamboRuta y mira los resultados.`,
      imagen: `${origen}/og/aldia.jpg`,
      conFoto: false,
      fotoOriginal: null,
      respaldo: '/og/aldia.jpg',
    };
  }
  return {
    titulo: `${etiqueta}: ${recortar(pub.descripcion, 80)}`,
    descripcion: esAlDia
      ? 'Lo que pasa hoy en CP3 y Tambo · Míralo, reacciona y comenta en TamboRuta.'
      : `${recortar(pub.descripcion, 140)} · Publicado por un vecino en TamboRuta.`,
    imagen: foto
      ? `${origen}/vista/t/${encodeURIComponent(id)}.jpg?v=${huella(pub.fotoUrl)}`
      : `${origen}${respaldo}`,
    conFoto: Boolean(foto),
    fotoOriginal: foto ? pub.fotoUrl : null,
    respaldo,
  };
}

async function tarjetaTienda(uid, origen) {
  const datos = await conCache(`tienda/${uid}`, async () => {
    const t = await leerDocumento(`usuarios/${encodeURIComponent(uid)}`);
    if (!t || t.rol !== 'tienda') return null;
    const p = await primerProductoConFoto(uid).catch(() => null);
    return {
      nombre: t.nombreTienda || t.nombre || 'Tienda',
      referencia: t.referenciaTienda || t.direccionTienda || '',
      verificada: t.estadoVerificacion === 'verificado',
      foto: p ? p.imagenUrl : null,
      producto: p ? p.nombre : null,
    };
  });
  if (!datos) return null;
  const foto = imagenTarjeta(datos.foto);
  const sello = datos.verificada ? ' · 🛡️ Verificada' : '';
  const donde = datos.referencia ? `📍 ${recortar(datos.referencia, 60)} · ` : '';
  return {
    titulo: `${recortar(datos.nombre, 60)}${sello} | TamboRuta`,
    descripcion: `${donde}Mira sus productos${datos.producto ? ` (${recortar(datos.producto, 40)} y más)` : ''} y pide en pocos toques.`,
    imagen: foto
      ? `${origen}/vista/tienda/${encodeURIComponent(uid)}.jpg?v=${huella(datos.foto)}`
      : `${origen}/og/tienda.jpg`,
    conFoto: Boolean(foto),
    fotoOriginal: foto ? datos.foto : null,
    respaldo: '/og/tienda.jpg',
  };
}

function etiquetasHead(t, urlCanonica) {
  const m = (prop, contenido) => `<meta property="${prop}" content="${escapar(contenido)}" />`;
  const n = (name, contenido) => `<meta name="${name}" content="${escapar(contenido)}" />`;
  return [
    m('og:type', 'website'),
    m('og:site_name', 'TamboRuta'),
    m('og:locale', 'es_PE'),
    m('og:title', t.titulo),
    m('og:description', t.descripcion),
    m('og:url', urlCanonica),
    m('og:image', t.imagen),
    m('og:image:secure_url', t.imagen),
    m('og:image:type', 'image/jpeg'),
    m('og:image:width', '1200'),
    m('og:image:height', '630'),
    m('og:image:alt', t.titulo),
    n('description', t.descripcion),
    n('twitter:card', 'summary_large_image'),
    n('twitter:title', t.titulo),
    n('twitter:description', t.descripcion),
    n('twitter:image', t.imagen),
  ].join('\n    ');
}

/**
 * Punto de entrada común. tipo: 'tema' (/t/<id>) o 'tienda' (/tienda/<id>).
 */
export async function responderConVistaPrevia(context, tipo, id) {
  const { request, env } = context;
  FIRESTORE = env.FIRESTORE_PRUEBA || FIRESTORE_REAL;
  const url = new URL(request.url);
  // La app de siempre (index.html). Pages la sirve aunque la ruta no exista como archivo.
  const app = await env.ASSETS.fetch(new Request(new URL('/', url), request));

  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id || ''))) return app;

  let tarjeta = null;
  try {
    tarjeta = tipo === 'tienda' ? await tarjetaTienda(id, url.origin) : await tarjetaTema(id, url.origin);
  } catch (e) {
    tarjeta = null;
  }
  if (!tarjeta) return app;

  // Mientras el robot lee el HTML, Cloudinary ya genera la foto 1200×630 (y queda en caché)
  if (tarjeta.fotoOriginal && context.waitUntil) {
    context.waitUntil(
      fetch(imagenTarjeta(tarjeta.fotoOriginal, 'good'), OPCIONES_CACHE_IMAGEN).catch(() => null)
    );
  }

  const urlCanonica = `${url.origin}${url.pathname}`;
  const etiquetas = etiquetasHead(tarjeta, urlCanonica);

  const respuesta = new HTMLRewriter()
    .on('meta[property^="og:"]', { element: (e) => e.remove() })
    .on('meta[name="description"]', { element: (e) => e.remove() })
    .on('meta[name^="twitter:"]', { element: (e) => e.remove() })
    .on('title', { element: (e) => e.setInnerContent(`${tarjeta.titulo}`) })
    .on('head', { element: (e) => e.append(`\n    ${etiquetas}\n`, { html: true }) })
    .transform(app);

  const headers = new Headers(respuesta.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  // El HTML siempre fresco (la app se actualiza en cada despliegue)
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  headers.set('X-TamboRuta-Vista-Previa', tarjeta.conFoto ? 'foto' : 'tarjeta');
  return new Response(respuesta.body, { status: 200, headers });
}

// ---------------------------------------------------------------------------
// /vista/<t|tienda>/<id>.jpg → la foto de la tarjeta, servida desde nuestro dominio
// ---------------------------------------------------------------------------
async function traerJpg(url) {
  if (!url) return null;
  try {
    const r = await fetch(url, OPCIONES_CACHE_IMAGEN);
    const tipo = r.headers.get('Content-Type') || '';
    if (!r.ok || !tipo.startsWith('image/jpeg')) return null;
    const bytes = await r.arrayBuffer();
    return bytes.byteLength > 0 ? bytes : null;
  } catch {
    return null;
  }
}

function respuestaImagen(cuerpo, origenImagen, extra = {}) {
  return new Response(cuerpo, {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      // La foto real: 1 día. El respaldo de marca: 5 min (si Cloudinary falló, que se reintente pronto)
      'Cache-Control': origenImagen === 'respaldo' ? 'public, max-age=300' : 'public, max-age=86400',
      'X-TamboRuta-Imagen': origenImagen,
      ...extra,
    },
  });
}

export async function responderImagen(context, tipo, archivo) {
  const { request, env } = context;
  FIRESTORE = env.FIRESTORE_PRUEBA || FIRESTORE_REAL;
  const url = new URL(request.url);
  const id = String(archivo || '').replace(/\.jpe?g$/i, '');
  const respaldoGeneral = '/og/general.jpg';
  let tarjeta = null;
  if (/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    try {
      tarjeta = tipo === 'tienda' ? await tarjetaTienda(id, url.origin) : await tarjetaTema(id, url.origin);
    } catch {
      tarjeta = null;
    }
  }

  if (tarjeta && tarjeta.fotoOriginal) {
    // 1) Calidad buena; 2) si pesa más de ~300 KB (WhatsApp la ignora), la versión liviana
    let bytes = await traerJpg(imagenTarjeta(tarjeta.fotoOriginal, 'good'));
    let calidad = 'good';
    if (!bytes || bytes.byteLength > MAX_BYTES_WHATSAPP) {
      const eco = await traerJpg(imagenTarjeta(tarjeta.fotoOriginal, 'eco'));
      if (eco) {
        bytes = eco;
        calidad = 'eco';
      }
    }
    if (bytes) {
      return respuestaImagen(bytes, `cloudinary-${calidad}`, { 'Content-Length': String(bytes.byteLength) });
    }
  }

  // Sin foto o Cloudinary no respondió: tarjeta de marca (JPG estático de 1200×630)
  const ruta = (tarjeta && tarjeta.respaldo) || respaldoGeneral;
  const estatico = await env.ASSETS.fetch(new Request(new URL(ruta, url), request));
  return respuestaImagen(estatico.body, 'respaldo');
}
