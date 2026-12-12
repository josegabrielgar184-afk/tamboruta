import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  deleteDoc,
  serverTimestamp,
  getDocs,
  increment,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Package,
  CheckCircle2,
  X,
  MessageCircle,
  Clock,
  Plus,
  Trash2,
  Store,
  Upload,
  ShieldCheck,
  MapPin,
} from '@/components/iconos';
import * as ImagePicker from 'expo-image-picker';
import { db, auth } from '@/lib/firebase';
import { subirImagenStorage } from '@/lib/storage';
import { useAuthStore } from '@/store/useAuthStore';
import ContactosTienda from '@/components/ContactosTienda';
import type { Usuario } from '@/types';
import * as Haptics from 'expo-haptics';
import { useSoundAlerta } from '@/hooks/useSoundAlerta';
import { scheduleNotification } from '@/lib/notificaciones';
import {
  CATEGORIAS_PRODUCTO,
  CATEGORIA_POR_DEFECTO,
  compartirEnlaceTienda,
  normalizarCategoria,
  publicarProducto,
  textoPrecio,
  textoStock,
} from '@/lib/productos';

interface Reserva {
  id: string;
  productoId: string;
  productoNombre: string;
  precioUnitario?: number;
  tiendaUid: string;
  clienteUid: string;
  clienteNombre: string;
  dniCliente?: string;
  caserioCliente?: string;
  cantidad: number;
  nota: string;
  motivoRechazo?: string;
  estado: 'pendiente' | 'confirmada' | 'rechazada' | 'entregada' | 'cancelada';
  createdAt: any;
}

interface MiProducto {
  id: string;
  tiendaUid: string;
  tiendaNombre: string;
  nombre: string;
  descripcion: string;
  precio?: number | null;
  /** null = no controla stock; 0 = Agotado */
  stock?: number | null;
  flash: boolean;
  categoria: string;
  imagenUrl?: string;
  activo: boolean;
  createdAt: any;
}

const SIETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

function enmascararDni(dni?: string): string {
  const limpio = String(dni || '').replace(/\D/g, '');
  if (!limpio) return '';
  if (limpio.length <= 4) return `••••${limpio}`;
  return `••••${limpio.slice(-4)}`;
}

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

function confirmarAccion(titulo: string, mensaje: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${titulo}\n\n${mensaje}`)) {
      onConfirm();
    }
  } else {
    Alert.alert(titulo, mensaje, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

function seleccionarArchivoWeb(): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      resolve(URL.createObjectURL(file));
    };
    input.click();
  });
}

function getLimitePorPlan(plan?: string): number {
  if (plan === 'premium') return 999;
  if (plan === 'oro') return 40;
  if (plan === 'platino') return 25;
  return 12;
}

function getFechaReservaMs(r: Reserva): number {
  if (r.createdAt?.seconds) return Number(r.createdAt.seconds) * 1000;
  return Date.now();
}

type Tab = 'reservas' | 'vitrina';
type SeccionPedidos = 'nuevos' | 'semana' | 'pasados';

export default function ReservasScreen() {
  const user = useAuthStore((s) => s.user) as Usuario | null;
  const router = useRouter();
  const uid = user?.uid || auth.currentUser?.uid;

  const [perfil, setPerfil] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('reservas');
  const [seccionPedidos, setSeccionPedidos] = useState<SeccionPedidos>('nuevos');
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [misProductos, setMisProductos] = useState<MiProducto[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalProducto, setModalProducto] = useState(false);

  const [pNombre, setPNombre] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pPrecio, setPPrecio] = useState('');
  const [pStock, setPStock] = useState('10');
  const [pFotoUri, setPFotoUri] = useState<string | null>(null);
  const [pCategoria, setPCategoria] = useState<string>(CATEGORIA_POR_DEFECTO);
  const { reproducir } = useSoundAlerta();
  // null = aún no llegó la primera carga real (no avisar pedidos que ya existían)
  const pendientesConocidosRef = useRef<Set<string> | null>(null);
  // Chats con mensajes sin leer de clientes (chats_tienda.noLeidosTienda)
  const [chatsSinLeer, setChatsSinLeer] = useState<
    { id: string; clienteUid: string; clienteNombre: string; noLeidos: number; ultimoMensaje?: string }[]
  >([]);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!uid) return;
    const unsub = onSnapshot(doc(db, 'usuarios', uid), (snap) => {
      setPerfil(snap.data() || null);
    });
    return () => unsub();
  }, [uid]);

  const planActual = (perfil?.plan || 'plata') as string;
  const limiteProductos = Number(perfil?.limiteProductos || getLimitePorPlan(planActual));
  const nombreNegocio = perfil?.nombreTienda || perfil?.nombre || user?.nombre || 'Tienda Local';

  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, 'reservas'), where('tiendaUid', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const lista: Reserva[] = [];
        snap.forEach((d) => lista.push({ id: d.id, ...(d.data() as any) }));
        lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));

        // Aviso con sonido/vibración cuando entra un pedido NUEVO (no en la primera carga)
        const pendientesIds = new Set(
          lista.filter((r) => r.estado === 'pendiente').map((r) => r.id)
        );
        const conocidos = pendientesConocidosRef.current;
        if (!snap.metadata.fromCache) {
          if (conocidos) {
            const nuevos = lista.filter(
              (r) => r.estado === 'pendiente' && !conocidos.has(r.id)
            );
            if (nuevos.length > 0) {
              reproducir('solicitud');
              if (Platform.OS !== 'web') {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                  () => {}
                );
              }
              scheduleNotification(
                '🛒 Nuevo pedido',
                `${nuevos[0].clienteNombre || 'Un cliente'} pidió ${nuevos[0].cantidad}x ${
                  nuevos[0].productoNombre
                }`
              );
            }
          }
          pendientesConocidosRef.current = pendientesIds;
        }

        setReservas(lista);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, [uid, reproducir]);

  useEffect(() => {
    if (!uid) return;
    const qChats = query(collection(db, 'chats_tienda'), where('tiendaUid', '==', uid));
    const unsub = onSnapshot(
      qChats,
      (snap) => {
        const lista: typeof chatsSinLeer = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          const n = Number(data.noLeidosTienda || 0);
          if (n > 0) {
            lista.push({
              id: d.id,
              clienteUid: data.clienteUid,
              clienteNombre: data.clienteNombre || 'Cliente',
              noLeidos: n,
              ultimoMensaje: data.ultimoMensaje,
            });
          }
        });
        lista.sort((a, b) => b.noLeidos - a.noLeidos);
        setChatsSinLeer(lista);
      },
      () => setChatsSinLeer([])
    );
    return () => unsub();
  }, [uid]);

  const noLeidosPorCliente: Record<string, number> = {};
  chatsSinLeer.forEach((c) => {
    noLeidosPorCliente[c.clienteUid] = (noLeidosPorCliente[c.clienteUid] ?? 0) + c.noLeidos;
  });
  const totalChatsSinLeer = chatsSinLeer.reduce((a, c) => a + c.noLeidos, 0);

  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, 'productos'), where('tiendaUid', '==', uid));
    const unsub = onSnapshot(q, (snap) => {
      const lista: MiProducto[] = [];
      snap.forEach((d) => lista.push({ id: d.id, ...(d.data() as any) }));
      lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setMisProductos(lista);
    });
    return () => unsub();
  }, [uid]);

  const seleccionarFotoProducto = async () => {
    try {
      if (Platform.OS === 'web') {
        const uriWeb = await seleccionarArchivoWeb();
        if (uriWeb) setPFotoUri(uriWeb);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.45,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setPFotoUri(result.assets[0].uri);
      }
    } catch {
      mostrarAlerta('Error', 'No se pudo abrir la galería.');
    }
  };

  const notificarClienteEstadoPedido = async (
    r: Reserva,
    nuevoEstado: 'confirmada' | 'rechazada' | 'entregada'
  ) => {
    if (!uid || !r.clienteUid) return;
    try {
      let chatId = '';
      const qExist = query(
        collection(db, 'chats_tienda'),
        where('tiendaUid', '==', uid),
        where('clienteUid', '==', r.clienteUid)
      );
      const snap = await getDocs(qExist);
      if (!snap.empty) {
        chatId = snap.docs[0].id;
      } else {
        const chatRef = await addDoc(collection(db, 'chats_tienda'), {
          productoId: r.productoId,
          productoNombre: r.productoNombre,
          tiendaUid: uid,
          tiendaNombre: nombreNegocio,
          clienteUid: r.clienteUid,
          clienteNombre: r.clienteNombre,
          estado: 'activo',
          createdAt: serverTimestamp(),
        });
        chatId = chatRef.id;
      }

      const textoAviso =
        nuevoEstado === 'entregada'
          ? `📦 Pedido entregado: ${r.cantidad}x ${r.productoNombre} de ${nombreNegocio}. ¡Gracias por tu compra!`
          : nuevoEstado === 'confirmada'
            ? `✅ Pedido confirmado: ${r.cantidad}x ${r.productoNombre} en ${nombreNegocio}. Revisa el chat para coordinar recojo o entrega.`
            : `❌ Pedido rechazado: ${r.cantidad}x ${r.productoNombre} no pudo atenderse en ${nombreNegocio}. Escríbenos por aquí si deseas consultar otra opción.`;

      await addDoc(collection(db, 'chats_tienda', chatId, 'mensajes'), {
        senderUid: uid,
        senderNombre: nombreNegocio,
        texto: textoAviso,
        tipo: 'sistema',
        leido: false,
        createdAt: serverTimestamp(),
      });
      // El cliente verá "mensaje nuevo" en Mis Pedidos
      await updateDoc(doc(db, 'chats_tienda', chatId), {
        noLeidosCliente: increment(1),
        ultimoMensaje: textoAviso.slice(0, 80),
        ultimoMensajeEn: serverTimestamp(),
      }).catch(() => {});
    } catch {}
  };

  const cambiarEstadoReserva = async (
    r: Reserva,
    nuevoEstado: 'confirmada' | 'rechazada' | 'entregada'
  ) => {
    try {
      await updateDoc(doc(db, 'reservas', r.id), {
        estado: nuevoEstado,
        actualizadoEn: serverTimestamp(),
      });
      await notificarClienteEstadoPedido(r, nuevoEstado);
      mostrarAlerta(
        nuevoEstado === 'entregada'
          ? 'Pedido Entregado'
          : nuevoEstado === 'confirmada'
            ? 'Pedido Confirmado'
            : 'Pedido Rechazado',
        nuevoEstado === 'entregada'
          ? 'Marcaste el pedido como entregado y se avisó al cliente por el chat.'
          : nuevoEstado === 'confirmada'
            ? 'Confirmaste el pedido y se envió aviso al chat del cliente.'
            : 'Rechazaste el pedido y se envió aviso al chat del cliente.'
      );
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo actualizar el pedido.');
    }
  };

  const abrirChatConCliente = async (r: Reserva) => {
    if (!uid) return;
    try {
      const qExist = query(
        collection(db, 'chats_tienda'),
        where('tiendaUid', '==', uid),
        where('clienteUid', '==', r.clienteUid)
      );
      const snap = await getDocs(qExist);
      if (!snap.empty) {
        router.push(`/chat/tienda/${snap.docs[0].id}` as any);
        return;
      }

      const chatRef = await addDoc(collection(db, 'chats_tienda'), {
        productoId: r.productoId,
        productoNombre: r.productoNombre,
        tiendaUid: uid,
        tiendaNombre: nombreNegocio,
        clienteUid: r.clienteUid,
        clienteNombre: r.clienteNombre,
        estado: 'activo',
        createdAt: serverTimestamp(),
      });
      router.push(`/chat/tienda/${chatRef.id}` as any);
    } catch {
      mostrarAlerta('Error', 'No se pudo abrir el chat con el cliente.');
    }
  };

  const abrirAgregarProducto = () => {
    const activos = misProductos.filter((p) => p.activo !== false);
    if (activos.length >= limiteProductos) {
      mostrarAlerta(
        'Límite alcanzado',
        `Tu plan ${planActual.toUpperCase()} permite hasta ${limiteProductos} productos activos. Mejora tu rango en Perfil o elimina uno antiguo.`
      );
      return;
    }
    setModalProducto(true);
  };

  const guardarProducto = async () => {
    if (!uid) return;
    if (!pNombre.trim()) {
      mostrarAlerta('Faltan datos', 'El nombre del producto es obligatorio.');
      return;
    }

    setGuardando(true);
    try {
      let finalImageUrl: string | null = null;

      if (pFotoUri) {
        finalImageUrl = await subirImagenStorage(
          pFotoUri,
          `productos/${uid}/${Date.now()}.jpg`
        );
      }

      // Función única compartida con Tienda (lib/productos.ts): acepta "3,50" y stock 0
      await publicarProducto(uid, perfil ?? { nombreTienda: nombreNegocio }, {
        nombre: pNombre,
        descripcion: pDesc,
        precioTexto: pPrecio,
        stockTexto: pStock,
        categoria: pCategoria,
        imagenUrl: finalImageUrl,
      });

      mostrarAlerta('Éxito', 'Producto publicado en tu catálogo.');
      setModalProducto(false);
      setPNombre('');
      setPDesc('');
      setPPrecio('');
      setPStock('10');
      setPFotoUri(null);
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo guardar el producto.');
    } finally {
      setGuardando(false);
    }
  };

  const eliminarProducto = (p: MiProducto) => {
    confirmarAccion(
      'Eliminar producto',
      `¿Eliminar "${p.nombre}" de tu vitrina?`,
      async () => {
        try {
          await deleteDoc(doc(db, 'productos', p.id));
        } catch (e: any) {
          mostrarAlerta('Error', e?.message ?? 'No se pudo eliminar.');
        }
      }
    );
  };

  const activos = misProductos.filter((p) => p.activo !== false);
  const ahora = Date.now();
  const pedidosNuevos = reservas.filter((r) => r.estado === 'pendiente');
  const pedidosEstaSemana = reservas.filter(
    (r) => r.estado !== 'pendiente' && ahora - getFechaReservaMs(r) <= SIETE_DIAS_MS
  );
  const pedidosPasados = reservas.filter(
    (r) => r.estado !== 'pendiente' && ahora - getFechaReservaMs(r) > SIETE_DIAS_MS
  );

  const reservasVisibles =
    seccionPedidos === 'nuevos'
      ? pedidosNuevos
      : seccionPedidos === 'semana'
        ? pedidosEstaSemana
        : pedidosPasados;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: '#f9fafb',
        ...(Platform.OS === 'web' ? ({ height: '100dvh' } as any) : {}),
      }}
    >
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: Platform.OS === 'web' ? 16 : 56,
          paddingBottom: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <Pressable onPress={() => router.replace('/(tabs)/tienda' as any)}>
            <ArrowLeft color="#111827" size={24} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: '#111827' }}>
              Bandeja de Pedidos
            </Text>
            <Text style={{ fontSize: 12, color: '#6b7280' }}>{nombreNegocio}</Text>
          </View>
        </View>

        {uid ? (
          <Pressable
            onPress={() =>
              compartirEnlaceTienda(uid, nombreNegocio)
                .then((r) => {
                  if (r === 'copiado') {
                    mostrarAlerta('Enlace copiado', 'Pégalo donde quieras para que vean tu catálogo.');
                  }
                })
                .catch(() => mostrarAlerta('Error', 'No se pudo compartir el enlace.'))
            }
            style={{
              backgroundColor: '#059669',
              paddingVertical: 10,
              borderRadius: 12,
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
              🔗 Compartir enlace de mi tienda
            </Text>
          </Pressable>
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            backgroundColor: '#e5e7eb',
            borderRadius: 14,
            padding: 4,
          }}
        >
          <Pressable
            onPress={() => setTab('reservas')}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 10,
              alignItems: 'center',
              backgroundColor: tab === 'reservas' ? '#fff' : 'transparent',
            }}
          >
            <Text
              style={{
                fontWeight: '800',
                fontSize: 12,
                color: tab === 'reservas' ? '#059669' : '#6b7280',
              }}
            >
              📋 Pedidos ({pedidosNuevos.length}){totalChatsSinLeer > 0 ? ` · 💬 ${totalChatsSinLeer}` : ''}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setTab('vitrina')}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 10,
              alignItems: 'center',
              backgroundColor: tab === 'vitrina' ? '#fff' : 'transparent',
            }}
          >
            <Text
              style={{
                fontWeight: '800',
                fontSize: 12,
                color: tab === 'vitrina' ? '#059669' : '#6b7280',
              }}
            >
              🏪 Mi Vitrina ({activos.length})
            </Text>
          </Pressable>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color="#059669" style={{ marginTop: 40 }} />
      ) : tab === 'reservas' ? (
        <FlatList
          data={reservasVisibles}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}
          ListHeaderComponent={
            <View>
              {totalChatsSinLeer > 0 && (
                <View style={styles.cajaSinLeer}>
                  <Text style={styles.cajaSinLeerTitulo}>
                    💬 Tienes {totalChatsSinLeer} mensaje{totalChatsSinLeer === 1 ? '' : 's'} sin leer
                  </Text>
                  {chatsSinLeer.slice(0, 5).map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => router.push(`/chat/tienda/${c.id}` as any)}
                      style={styles.filaSinLeer}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontWeight: '800', color: '#111827', fontSize: 13 }}>
                          {c.clienteNombre}
                        </Text>
                        {c.ultimoMensaje ? (
                          <Text style={{ color: '#6b7280', fontSize: 12 }} numberOfLines={1}>
                            {c.ultimoMensaje}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.badgeRojo}>
                        <Text style={styles.badgeRojoTxt}>{c.noLeidos}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            {/* 💬 Cuántos vecinos te contactaron por WhatsApp (o cómo activarlo) */}
            <ContactosTienda perfil={perfil ? { ...perfil, rol: perfil.rol || 'tienda' } : null} uid={uid} />
            {/* 🛡️ Yape falso: la estafa más común contra tiendas */}
            <View style={styles.avisoYape}>
              <Text style={styles.avisoYapeTxt}>
                📲 Antes de entregar, revisa en TU app de Yape que el dinero llegó. Una captura de pantalla
                se puede falsificar. Si te mandan una captura falsa, repórtalo con ⚑ en el chat.
              </Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 12 }}
            >
              <Pressable
                onPress={() => setSeccionPedidos('nuevos')}
                style={[
                  styles.seccionChip,
                  seccionPedidos === 'nuevos' && styles.seccionChipActivo,
                ]}
              >
                <Text
                  style={[
                    styles.seccionChipText,
                    seccionPedidos === 'nuevos' && { color: '#fff' },
                  ]}
                >
                  {pedidosNuevos.length > 0 ? '🔴 ' : ''}Nuevos ({pedidosNuevos.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSeccionPedidos('semana')}
                style={[
                  styles.seccionChip,
                  seccionPedidos === 'semana' && styles.seccionChipActivo,
                ]}
              >
                <Text
                  style={[
                    styles.seccionChipText,
                    seccionPedidos === 'semana' && { color: '#fff' },
                  ]}
                >
                  Esta semana ({pedidosEstaSemana.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSeccionPedidos('pasados')}
                style={[
                  styles.seccionChip,
                  seccionPedidos === 'pasados' && styles.seccionChipActivo,
                ]}
              >
                <Text
                  style={[
                    styles.seccionChipText,
                    seccionPedidos === 'pasados' && { color: '#fff' },
                  ]}
                >
                  Semana pasada / Historial ({pedidosPasados.length})
                </Text>
              </Pressable>
            </ScrollView>
            </View>
          }
          ListEmptyComponent={
            <View style={{ alignItems: 'center', marginTop: 40 }}>
              <Package color="#d1d5db" size={40} />
              <Text style={{ color: '#9ca3af', marginTop: 12 }}>
                No hay pedidos en esta sección.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const totalSoles =
              item.precioUnitario && item.precioUnitario > 0
                ? item.precioUnitario * Number(item.cantidad || 1)
                : null;
            const dniOculto = enmascararDni(item.dniCliente);

            return (
              <View
                style={{
                  backgroundColor: '#fff',
                  borderRadius: 18,
                  padding: 16,
                  marginBottom: 12,
                  borderWidth: 1,
                  borderColor: item.estado === 'pendiente' ? '#a7f3d0' : '#e5e7eb',
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    marginBottom: 8,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontWeight: '800', color: '#111827', fontSize: 16 }}>
                      {item.cantidad}x {item.productoNombre}
                    </Text>
                    <Text style={{ color: '#374151', fontSize: 13, fontWeight: '700', marginTop: 2 }}>
                      Cliente: {item.clienteNombre}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    {totalSoles !== null ? (
                      <Text style={{ fontSize: 18, fontWeight: '900', color: '#059669' }}>
                        S/ {totalSoles.toFixed(2)}
                      </Text>
                    ) : (
                      <Text style={{ fontSize: 15, fontWeight: '800', color: '#d97706' }}>
                        A coordinar
                      </Text>
                    )}

                    {item.estado === 'pendiente' && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 }}>
                        <Clock color="#f59e0b" size={12} />
                        <Text style={{ color: '#d97706', fontSize: 11, fontWeight: '700' }}>
                          Pendiente
                        </Text>
                      </View>
                    )}
                    {item.estado === 'confirmada' && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 }}>
                        <CheckCircle2 color="#059669" size={12} />
                        <Text style={{ color: '#059669', fontSize: 11, fontWeight: '700' }}>
                          Confirmado
                        </Text>
                      </View>
                    )}
                    {item.estado === 'rechazada' && (
                      <Text style={{ color: '#dc2626', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                        Rechazado
                      </Text>
                    )}
                    {item.estado === 'entregada' && (
                      <Text style={{ color: '#059669', fontSize: 11, fontWeight: '800', marginTop: 2 }}>
                        📦 Entregado
                      </Text>
                    )}
                    {item.estado === 'cancelada' && (
                      <Text style={{ color: '#dc2626', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                        Cancelado por el cliente
                      </Text>
                    )}
                  </View>
                </View>

                <View
                  style={{
                    backgroundColor: '#f3f4f6',
                    borderRadius: 10,
                    padding: 10,
                    marginBottom: 10,
                    gap: 4,
                  }}
                >
                  {dniOculto ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <ShieldCheck color="#059669" size={14} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827' }}>
                        DNI protegido: {dniOculto}
                      </Text>
                    </View>
                  ) : null}
                  {item.caserioCliente ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <MapPin color="#0284c7" size={14} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151' }}>
                        Sector / Entrega: {item.caserioCliente}
                      </Text>
                    </View>
                  ) : null}
                  {item.nota ? (
                    <Text style={{ color: '#4b5563', fontSize: 12, marginTop: 2 }}>
                      📝 Nota: {item.nota}
                    </Text>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {item.estado === 'pendiente' && (
                    <>
                      <Pressable
                        onPress={() => cambiarEstadoReserva(item, 'confirmada')}
                        style={{
                          flex: 2,
                          backgroundColor: '#059669',
                          paddingVertical: 11,
                          borderRadius: 12,
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                          ✓ Confirmar pedido
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => cambiarEstadoReserva(item, 'rechazada')}
                        style={{
                          flex: 1,
                          backgroundColor: '#fee2e2',
                          paddingVertical: 11,
                          borderRadius: 12,
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>
                          Rechazar
                        </Text>
                      </Pressable>
                    </>
                  )}

                  {item.estado === 'confirmada' && (
                    <Pressable
                      onPress={() => cambiarEstadoReserva(item, 'entregada')}
                      style={{
                        flex: 2,
                        backgroundColor: '#059669',
                        paddingVertical: 11,
                        borderRadius: 12,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                        📦 Marcar entregado
                      </Text>
                    </Pressable>
                  )}

                  <Pressable
                    onPress={() => abrirChatConCliente(item)}
                    style={{
                      backgroundColor: noLeidosPorCliente[item.clienteUid] ? '#dc2626' : '#e0f2fe',
                      paddingHorizontal: 14,
                      paddingVertical: 11,
                      borderRadius: 12,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                    }}
                  >
                    <MessageCircle
                      color={noLeidosPorCliente[item.clienteUid] ? '#fff' : '#0284c7'}
                      size={16}
                    />
                    <Text
                      style={{
                        color: noLeidosPorCliente[item.clienteUid] ? '#fff' : '#0284c7',
                        fontWeight: '800',
                        fontSize: 12,
                      }}
                    >
                      {noLeidosPorCliente[item.clienteUid]
                        ? `Chat (${noLeidosPorCliente[item.clienteUid]})`
                        : 'Chat'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      ) : (
        <FlatList
          data={misProductos}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}
          ListHeaderComponent={
            <View style={{ marginBottom: 16 }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 12,
                }}
              >
                <View>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: '#111827' }}>
                    Mi Vitrina ({planActual.toUpperCase()})
                  </Text>
                  <Text style={{ color: '#6b7280', fontSize: 13 }}>
                    {activos.length} / {limiteProductos >= 999 ? 'Ilimitados' : limiteProductos}{' '}
                    productos
                  </Text>
                </View>
                <Pressable
                  onPress={abrirAgregarProducto}
                  style={{
                    backgroundColor: '#059669',
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Plus color="#fff" size={18} />
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>Agregar</Text>
                </Pressable>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={{ alignItems: 'center', marginTop: 40 }}>
              <Store color="#d1d5db" size={40} />
              <Text style={{ color: '#9ca3af', marginTop: 12 }}>
                Tu vitrina está vacía. Agrega tu primer producto.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View
              style={{
                backgroundColor: '#fff',
                borderRadius: 18,
                padding: 14,
                marginBottom: 12,
                flexDirection: 'row',
                gap: 12,
                borderWidth: 1,
                borderColor: '#f3f4f6',
              }}
            >
              {item.imagenUrl ? (
                <Image
                  source={{ uri: item.imagenUrl }}
                  style={{ width: 64, height: 64, borderRadius: 14 }}
                  resizeMode="cover"
                />
              ) : (
                <View
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 14,
                    backgroundColor: '#f3f4f6',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Package color="#9ca3af" size={26} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text
                    style={{ fontWeight: '700', color: '#111827', fontSize: 15, flex: 1 }}
                    numberOfLines={1}
                  >
                    {item.nombre}
                  </Text>
                  {item.flash && (
                    <View
                      style={{
                        backgroundColor: '#fef3c7',
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 8,
                      }}
                    >
                      <Text style={{ color: '#d97706', fontWeight: '700', fontSize: 10 }}>
                        FLASH
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={{ color: '#6b7280', fontSize: 12 }}>
                  {normalizarCategoria(item.categoria)}
                  {textoStock(item.stock) ? ` · ${textoStock(item.stock)}` : ''}
                </Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: '#059669', marginTop: 4 }}>
                  {textoPrecio(item.precio)}
                </Text>
              </View>
              <Pressable
                onPress={() => eliminarProducto(item)}
                style={{
                  alignSelf: 'center',
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: '#fef2f2',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Trash2 color="#ef4444" size={18} />
              </Pressable>
            </View>
          )}
        />
      )}

      {/* Modal agregar producto */}
      <Modal
        visible={modalProducto}
        transparent
        animationType="slide"
        onRequestClose={() => setModalProducto(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'web' ? undefined : 'padding'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' }}
        >
          <ScrollView
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              maxHeight: '90%',
            }}
            contentContainerStyle={{ padding: 24, paddingBottom: 40 }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 16,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                Agregar producto
              </Text>
              <Pressable onPress={() => setModalProducto(false)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <Text style={styles.label}>Foto real del producto (opcional)</Text>
            <Pressable
              onPress={seleccionarFotoProducto}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: '#f9fafb',
                borderRadius: 14,
                padding: 14,
                borderWidth: 1,
                borderColor: '#e5e7eb',
                marginTop: 6,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  backgroundColor: pFotoUri ? '#d1fae5' : '#f3f4f6',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                {pFotoUri ? (
                  <CheckCircle2 color="#059669" size={22} />
                ) : (
                  <Upload color="#6b7280" size={22} />
                )}
              </View>
              <Text style={{ flex: 1, color: '#374151', fontSize: 14 }}>
                {pFotoUri ? 'Foto seleccionada ✓' : 'Toca para elegir de tu galería'}
              </Text>
            </Pressable>

            {pFotoUri && (
              <View style={{ alignItems: 'center', marginTop: 12 }}>
                <Image
                  source={{ uri: pFotoUri }}
                  style={{ width: 90, height: 90, borderRadius: 14 }}
                  resizeMode="cover"
                />
              </View>
            )}

            <Text style={styles.label}>Nombre del producto</Text>
            <TextInput
              value={pNombre}
              onChangeText={setPNombre}
              placeholder="Ej: 1/2 Pollo a la Brasa / Arroz 5kg"
              style={styles.input}
            />

            <Text style={styles.label}>Descripción corta</Text>
            <TextInput
              value={pDesc}
              onChangeText={setPDesc}
              placeholder="Detalles, porción o marca..."
              multiline
              style={[styles.input, { minHeight: 50, textAlignVertical: 'top' }]}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Precio (S/)</Text>
                <TextInput
                  value={pPrecio}
                  onChangeText={setPPrecio}
                  placeholder="Ej: 3,50"
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Stock (0 = Agotado)</Text>
                <TextInput
                  value={pStock}
                  onChangeText={setPStock}
                  placeholder="Vacío = no controlo"
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.label}>Categoría</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
              {CATEGORIAS_PRODUCTO.map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => setPCategoria(cat)}
                  style={{
                    backgroundColor: pCategoria === cat ? '#059669' : '#fff',
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 20,
                    marginRight: 8,
                    borderWidth: 1,
                    borderColor: pCategoria === cat ? '#059669' : '#e5e7eb',
                  }}
                >
                  <Text
                    style={{
                      fontWeight: '700',
                      fontSize: 13,
                      color: pCategoria === cat ? '#fff' : '#6b7280',
                    }}
                  >
                    {cat}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Pressable
              onPress={guardarProducto}
              disabled={guardando}
              style={{
                backgroundColor: guardando ? '#a7f3d0' : '#059669',
                paddingVertical: 16,
                borderRadius: 16,
                alignItems: 'center',
                marginTop: 18,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                {guardando ? 'Publicando...' : 'Publicar producto'}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  avisoYape: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  avisoYapeTxt: { fontSize: 12, color: '#92400e', fontWeight: '700', lineHeight: 17 },
  cajaSinLeer: {
    backgroundColor: '#fef2f2',
    borderWidth: 1.5,
    borderColor: '#fca5a5',
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  cajaSinLeerTitulo: { fontSize: 14, fontWeight: '900', color: '#991b1b' },
  filaSinLeer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  badgeRojo: {
    backgroundColor: '#dc2626',
    borderRadius: 12,
    minWidth: 24,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: 'center',
  },
  badgeRojoTxt: { color: '#fff', fontWeight: '900', fontSize: 12 },
  label: { fontSize: 14, fontWeight: '600', color: '#374151', marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: '#f9fafb',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    color: '#111827',
  },
  seccionChip: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  seccionChipActivo: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  seccionChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
  },
});