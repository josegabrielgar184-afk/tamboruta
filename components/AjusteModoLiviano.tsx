import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useModoLiviano } from '@/lib/conexion';

/** Perfil → "🪶 Ahorrar datos": Automático (según la señal) · Siempre · Nunca. */
export default function AjusteModoLiviano() {
  const { liviano, automatico, preferencia, cambiarPreferencia } = useModoLiviano();
  const opciones = [
    { id: 'auto', label: 'Automático' },
    { id: 'si', label: 'Siempre' },
    { id: 'no', label: 'Nunca' },
  ] as const;
  return (
    <View style={s.caja}>
      <Text style={s.titulo}>🪶 Ahorrar datos (modo liviano)</Text>
      <Text style={s.sub}>
        Oculta el mapa al abrir y pide fotos más chicas. Útil con poca señal o con pocos megas.
        {liviano ? (automatico ? ' Ahora está ACTIVO porque tu señal está lenta.' : ' Ahora está ACTIVO.') : ''}
      </Text>
      <View style={s.fila}>
        {opciones.map((o) => (
          <Pressable
            key={o.id}
            onPress={() => cambiarPreferencia(o.id)}
            style={[s.chip, preferencia === o.id && s.chipActivo]}
          >
            <Text style={[s.chipTxt, preferencia === o.id && { color: '#fff' }]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  caja: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  titulo: { fontSize: 14, fontWeight: '900', color: '#111827' },
  sub: { fontSize: 12, color: '#6b7280', marginTop: 4, lineHeight: 17 },
  fila: { flexDirection: 'row', gap: 8, marginTop: 10 },
  chip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  chipActivo: { backgroundColor: '#059669', borderColor: '#059669' },
  chipTxt: { fontSize: 13, fontWeight: '800', color: '#374151' },
});
