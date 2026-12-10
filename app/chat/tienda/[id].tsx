import { useEffect, useState } from 'react';
import { ActivityIndicator, View, Text, StyleSheet } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { ChatConversacion } from '@/components/ChatConversacion';
import { useAuthStore } from '@/store/useAuthStore';

export default function TiendaChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [chatData, setChatData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const miUid = useAuthStore((s) => s.user?.uid) || auth.currentUser?.uid;
  useEffect(() => {
    if (!id) return;
    const unsub = onSnapshot(
      doc(db, 'chats_tienda', id),
      (snap) => {
        if (snap.exists()) {
          setChatData(snap.data());
        }
        setLoading(false);
      },
      () => setLoading(false)
    );
    return unsub;
  }, [id]);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#059669" />
        <Text style={{ color: '#fff', marginTop: 12 }}>Cargando chat con la tienda...</Text>
      </View>
    );
  }

  if (!chatData) {
    return (
      <View style={styles.loading}>
        <Text style={{ color: '#fff' }}>Esta conversación ya no está disponible.</Text>
      </View>
    );
  }

  // Mostrar el nombre de la OTRA persona: la tienda ve al cliente y el cliente ve a la tienda
  const soyLaTienda = Boolean(miUid) && miUid === chatData.tiendaUid;
  const titulo = soyLaTienda
    ? chatData.clienteNombre || 'Cliente'
    : chatData.tiendaNombre || 'Tienda';
  const subtitulo = soyLaTienda
    ? `Cliente de ${chatData.tiendaNombre || 'tu tienda'}${
        chatData.productoNombre ? ` · ${chatData.productoNombre}` : ''
      }`
    : chatData.productoNombre
      ? `Consulta: ${chatData.productoNombre}`
      : 'Chat con la tienda';

  return (
    <ChatConversacion
      chatId={id}
      chatCollection="chats_tienda"
      tipo="tienda"
      titulo={titulo}
      subtitulo={subtitulo}
      mostrarMapa={false}
    />
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#111827',
  },
});
