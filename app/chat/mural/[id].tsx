import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';

/**
 * Los avisos del Mural se coordinan en sus comentarios públicos (con moderación y reportes).
 * La colección chats_mural está cerrada en firestore.rules, así que esta ruta antigua
 * solo orienta al vecino en lugar de mostrar un error de permisos.
 */
export default function MuralChatScreen() {
  const router = useRouter();

  return (
    <View style={styles.contenedor}>
      <Text style={styles.icono}>💬</Text>
      <Text style={styles.titulo}>Los avisos se conversan en el Mural</Text>
      <Text style={styles.texto}>
        Responde en los comentarios del aviso: así toda la comunidad ve la conversación y el
        equipo de TamboRuta puede ayudarte si algo sale mal.
      </Text>
      <Pressable onPress={() => router.replace('/(tabs)/mural' as any)} style={styles.boton}>
        <Text style={styles.botonTexto}>Ir al Mural</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
    backgroundColor: '#f9fafb',
  },
  icono: { fontSize: 44, marginBottom: 10 },
  titulo: { fontSize: 20, fontWeight: '900', color: '#111827', textAlign: 'center' },
  texto: { fontSize: 14, color: '#4b5563', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  boton: {
    marginTop: 18,
    backgroundColor: '#059669',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
  },
  botonTexto: { color: '#fff', fontWeight: '900', fontSize: 16 },
});
