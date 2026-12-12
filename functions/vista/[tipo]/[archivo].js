// /vista/t/<id>.jpg y /vista/tienda/<id>.jpg → foto de la tarjeta al compartir (JPG real 1200×630)
import { responderImagen } from '../../_lib/vistaPrevia.js';

export async function onRequestGet(context) {
  const { tipo, archivo } = context.params;
  if (tipo !== 't' && tipo !== 'tienda') return new Response('No encontrado', { status: 404 });
  return responderImagen(context, tipo, archivo);
}
