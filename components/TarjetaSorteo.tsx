import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSorteoSemana } from '@/lib/sorteo';

/** 🎁 Sorteo o promo de la semana (portada). Toca → tienda patrocinadora. */
export default function TarjetaSorteo() {
  const router = useRouter();
  const sorteo = useSorteoSemana();
  if (!sorteo) return null;
  const dias = Math.max(1, Math.ceil((sorteo.venceEn - Date.now()) / 86400000));
  return (
    <Pressable
      onPress={() => router.push(`/tienda/${sorteo.tiendaUid}` as any)}
      style={s.caja}
      accessibilityLabel="Ver sorteo de la semana"
    >
      <Text style={s.emoji}>🎁</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.titulo} numberOfLines={2}>
          {sorteo.texto}
        </Text>
        <Text style={s.sub} numberOfLines={1}>
          Auspicia 🛡️ {sorteo.tiendaNombre} · {dias === 1 ? 'último día' : `quedan ${dias} días`}
        </Text>
      </View>
      <Text style={s.mas}>›</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  caja: {
    marginHorizontal: 20,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fdf4ff',
    borderWidth: 1.5,
    borderColor: '#e879f9',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  emoji: { fontSize: 22 },
  titulo: { fontSize: 13, fontWeight: '900', color: '#701a75' },
  sub: { fontSize: 11, color: '#86198f', marginTop: 2, fontWeight: '700' },
  mas: { fontSize: 16, fontWeight: '900', color: '#a21caf' },
});
