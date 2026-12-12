import { useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  COLORES_ALERTA,
  haceCuantoMs,
  infoTipoAlerta,
  textoAlertaWhatsApp,
  useAlertaPueblo,
  type AlertaPueblo,
} from '@/lib/alertas';
import { URL_WEB_PUBLICA } from '@/lib/productos';
import { ListaServicios } from '@/components/ServiciosPueblo';

/**
 * Franja de alerta del pueblo (⛈️ lluvia, 💡 sin luz, 🚧 trocha, 💧 agua) arriba de todas las pestañas.
 * Al tocarla: detalle, "📲 Avisar por WhatsApp" y los teléfonos de Servicios del Pueblo.
 * Funciona sin señal con la última copia guardada.
 */
export default function BannerAlerta() {
  const { alerta, desdeCopia } = useAlertaPueblo();
  const [abierta, setAbierta] = useState(false);
  const insets = useSafeAreaInsets();
  if (!alerta) return null;

  const tipo = infoTipoAlerta(alerta.tipo);
  const color = COLORES_ALERTA[alerta.nivel] || COLORES_ALERTA.aviso;

  return (
    <>
      <Pressable
        onPress={() => setAbierta(true)}
        style={[
          s.franja,
          { backgroundColor: color.fondo, borderBottomColor: color.borde },
          Platform.OS !== 'web' && { paddingTop: insets.top + 6 },
        ]}
        accessibilityLabel={`Alerta: ${alerta.titulo}`}
      >
        <Text style={s.emoji}>{tipo.emoji}</Text>
        <View style={{ flex: 1 }}>
          <Text style={[s.titulo, { color: color.texto }]} numberOfLines={2}>
            {alerta.nivel === 'urgente' ? 'URGENTE · ' : ''}
            {alerta.titulo || tipo.etiqueta}
          </Text>
          <Text style={[s.texto, { color: color.texto }]} numberOfLines={1}>
            {alerta.texto}
          </Text>
        </View>
        <Text style={[s.ver, { color: color.texto }]}>Ver ›</Text>
      </Pressable>

      <DetalleAlerta
        alerta={alerta}
        desdeCopia={desdeCopia}
        visible={abierta}
        onCerrar={() => setAbierta(false)}
      />
    </>
  );
}

export async function compartirAlertaWhatsApp(alerta: AlertaPueblo) {
  const base =
    Platform.OS === 'web' && typeof window !== 'undefined' && !/localhost/.test(window.location.origin)
      ? window.location.origin
      : URL_WEB_PUBLICA;
  const mensaje = textoAlertaWhatsApp(alerta, base);
  if (Platform.OS !== 'web') {
    try {
      await Share.share({ message: mensaje });
    } catch {}
    return;
  }
  const nav: any = typeof navigator !== 'undefined' ? navigator : null;
  if (nav?.share) {
    try {
      await nav.share({ text: mensaje });
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
  }
  const url = `https://wa.me/?text=${encodeURIComponent(mensaje)}`;
  const v = typeof window !== 'undefined' ? window.open(url, '_blank') : null;
  if (!v) Linking.openURL(url).catch(() => {});
}

function DetalleAlerta({
  alerta,
  desdeCopia,
  visible,
  onCerrar,
}: {
  alerta: AlertaPueblo;
  desdeCopia: boolean;
  visible: boolean;
  onCerrar: () => void;
}) {
  const tipo = infoTipoAlerta(alerta.tipo);
  const color = COLORES_ALERTA[alerta.nivel] || COLORES_ALERTA.aviso;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCerrar}>
      <View style={s.fondo}>
        <View style={s.hoja}>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 28 }}>
            <View style={[s.cabecera, { backgroundColor: color.fondo, borderColor: color.borde }]}>
              <Text style={{ fontSize: 34 }}>{tipo.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[s.detalleTitulo, { color: color.texto }]}>
                  {alerta.nivel === 'urgente' ? '🚨 URGENTE · ' : ''}
                  {alerta.titulo || tipo.etiqueta}
                </Text>
                <Text style={[s.detalleMeta, { color: color.texto }]}>
                  Actualizado {haceCuantoMs(alerta.creadaEn)}
                  {desdeCopia ? ' · sin señal: último aviso guardado' : ''}
                </Text>
              </View>
            </View>
            <Text style={s.detalleTexto}>{alerta.texto}</Text>

            <Pressable onPress={() => compartirAlertaWhatsApp(alerta)} style={s.btnWhatsapp}>
              <Text style={s.btnWhatsappTxt}>📲 Avisar por WhatsApp</Text>
            </Pressable>

            <Text style={s.seccion}>📇 Teléfonos útiles</Text>
            <ListaServicios />

            <Pressable onPress={onCerrar} style={s.btnCerrar}>
              <Text style={s.btnCerrarTxt}>Cerrar</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  franja: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 2,
  },
  emoji: { fontSize: 22 },
  titulo: { fontSize: 14, fontWeight: '900' },
  texto: { fontSize: 12, fontWeight: '600' },
  ver: { fontSize: 13, fontWeight: '900' },
  fondo: { flex: 1, backgroundColor: 'rgba(17,24,39,0.55)', justifyContent: 'flex-end' },
  hoja: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '92%' },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    padding: 12,
    borderWidth: 2,
  },
  detalleTitulo: { fontSize: 18, fontWeight: '900' },
  detalleMeta: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  detalleTexto: { fontSize: 16, color: '#111827', lineHeight: 23, marginTop: 14 },
  btnWhatsapp: {
    marginTop: 14,
    backgroundColor: '#16a34a',
    minHeight: 50,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnWhatsappTxt: { color: '#fff', fontWeight: '900', fontSize: 16 },
  seccion: { fontSize: 15, fontWeight: '900', color: '#111827', marginTop: 20, marginBottom: 8 },
  btnCerrar: {
    marginTop: 16,
    backgroundColor: '#111827',
    minHeight: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnCerrarTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
});
