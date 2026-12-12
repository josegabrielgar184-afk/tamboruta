/**
 * TamboRuta · Vistas previas al compartir (Cloudflare Pages Functions)
 *
 * WhatsApp y Facebook NO ejecutan la app: solo leen las etiquetas og:* del HTML.
 * Esta función corre SOLO en /t/<id> y /tienda/<id> (ver public/_routes.json), lee el aviso
 * o la tienda desde la API pública de Firestore y escribe en el <head>:
 *   og:title (titular real) · og:description · og:image (foto comprimida < 300 KB vía Cloudinary)
 * Luego entrega la MISMA app de siempre: el vecino la usa igual que antes.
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
 * Foto de Cloudinary lista para tarjeta: 1200×630, JPG, calidad "eco" (normalmente 60–200 KB,
 * por debajo de los ~300 KB que tolera WhatsApp). Otras URLs no se usan (podrían pesar mucho).
 */
function imagenTarjeta(url) {
  const u = String(url || '');
  if (!u.includes('res.cloudinary.com') || !u.includes('/image/upload/')) return null;
  const [antes, despues] = u.split('/image/upload/');
  const sinTransformar = despues.replace(/^([a-z]{1,3}_[^/]+\/)+(?=v\d+\/)/, '');
  return `${antes}/image/upload/c_fill,g_center,w_1200,h_630,q_auto:eco,f_jpg/${sinTransformar}`;
}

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
  if (pub.encuesta && pub.encuesta.pregunta) {
    const ops = Array.isArray(pub.encuesta.opciones) ? pub.encuesta.opciones.join(' · ') : '';
    return {
      titulo: `📊 La pregunta de hoy: ${recortar(pub.encuesta.pregunta, 80)}`,
      descripcion: `${recortar(ops, 90)} — Vota en 1 toque en TamboRuta y mira los resultados.`,
      imagen: `${origen}/og/aldia.jpg`,
      conFoto: false,
    };
  }
  return {
    titulo: `${etiqueta}: ${recortar(pub.descripcion, 80)}`,
    descripcion: esAlDia
      ? 'Lo que pasa hoy en CP3 y Tambo · Míralo, reacciona y comenta en TamboRuta.'
      : `${recortar(pub.descripcion, 140)} · Publicado por un vecino en TamboRuta.`,
    imagen: foto || `${origen}/og/${IMAGEN_CATEGORIA[pub.categoria] || 'general'}.jpg`,
    conFoto: Boolean(foto),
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
    imagen: foto || `${origen}/og/tienda.jpg`,
    conFoto: Boolean(foto),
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
