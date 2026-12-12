#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * =============================================================================
 *  TamboRuta · Respaldo y restauración de Firestore en JSON (desde tu PC)
 * =============================================================================
 *
 *  Requisitos (una sola vez):
 *    1. Node.js 18 o superior  →  node -v
 *    2. En la carpeta del proyecto:  npm install --save-dev firebase-admin@13
 *    3. Clave de servicio: Firebase Console → ⚙️ Configuración del proyecto →
 *       Cuentas de servicio → "Generar nueva clave privada". Guarda el archivo como:
 *          scripts/clave-servicio.json
 *       🔒 Esa clave es la LLAVE MAESTRA de tu base de datos (salta todas las reglas).
 *          Nunca la subas a GitHub ni la mandes por WhatsApp. Ya está en .gitignore.
 *
 *  Uso (PowerShell o CMD, dentro de la carpeta del proyecto):
 *    node scripts/backup-firestore.js respaldar
 *        → crea respaldos/AAAA-MM-DD_HHMM/ con un .json por colección
 *          (por defecto omite visitas_diarias, que crece rápido; agrega --con-visitas)
 *
 *    node scripts/backup-firestore.js restaurar respaldos/2026-12-14_0300
 *        → SIMULACIÓN: muestra qué escribiría, sin tocar nada
 *    node scripts/backup-firestore.js restaurar respaldos/2026-12-14_0300 --colecciones usuarios,mural --confirmar
 *        → restaura de verdad SOLO esas colecciones (sobrescribe esos documentos)
 *
 *    node scripts/backup-firestore.js migrar-celulares            (simulación)
 *    node scripts/backup-firestore.js migrar-celulares --confirmar
 *        → Bloque 6: mueve celular/teléfono/Yape del perfil público a usuarios/{uid}/privado
 *          (la app también lo hace sola cuando cada usuario entra; esto cubre a todos de una vez)
 *
 *  Opciones:
 *    --clave <ruta>        otra ruta para la clave de servicio
 *    --conservar <N>       al respaldar, deja solo los últimos N respaldos (por defecto 8)
 *    --con-visitas         incluye visitas_diarias en el respaldo
 *
 *  Plan gratuito Spark: 50 000 lecturas y 20 000 escrituras por día. Cada documento
 *  respaldado cuenta como 1 lectura y cada documento restaurado como 1 escritura.
 *  El script te dice cuántos documentos tocó.
 * =============================================================================
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const CARPETA_RESPALDOS = path.join(RAIZ, 'respaldos');
const CLAVE_POR_DEFECTO = path.join(__dirname, 'clave-servicio.json');

/** Subcolecciones que usa la app (se leen con collectionGroup: pocas lecturas extra). */
const SUBCOLECCIONES = ['privado', 'mensajes', 'comentarios', 'reacciones', 'dispositivos'];
/** Colecciones que se omiten salvo que pidas --con-visitas */
const OMITIR_POR_DEFECTO = ['visitas_diarias'];

const CAMPOS_CONTACTO_LEGACY = ['celular', 'telefono', 'whatsappTienda', 'yapeTienda'];

// -----------------------------------------------------------------------------
// Argumentos
// -----------------------------------------------------------------------------
function leerArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const clave = a.slice(2);
      const sig = argv[i + 1];
      if (sig !== undefined && !sig.startsWith('--') && ['clave', 'conservar', 'colecciones'].includes(clave)) {
        args[clave] = sig;
        i++;
      } else {
        args[clave] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

// -----------------------------------------------------------------------------
// Firebase Admin
// -----------------------------------------------------------------------------
let FS; // módulo firebase-admin/firestore

function conectar(rutaClave) {
  let app;
  let firestore;
  try {
    app = require('firebase-admin/app');
    firestore = require('firebase-admin/firestore');
  } catch {
    console.error('\n❌ Falta firebase-admin. Instálalo en la carpeta del proyecto:\n   npm install --save-dev firebase-admin@13\n');
    process.exit(1);
  }
  FS = firestore;
  const ruta = path.resolve(rutaClave || process.env.GOOGLE_APPLICATION_CREDENTIALS || CLAVE_POR_DEFECTO);
  if (!fs.existsSync(ruta)) {
    console.error(
      `\n❌ No encuentro la clave de servicio en:\n   ${ruta}\n\n` +
        'Descárgala en Firebase Console → ⚙️ Configuración del proyecto → Cuentas de servicio →\n' +
        '"Generar nueva clave privada" y guárdala como scripts/clave-servicio.json\n'
    );
    process.exit(1);
  }
  const clave = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  app.initializeApp({ credential: app.cert(clave), projectId: clave.project_id });
  console.log(`🔑 Proyecto: ${clave.project_id}`);
  return firestore.getFirestore();
}

// -----------------------------------------------------------------------------
// JSON ⇄ tipos de Firestore (fechas, ubicaciones, referencias y bytes no se pierden)
// -----------------------------------------------------------------------------
function aJson(v) {
  if (v === null || v === undefined) return null;
  if (FS && v instanceof FS.Timestamp) return { __tipo: 'timestamp', segundos: v.seconds, nanos: v.nanoseconds };
  if (FS && v instanceof FS.GeoPoint) return { __tipo: 'geopoint', lat: v.latitude, lng: v.longitude };
  if (FS && v instanceof FS.DocumentReference) return { __tipo: 'ref', ruta: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __tipo: 'bytes', base64: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(aJson);
  if (typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = aJson(x);
    return o;
  }
  return v;
}

function desdeJson(v, db) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map((x) => desdeJson(x, db));
  if (typeof v === 'object') {
    switch (v.__tipo) {
      case 'timestamp':
        return new FS.Timestamp(v.segundos, v.nanos);
      case 'geopoint':
        return new FS.GeoPoint(v.lat, v.lng);
      case 'ref':
        return db.doc(v.ruta);
      case 'bytes':
        return Buffer.from(v.base64, 'base64');
      default: {
        const o = {};
        for (const [k, x] of Object.entries(v)) o[k] = desdeJson(x, db);
        return o;
      }
    }
  }
  return v;
}

// -----------------------------------------------------------------------------
// Respaldar
// -----------------------------------------------------------------------------
function sello() {
  // Hora de Perú (UTC-5) para que el nombre coincida con tu reloj
  const d = new Date(Date.now() - 5 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

function guardarJson(ruta, datos) {
  fs.writeFileSync(ruta, JSON.stringify(datos, null, 1), 'utf8');
}

async function respaldar(db, args) {
  const omitir = args['con-visitas'] ? [] : OMITIR_POR_DEFECTO;
  const destino = path.join(CARPETA_RESPALDOS, sello());
  fs.mkdirSync(destino, { recursive: true });
  console.log(`📦 Respaldando en ${path.relative(RAIZ, destino)}`);

  let total = 0;
  const resumen = {};
  const colecciones = await db.listCollections();
  for (const col of colecciones) {
    if (omitir.includes(col.id)) {
      console.log(`   ⏭️  ${col.id} (omitida; usa --con-visitas para incluirla)`);
      continue;
    }
    const snap = await col.get();
    const documentos = snap.docs.map((d) => ({ ruta: d.ref.path, datos: aJson(d.data()) }));
    guardarJson(path.join(destino, `${col.id}.json`), { coleccion: col.id, documentos });
    resumen[col.id] = documentos.length;
    total += documentos.length;
    console.log(`   ✅ ${col.id}: ${documentos.length}`);
  }

  for (const nombre of SUBCOLECCIONES) {
    const snap = await db.collectionGroup(nombre).get();
    const documentos = snap.docs
      .filter((d) => !omitir.includes(d.ref.path.split('/')[0]))
      .map((d) => ({ ruta: d.ref.path, datos: aJson(d.data()) }));
    if (!documentos.length) continue;
    guardarJson(path.join(destino, `sub__${nombre}.json`), { subcoleccion: nombre, documentos });
    resumen[`(sub) ${nombre}`] = documentos.length;
    total += documentos.length;
    console.log(`   ✅ subcolección ${nombre}: ${documentos.length}`);
  }

  guardarJson(path.join(destino, '_resumen.json'), {
    creadoEn: new Date().toISOString(),
    totalDocumentos: total,
    omitidas: omitir,
    resumen,
  });
  console.log(`\n✔️  Listo: ${total} documentos (≈ ${total} lecturas del día).`);
  limpiarAntiguos(Number(args.conservar || 8));
}

function limpiarAntiguos(conservar) {
  if (!Number.isFinite(conservar) || conservar < 1) return;
  if (!fs.existsSync(CARPETA_RESPALDOS)) return;
  const carpetas = fs
    .readdirSync(CARPETA_RESPALDOS)
    .filter((n) => /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(n))
    .sort();
  const sobran = carpetas.slice(0, Math.max(0, carpetas.length - conservar));
  for (const n of sobran) {
    fs.rmSync(path.join(CARPETA_RESPALDOS, n), { recursive: true, force: true });
    console.log(`   🧹 Borrado respaldo antiguo: ${n}`);
  }
}

// -----------------------------------------------------------------------------
// Restaurar (simulación por defecto)
// -----------------------------------------------------------------------------
async function restaurar(db, args) {
  const carpeta = args._[1] ? path.resolve(args._[1]) : null;
  if (!carpeta || !fs.existsSync(carpeta)) {
    console.error('❌ Indica la carpeta del respaldo. Ej: node scripts/backup-firestore.js restaurar respaldos/2026-12-14_0300');
    process.exit(1);
  }
  const filtro = args.colecciones
    ? String(args.colecciones)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null;
  const confirmar = args.confirmar === true;

  const archivos = fs.readdirSync(carpeta).filter((n) => n.endsWith('.json') && !n.startsWith('_'));
  const porColeccion = {};
  const pendientes = [];
  for (const n of archivos) {
    const contenido = JSON.parse(fs.readFileSync(path.join(carpeta, n), 'utf8'));
    for (const d of contenido.documentos || []) {
      const raiz = d.ruta.split('/')[0];
      if (filtro && !filtro.includes(raiz)) continue;
      porColeccion[raiz] = (porColeccion[raiz] || 0) + 1;
      pendientes.push(d);
    }
  }

  console.log(`📂 Respaldo: ${path.relative(RAIZ, carpeta) || carpeta}`);
  Object.entries(porColeccion).forEach(([c, n]) => console.log(`   • ${c}: ${n} documentos`));
  console.log(`   Total: ${pendientes.length} (≈ ${pendientes.length} escrituras; el plan gratis permite 20 000/día)`);

  if (!confirmar) {
    console.log(
      '\n🧪 SIMULACIÓN: no se escribió nada.\n' +
        '   Para restaurar de verdad agrega --confirmar (y mejor solo las colecciones que necesitas,\n' +
        '   ej: --colecciones usuarios). Los documentos existentes con la misma ruta se SOBRESCRIBEN;\n' +
        '   los que no están en el respaldo no se tocan.'
    );
    return;
  }

  const escritor = db.bulkWriter();
  let errores = 0;
  escritor.onWriteError((e) => {
    if (e.failedAttempts < 3) return true;
    errores++;
    console.error(`   ⚠️  ${e.documentRef.path}: ${e.message}`);
    return false;
  });
  for (const d of pendientes) escritor.set(db.doc(d.ruta), desdeJson(d.datos, db));
  await escritor.close();
  console.log(`\n✔️  Restaurados ${pendientes.length - errores} documentos${errores ? ` (${errores} con error)` : ''}.`);
}

// -----------------------------------------------------------------------------
// Bloque 6: mover celulares del perfil público al documento privado
// (misma lógica que migrarContactoPublico() en lib/contactoPrivado.ts)
// -----------------------------------------------------------------------------
function whatsappPe(texto) {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 9 && d.startsWith('9')) d = `51${d}`;
  return /^519\d{8}$/.test(d) ? d : null;
}

function normalizarCelular(texto) {
  const t = String(texto || '').trim();
  if (!t) return '';
  return whatsappPe(t) || t.replace(/\D/g, '').slice(0, 15);
}

function valor(perfil, campo) {
  const v = perfil[campo];
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
}

async function migrarCelulares(db, args) {
  const confirmar = args.confirmar === true;
  const snap = await db.collection('usuarios').get();
  let conDatos = 0;
  let movidos = 0;
  const escritor = confirmar ? db.bulkWriter() : null;

  for (const d of snap.docs) {
    const p = d.data();
    if (!CAMPOS_CONTACTO_LEGACY.some((c) => p[c] !== undefined)) continue;
    conDatos++;
    const numero = valor(p, 'whatsappTienda') || valor(p, 'celular') || valor(p, 'telefono');
    const yape = valor(p, 'yapeTienda');
    const refContacto = d.ref.collection('privado').doc('contacto');
    const actual = (await refContacto.get()).data() || {};

    const privado = {};
    if (numero && !actual.celular) privado.celular = normalizarCelular(numero);
    if (yape && !actual.yape) privado.yape = yape.replace(/\D/g, '').slice(0, 15);

    const borrar = {};
    CAMPOS_CONTACTO_LEGACY.forEach((c) => {
      if (p[c] !== undefined) borrar[c] = FS.FieldValue.delete();
    });
    let wa = null;
    if (p.rol === 'tienda') {
      wa = whatsappPe(privado.celular || actual.celular || '');
      borrar.tieneWhatsapp = Boolean(wa);
    }

    if (Object.keys(privado).length) movidos++;
    console.log(
      `   ${confirmar ? '✅' : '🧪'} ${d.id} (${p.rol || 'cliente'})` +
        `${privado.celular ? ' · celular' : ''}${privado.yape ? ' · yape' : ''}${wa ? ' · WhatsApp de negocio' : ''}`
    );
    if (!confirmar) continue;
    if (Object.keys(privado).length) {
      escritor.set(refContacto, { ...privado, actualizadoEn: FS.FieldValue.serverTimestamp() }, { merge: true });
    }
    if (wa) {
      escritor.set(d.ref.collection('privado').doc('negocio'), {
        whatsapp: wa,
        actualizadoEn: FS.FieldValue.serverTimestamp(),
      });
    }
    escritor.update(d.ref, borrar);
  }
  if (escritor) await escritor.close();

  console.log(`\n${confirmar ? '✔️  Migrados' : '🧪 SIMULACIÓN · se migrarían'}: ${conDatos} perfiles (${movidos} con número).`);
  if (!confirmar && conDatos) console.log('   Agrega --confirmar para hacerlo de verdad (haz antes un respaldo).');
}

// -----------------------------------------------------------------------------
async function main() {
  const args = leerArgs(process.argv.slice(2));
  const comando = args._[0];
  if (!['respaldar', 'restaurar', 'migrar-celulares'].includes(comando)) {
    console.log(
      'Uso:\n' +
        '  node scripts/backup-firestore.js respaldar [--conservar 8] [--con-visitas]\n' +
        '  node scripts/backup-firestore.js restaurar <carpeta> [--colecciones a,b] [--confirmar]\n' +
        '  node scripts/backup-firestore.js migrar-celulares [--confirmar]'
    );
    process.exit(comando ? 1 : 0);
  }
  const db = conectar(args.clave);
  if (comando === 'respaldar') await respaldar(db, args);
  else if (comando === 'restaurar') await restaurar(db, args);
  else await migrarCelulares(db, args);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('\n❌ Error:', e && e.message ? e.message : e);
    process.exit(1);
  });
}

module.exports = {
  aJson,
  desdeJson,
  leerArgs,
  normalizarCelular,
  whatsappPe,
  respaldar,
  restaurar,
  migrarCelulares,
  _setFS: (m) => (FS = m),
};
