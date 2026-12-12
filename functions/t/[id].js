// /t/<id> → aviso o tema compartido, con su foto y titular real en la vista previa
import { responderConVistaPrevia } from '../_lib/vistaPrevia.js';

export async function onRequestGet(context) {
  return responderConVistaPrevia(context, 'tema', context.params.id);
}
