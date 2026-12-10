import { Alert, Platform } from 'react-native';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Reportes de contenido (productos, avisos y comentarios) hacia la colección `reportes`,
 * que el staff revisa en el Panel Admin → Alertas.
 * Cumple firestore.rules: reportanteUid = usuario actual y estado = 'pendiente'.
 */

export type TipoContenidoReportado = 'producto' | 'aviso_mural' | 'comentario_mural';

export interface DatosReporte {
  tipo: TipoContenidoReportado;
  referenciaId: string;
  /** Para comentarios: id del aviso donde está el comentario */
  referenciaPadreId?: string;
  acusadoUid?: string | null;
  acusadoNombre?: string | null;
  /** Texto corto del contenido reportado, para que el admin lo vea sin buscarlo */
  resumen?: string | null;
  reportanteUid: string;
  reportanteNombre?: string | null;
}

const ETIQUETA_TIPO: Record<TipoContenidoReportado, string> = {
  producto: 'Producto',
  aviso_mural: 'Aviso del Mural',
  comentario_mural: 'Comentario del Mural',
};

const MOTIVOS = ['Estafa o engaño', 'Ofensivo o inapropiado'] as const;

function avisar(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

async function guardarReporte(datos: DatosReporte, motivoUsuario: string) {
  const resumen = (datos.resumen || '').trim().slice(0, 160);
  await addDoc(collection(db, 'reportes'), {
    tipo: datos.tipo,
    referenciaId: datos.referenciaId,
    ...(datos.referenciaPadreId ? { referenciaPadreId: datos.referenciaPadreId } : {}),
    reportanteUid: datos.reportanteUid,
    reportanteNombre: datos.reportanteNombre || 'Vecino',
    acusadoUid: datos.acusadoUid || 'desconocido',
    acusadoNombre: datos.acusadoNombre || 'Usuario',
    motivo: `${ETIQUETA_TIPO[datos.tipo]} · ${motivoUsuario}${resumen ? ` · "${resumen}"` : ''}`,
    estado: 'pendiente',
    createdAt: serverTimestamp(),
  });
}

/**
 * Pide el motivo (botones en el celular, cuadro de texto en web) y crea el reporte.
 * Si no hay sesión, avisa que debe iniciar sesión.
 */
export function pedirMotivoYReportar(datos: Omit<DatosReporte, 'reportanteUid'> & {
  reportanteUid?: string | null;
}): void {
  const reportanteUid = datos.reportanteUid;
  if (!reportanteUid) {
    avisar('Inicia sesión', 'Necesitas una cuenta para reportar contenido.');
    return;
  }
  const completo: DatosReporte = { ...datos, reportanteUid };

  const enviar = async (motivo: string) => {
    try {
      await guardarReporte(completo, motivo);
      avisar('Reporte enviado', 'Gracias. El equipo de TamboRuta lo revisará pronto.');
    } catch {
      avisar('Error', 'No se pudo enviar el reporte. Revisa tu conexión.');
    }
  };

  if (Platform.OS === 'web') {
    const texto = window.prompt(
      `¿Por qué reportas este ${ETIQUETA_TIPO[datos.tipo].toLowerCase()}?\n(Ej: estafa, ofensivo, spam)`,
      MOTIVOS[0]
    );
    if (texto === null) return;
    const motivo = texto.trim().slice(0, 200) || MOTIVOS[0];
    void enviar(motivo);
    return;
  }

  // Android admite máximo 3 botones: 2 motivos + Cancelar
  Alert.alert('Reportar', `¿Qué problema tiene este ${ETIQUETA_TIPO[datos.tipo].toLowerCase()}?`, [
    { text: MOTIVOS[0], onPress: () => void enviar(MOTIVOS[0]) },
    { text: MOTIVOS[1], onPress: () => void enviar(MOTIVOS[1]) },
    { text: 'Cancelar', style: 'cancel' },
  ]);
}
