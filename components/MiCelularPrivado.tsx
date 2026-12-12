import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuthStore } from '@/store/useAuthStore';
import { whatsappPe } from '@/lib/contacto';
import { celularLegible, guardarContactoPrivado, leerMiContactoPrivado } from '@/lib/contactoPrivado';

function aviso(titulo: string, mensaje: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(`${titulo}: ${mensaje}`);
  else Alert.alert(titulo, mensaje);
}

/**
 * Perfil → "📱 Mi celular (privado)". Se guarda en usuarios/{uid}/privado/contacto:
 * nadie lo ve en tu perfil. Choferes: solo tu pasajero durante el viaje. Tiendas: tu WhatsApp
 * directo, solo con sello verificado y plan Plata u Oro vigente.
 */
export default function MiCelularPrivado({ uid, rol }: { uid?: string | null; rol?: string | null }) {
  const refrescarPerfil = useAuthStore((s: any) => s.refrescarPerfil);
  const [guardado, setGuardado] = useState<string | null | undefined>(undefined);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!uid) return;
    leerMiContactoPrivado(uid).then((c) => setGuardado(c?.celular || null));
  }, [uid]);

  if (!uid) return null;

  const quienLoVe =
    rol === 'chofer'
      ? 'Solo lo ve tu pasajero mientras dura el viaje (botón 📞 Llamar).'
      : rol === 'tienda'
        ? 'Lo usan los vecinos para tu 💬 WhatsApp directo (solo con sello 🛡️ Verificado y plan Plata u Oro).'
        : 'No se muestra a nadie. Solo el equipo de TamboRuta puede verlo si necesitas ayuda.';

  const guardar = async () => {
    if (!whatsappPe(texto)) {
      aviso('Número inválido', 'Escribe tu celular de 9 números que empieza con 9.');
      return;
    }
    setGuardando(true);
    try {
      await guardarContactoPrivado(uid, { celular: texto }, rol);
      setGuardado(whatsappPe(texto));
      setEditando(false);
      refrescarPerfil?.().catch?.(() => {});
    } catch {
      aviso('Error', 'No se pudo guardar. Revisa tu señal.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>📱 Mi celular (privado)</Text>
      <Text style={s.sub}>🔒 {quienLoVe}</Text>
      {guardado === undefined ? (
        <ActivityIndicator color="#059669" style={{ marginTop: 8 }} />
      ) : editando || !guardado ? (
        <View style={s.fila}>
          <TextInput
            value={texto}
            onChangeText={setTexto}
            placeholder="9XX XXX XXX"
            placeholderTextColor="#9ca3af"
            keyboardType="phone-pad"
            maxLength={15}
            style={s.input}
          />
          <Pressable onPress={guardar} disabled={guardando} style={[s.btn, guardando && { opacity: 0.6 }]}>
            {guardando ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>Guardar</Text>}
          </Pressable>
        </View>
      ) : (
        <View style={s.fila}>
          <Text style={s.numero}>{celularLegible(guardado)}</Text>
          <Pressable
            onPress={() => {
              setTexto(celularLegible(guardado));
              setEditando(true);
            }}
            style={s.btnSec}
          >
            <Text style={s.btnSecTxt}>Cambiar</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  caja: { backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  titulo: { fontSize: 14, fontWeight: '900', color: '#111827' },
  sub: { fontSize: 12, color: '#6b7280', marginTop: 4, lineHeight: 17 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  input: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
  },
  numero: { flex: 1, fontSize: 18, fontWeight: '900', color: '#111827', letterSpacing: 0.5 },
  btn: { backgroundColor: '#059669', borderRadius: 10, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  btnTxt: { color: '#fff', fontWeight: '900' },
  btnSec: { backgroundColor: '#f3f4f6', borderRadius: 10, minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' },
  btnSecTxt: { color: '#111827', fontWeight: '800' },
});
