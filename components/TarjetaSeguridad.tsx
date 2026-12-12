import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { useAuthStore } from '@/store/useAuthStore';
import { REGLAS_ANTIESTAFA } from '@/lib/confianza';
import { reportarEstafaDirecto } from '@/lib/reportes';

/**
 * 🛡️ "Cómo no caer en estafas": 4 reglas ilustradas, el Yape oficial de TamboRuta
 * y un formulario corto para "⚑ Reportar estafa" (va primero en la cola del Admin).
 */
export function TarjetaSeguridad({
  visible,
  onCerrar,
  abrirEnReporte = false,
}: {
  visible: boolean;
  onCerrar: () => void;
  /** Abrir directo en el formulario de reporte */
  abrirEnReporte?: boolean;
}) {
  const user = useAuthStore((s: any) => s.user);
  const uid = String(user?.uid || auth.currentUser?.uid || '');
  const [yapeOficial, setYapeOficial] = useState<{ numero?: string; titular?: string } | null>(null);
  const [reportando, setReportando] = useState(false);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setReportando(abrirEnReporte);
    setEnviado(false);
    getDoc(doc(db, 'configuracion', 'pagos'))
      .then((d) => {
        const data: any = d.exists() ? d.data() : null;
        if (data?.numeroYape) setYapeOficial({ numero: data.numeroYape, titular: data.titularYape });
      })
      .catch(() => {});
  }, [visible, abrirEnReporte]);

  const enviar = async () => {
    const limpio = texto.trim();
    if (limpio.length < 8 || enviando) return;
    setEnviando(true);
    const ok = await reportarEstafaDirecto(
      {
        tipo: 'estafa_general',
        referenciaId: 'general',
        resumen: limpio,
        reportanteUid: uid || null,
        reportanteNombre: user?.nombre,
      },
      limpio
    );
    setEnviando(false);
    if (ok) {
      setEnviado(true);
      setTexto('');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCerrar}>
      <View style={s.fondo}>
        <View style={s.hoja}>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 28 }}>
            <Text style={s.titulo}>🛡️ Cómo no caer en estafas</Text>
            <Text style={s.sub}>4 reglas que te cuidan en TamboRuta y en cualquier grupo de venta.</Text>

            {REGLAS_ANTIESTAFA.map((r) => (
              <View key={r.titulo} style={s.regla}>
                <Text style={s.reglaEmoji}>{r.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.reglaTitulo}>{r.titulo}</Text>
                  <Text style={s.reglaDetalle}>{r.detalle}</Text>
                </View>
              </View>
            ))}

            <View style={s.oficial}>
              <Text style={s.oficialTitulo}>✅ Lo único que cobra TamboRuta</Text>
              <Text style={s.oficialTexto}>
                Solo los planes de tiendas y choferes, dentro de la app
                {yapeOficial?.numero
                  ? `, al Yape ${yapeOficial.numero}${yapeOficial.titular ? ` (${yapeOficial.titular})` : ''}`
                  : ''}
                . Nunca te escribiremos desde otro número pidiendo dinero.
              </Text>
            </View>

            {enviado ? (
              <View style={s.enviado}>
                <Text style={s.enviadoTxt}>
                  🙏 Gracias. El equipo lo revisará primero. Si alguien te pide dinero por adelantado, no pagues.
                </Text>
              </View>
            ) : reportando ? (
              <View style={s.reporte}>
                <Text style={s.reporteTitulo}>⚑ Reportar estafa</Text>
                <Text style={s.reporteSub}>
                  ¿Quién te quiso estafar? Escribe el nombre de la tienda, chofer o lo que pasó.
                </Text>
                <TextInput
                  value={texto}
                  onChangeText={setTexto}
                  placeholder="Ej: La tienda X me pidió adelanto por Yape y no entregó"
                  placeholderTextColor="#9ca3af"
                  multiline
                  maxLength={300}
                  style={s.input}
                />
                {!uid && (
                  <Text style={s.aviso}>Necesitas entrar con tu cuenta para enviar el reporte.</Text>
                )}
                <Pressable
                  onPress={enviar}
                  disabled={enviando || texto.trim().length < 8 || !uid}
                  style={[s.btnRojo, (enviando || texto.trim().length < 8 || !uid) && { opacity: 0.5 }]}
                >
                  {enviando ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={s.btnRojoTxt}>Enviar reporte</Text>
                  )}
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => setReportando(true)} style={s.btnRojoBorde}>
                <Text style={s.btnRojoBordeTxt}>⚑ Reportar estafa</Text>
              </Pressable>
            )}

            <Pressable onPress={onCerrar} style={s.btnCerrar}>
              <Text style={s.btnCerrarTxt}>Entendido</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Botón/enlace que abre la tarjeta. Útil en Perfil, Tienda y debajo de los sellos. */
export function BotonComoNoCaer({
  texto = '🛡️ Cómo no caer en estafas',
  compacto = false,
}: {
  texto?: string;
  compacto?: boolean;
}) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setAbierta(true)}
        style={compacto ? s.enlace : s.botonAbrir}
        accessibilityLabel="Ver consejos contra estafas"
      >
        <Text style={compacto ? s.enlaceTxt : s.botonAbrirTxt}>{texto}</Text>
      </Pressable>
      <TarjetaSeguridad visible={abierta} onCerrar={() => setAbierta(false)} />
    </>
  );
}

const s = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: 'rgba(17,24,39,0.55)', justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '92%',
  },
  titulo: { fontSize: 21, fontWeight: '900', color: '#111827' },
  sub: { fontSize: 13, color: '#6b7280', marginTop: 4, marginBottom: 14 },
  regla: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#f9fafb',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    alignItems: 'center',
  },
  reglaEmoji: { fontSize: 28 },
  reglaTitulo: { fontSize: 15, fontWeight: '900', color: '#111827' },
  reglaDetalle: { fontSize: 13, color: '#374151', marginTop: 2, lineHeight: 18 },
  oficial: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 14,
    padding: 12,
    marginTop: 6,
  },
  oficialTitulo: { fontSize: 14, fontWeight: '900', color: '#065f46' },
  oficialTexto: { fontSize: 13, color: '#047857', marginTop: 4, lineHeight: 18 },
  reporte: {
    marginTop: 12,
    backgroundColor: '#fef2f2',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  reporteTitulo: { fontSize: 15, fontWeight: '900', color: '#991b1b' },
  reporteSub: { fontSize: 13, color: '#7f1d1d', marginTop: 2, marginBottom: 8 },
  input: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 12,
    backgroundColor: '#fff',
    padding: 10,
    fontSize: 14,
    color: '#111827',
    textAlignVertical: 'top',
  },
  aviso: { fontSize: 12, color: '#991b1b', fontWeight: '700', marginTop: 6 },
  btnRojo: {
    marginTop: 10,
    backgroundColor: '#dc2626',
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnRojoTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
  btnRojoBorde: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: '#dc2626',
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnRojoBordeTxt: { color: '#dc2626', fontWeight: '900', fontSize: 15 },
  enviado: { marginTop: 12, backgroundColor: '#ecfdf5', borderRadius: 14, padding: 12 },
  enviadoTxt: { color: '#065f46', fontWeight: '700', fontSize: 13, lineHeight: 18 },
  btnCerrar: {
    marginTop: 12,
    backgroundColor: '#111827',
    minHeight: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnCerrarTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
  botonAbrir: {
    borderWidth: 1,
    borderColor: '#a7f3d0',
    backgroundColor: '#ecfdf5',
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  botonAbrirTxt: { color: '#065f46', fontWeight: '800', fontSize: 14 },
  enlace: { paddingVertical: 4 },
  enlaceTxt: { color: '#059669', fontWeight: '800', fontSize: 12, textDecorationLine: 'underline' },
});
