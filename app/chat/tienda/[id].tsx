import { useEffect, useState } from 'react';
import { ActivityIndicator, View, Text, StyleSheet } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { ChatConversacion } from '@/components/ChatConversacion';
import { SelloConfianza } from '@/components/SelloConfianza';
import { useAuthStore } from '@/store/useAuthStore';
import { pedirMotivoYReportar } from '@/lib/reportes';

// Respuestas rápidas en 1 toque (se envían al instante)
const RESPUESTAS_CLIENTE = [
  '¿Tienes disponible?',
  '¿Haces delivery?',
  '¿Pago contra entrega?',
  'Ya voy en camino',
];
const RESPUESTAS_TIENDA = [
  'Sí, tengo disponible',
  'Sí hago delivery',
  'Pago contra entrega',
  'Tu pedido ya está listo',
];

export default function TiendaChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [chatData, setChatData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [perfilTienda, setPerfilTienda] = useState<any>(null);
  const user = useAuthStore((s) => s.user);
  const miUid = user?.uid || auth.currentUser?.uid;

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

  const tiendaUid: string | undefined = chatData?.tiendaUid;
  const soyLaTienda = Boolean(miUid) && miUid === tiendaUid;

  // El cliente ve el sello de confianza de la tienda (perfil público de tienda)
  useEffect(() => {
    if (!tiendaUid || soyLaTienda) return;
    const unsub = onSnapshot(
      doc(db, 'usuarios', tiendaUid),
      (snap) => setPerfilTienda(snap.exists() ? snap.data() : null),
      () => setPerfilTienda(null)
    );
    return unsub;
  }, [tiendaUid, soyLaTienda]);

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

  const reportar = () =>
    pedirMotivoYReportar({
      tipo: 'chat_tienda',
      referenciaId: id,
      acusadoUid: soyLaTienda ? chatData.clienteUid : chatData.tiendaUid,
      acusadoNombre: soyLaTienda ? chatData.clienteNombre : chatData.tiendaNombre,
      resumen: chatData.productoNombre ? `Pedido/consulta: ${chatData.productoNombre}` : null,
      reportanteUid: miUid,
      reportanteNombre: user?.nombre,
      chat: { coleccion: 'chats_tienda', chatId: id, productoId: chatData.productoId ?? null },
    });

  const banner = (
    <>
      <View style={styles.bannerSeguridad}>
        <Text style={styles.bannerTexto}>
          {soyLaTienda
            ? '🔒 Confirma el pago en TU app de Yape antes de entregar: una captura se puede falsificar.'
            : '🔒 Paga al recibir tu pedido. No adelantes dinero por Yape ni a enlaces fuera de TamboRuta.'}
        </Text>
      </View>
      {!soyLaTienda ? <SelloConfianza perfil={perfilTienda} compacto /> : null}
    </>
  );

  return (
    <ChatConversacion
      chatId={id}
      chatCollection="chats_tienda"
      tipo="tienda"
      titulo={titulo}
      subtitulo={subtitulo}
      mostrarMapa={false}
      bannerSuperior={banner}
      respuestasRapidas={soyLaTienda ? RESPUESTAS_TIENDA : RESPUESTAS_CLIENTE}
      filtrarContactoExterno
      onReportar={reportar}
      contadores={
        soyLaTienda
          ? { propio: 'noLeidosTienda', otro: 'noLeidosCliente' }
          : { propio: 'noLeidosCliente', otro: 'noLeidosTienda' }
      }
    />
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#111827',
  },
  bannerSeguridad: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bannerTexto: { color: '#1e3a8a', fontSize: 13, fontWeight: '800' },
});
