// /tienda/<uid> → tienda compartida, con su nombre, sello y foto de producto en la vista previa
import { responderConVistaPrevia } from '../_lib/vistaPrevia.js';

export async function onRequestGet(context) {
  return responderConVistaPrevia(context, 'tienda', context.params.vendedorId);
}
