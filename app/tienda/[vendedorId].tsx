import { useEffect, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  FlatList,
  Image,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import {
  ArrowLeft,
  Store,
  Package,
  MessageCircle,
  MapPin,
  ShieldCheck,
} from '@/components/iconos';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  addDoc,
  serverTimestamp,
  getDocs,
} from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Usuario } from '@/types';
import {
  compartirEnlaceTienda,
  estaAgotado,
  textoPrecio,
  textoStock,
} from '@/lib/productos';
import { pedirMotivoYReportar } from '@/lib/reportes';
import { SelloConfianza } from '@/components/SelloConfianza';
import { guardarRutaRetorno } from '@/lib/navegacion';
import { imagenLigera } from '@/lib/conexion';
import { abrirWhatsApp, celularDePerfil, mensajeWhatsappTienda, registrarContacto, tiendaTieneWhatsappDirecto } from '@/lib/contacto';
import { useWhatsappNegocio, whatsappNegocio } from '@/lib/contactoPrivado';

function mostrarAviso(titulo: string, mensaje: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(`${titulo}: ${mensaje}`);
  else Alert.alert(titulo, mensaje);
}
import { marcarPasoEmbudo } from '@/lib/embudo';

interface Producto {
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
  createdAt: any;
}

interface InfoTienda {
  nombreTienda?: string;
  categoriaTienda?: string;
  direccionTienda?: string;
  referenciaTienda?: string;
  tiendaAbierta?: boolean;
  plan?: string;
  nombre?: string;
  estadoVerificacion?: string;
}

const tienePrecio = (p: Producto) => p.precio != null && p.precio > 0;

function getBadgePlan(plan?: string) {
  const p = (plan || 'plata').toLowerCase();
  if (p === 'premium') return '💎 Tienda Premium';
  if (p === 'oro') return '🥇 Tienda Oro';
  if (p === 'platino') return '💠 Verificada';
  return '🥈 Comercio Local';
}

export default function StoreProfileScreen() {
  const { vendedorId } = useLocalSearchParams<{ vendedorId: string }>();
  const router = useRouter();
  const user = useAuthStore((s) => s.user) as Usuario | null;
  const uid = user?.uid || auth.currentUser?.uid;

  const [productos, setProductos] = useState<Producto[]>([]);
  const [info, setInfo] = useState<InfoTienda | null>(null);
  // 🔒 WhatsApp de negocio (privado): se precarga solo si la tienda tiene el beneficio activo
  const numeroNegocio = useWhatsappNegocio(
    typeof vendedorId === 'string' ? vendedorId : null,
    Boolean(info && tiendaTieneWhatsappDirecto(info))
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!vendedorId) return;

    const unsubProd = onSnapshot(
      query(
        collection(db, 'productos'),
        where('tiendaUid', '==', vendedorId),
        where('activo', '!=', false)
      ),
      (snap) => {
        const lista: Producto[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          if (data.nombre) lista.push({ id: d.id, ...data });
        });
        lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setProductos(lista);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubInfo = onSnapshot(doc(db, 'usuarios', vendedorId), (snap) => {
      if (snap.exists()) setInfo(snap.data() as InfoTienda);
    });

    return () => {
      unsubProd();
      unsubInfo();
    };
  }, [vendedorId]);

  const localAbierto = info?.tiendaAbierta !== false;

  const contactarTienda = async (productoNombre?: string) => {
    if (!uid || !vendedorId || uid === vendedorId) return;

    try {
      const qExist = query(
        collection(db, 'chats_tienda'),
        where('tiendaUid', '==', vendedorId),
        where('clienteUid', '==', uid)
      );
      const snap = await getDocs(qExist);
      if (!snap.empty) {
        router.push(`/chat/tienda/${snap.docs[0].id}` as any);
        return;
      }
      const chatRef = await addDoc(collection(db, 'chats_tienda'), {
        productoNombre: productoNombre || 'Consulta general',
        tiendaUid: vendedorId,
        tiendaNombre: info?.nombreTienda ?? info?.nombre ?? 'Tienda',
        clienteUid: uid,
        clienteNombre: user?.nombre ?? 'Cliente',
        estado: 'activo',
        createdAt: serverTimestamp(),
      });
      router.push(`/chat/tienda/${chatRef.id}` as any);
    } catch {
      Alert.alert('Error', 'No se pudo abrir el chat con la tienda.');
    }
  };

  const renderCard = ({ item }: { item: Producto }) => (
    <View style={[styles.gridCard, !localAbierto && { opacity: 0.72, backgroundColor: '#f3f4f6' }]}>
      {item.imagenUrl ? (
        <Image source={{ uri: imagenLigera(item.imagenUrl, 400) }} style={styles.cardImg} resizeMode="cover" />
      ) : (
        <View style={styles.cardImgPlaceholder}>
          <Package color="#9ca3af" size={26} />
        </View>
      )}
      <Text style={styles.cardNombre} numberOfLines={2}>{item.nombre}</Text>
      {item.descripcion ? (
        <Text style={styles.cardDesc} numberOfLines={2}>{item.descripcion}</Text>
      ) : null}
      <View style={styles.cardPrecioRow}>
        {tienePrecio(item) ? (
          <Text style={styles.cardPrecio}>{textoPrecio(item.precio)}</Text>
        ) : (
          <Text style={styles.cardConsultar}>Consultar</Text>
        )}
        {textoStock(item.stock) ? (
          <Text
            style={[
              styles.cardStock,
              estaAgotado(item.stock) && { color: '#dc2626', fontWeight: '800' },
            ]}
          >
            {textoStock(item.stock)}
          </Text>
        ) : null}
      </View>

      {uid && uid !== vendedorId && (
        <Pressable
          onPress={() => contactarTienda(item.nombre)}
          style={[
            styles.btnPedirCard,
            (!localAbierto || estaAgotado(item.stock)) && { backgroundColor: '#9ca3af' },
          ]}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>
            {estaAgotado(item.stock)
              ? 'Agotado · Consultar'
              : localAbierto
                ? 'Consultar / Pedir'
                : 'Local Cerrado'}
          </Text>
        </Pressable>
      )}

      {uid !== vendedorId && (
        <Pressable
          onPress={() =>
            pedirMotivoYReportar({
              tipo: 'producto',
              referenciaId: item.id,
              acusadoUid: item.tiendaUid,
              acusadoNombre: item.tiendaNombre,
              resumen: item.nombre,
              reportanteUid: uid,
              reportanteNombre: user?.nombre,
            })
          }
          hitSlop={6}
          style={{ alignSelf: 'flex-end', marginTop: 4 }}
        >
          <Text style={{ fontSize: 10, color: '#9ca3af', fontWeight: '700' }}>⚑ Reportar</Text>
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#f9fafb' }}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <ArrowLeft color="#111827" size={24} />
        </Pressable>
        <Text style={styles.headerTitle}>Perfil de Tienda</Text>
      </View>

      <FlatList
        data={productos}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={{ justifyContent: 'space-between' }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 100, paddingTop: 14 }}
        ListHeaderComponent={
          <View style={styles.profileCard}>
            <View style={styles.avatar}>
              <Store color="#059669" size={32} />
            </View>

            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
              <View
                style={{
                  backgroundColor: localAbierto ? '#d1fae5' : '#fee2e2',
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 8,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: localAbierto ? '#065f46' : '#991b1b',
                  }}
                >
                  {localAbierto ? '🟢 ABIERTO AHORA' : '🔴 CERRADO'}
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: '#fef3c7',
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 8,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#92400e' }}>
                  {getBadgePlan(info?.plan)}
                </Text>
              </View>
            </View>

            <Text style={styles.nombreTienda}>
              {info?.nombreTienda ?? info?.nombre ?? 'Tienda'}
            </Text>

            {info?.referenciaTienda || info?.direccionTienda ? (
              <View style={styles.infoRow}>
                <MapPin color="#059669" size={15} />
                <Text style={styles.infoText}>
                  {info.referenciaTienda || info.direccionTienda}
                </Text>
              </View>
            ) : null}

            {/* Escudo anti-estafas: verificado por el Admin o aviso de pago contra entrega */}
            <View style={{ marginTop: 10 }}>
              <SelloConfianza perfil={info} />
            </View>

            <View style={styles.infoRow}>
              <ShieldCheck color="#059669" size={15} />
              <Text style={{ color: '#065f46', fontSize: 12, fontWeight: '700' }}>
                Coordina por el chat de TamboRuta y paga al recibir
              </Text>
            </View>

            <Text style={styles.productosCount}>
              {productos.length} producto{productos.length === 1 ? '' : 's'} en catálogo
            </Text>

            {/* 💬 WhatsApp directo: solo tiendas verificadas con plan Plata u Oro vigente */}
            {uid !== vendedorId && info && tiendaTieneWhatsappDirecto(info) && (
              <Pressable
                onPress={async () => {
                  if (!vendedorId) return;
                  const numero = numeroNegocio || celularDePerfil(info) || (await whatsappNegocio(vendedorId));
                  if (!numero) {
                    mostrarAviso('WhatsApp no disponible', 'Esta tienda aún no activó su WhatsApp. Usa el chat de TamboRuta.');
                    return;
                  }
                  registrarContacto('whatsapp_tienda', vendedorId);
                  abrirWhatsApp(numero, mensajeWhatsappTienda(info.nombreTienda || info.nombre || 'tienda'));
                }}
                style={[styles.btnContactar, { backgroundColor: '#16a34a' }]}
              >
                <Text style={styles.btnContactarTxt}>💬 WhatsApp directo</Text>
              </Pressable>
            )}

            {uid && uid !== vendedorId && (
              <Pressable onPress={() => contactarTienda()} style={styles.btnContactar}>
                <MessageCircle color="#fff" size={18} />
                <Text style={styles.btnContactarTxt}>Chatear con la tienda</Text>
              </Pressable>
            )}

            {/* Llegó por un enlace compartido sin cuenta: invitar a entrar para pedir */}
            {!uid && (
              <Pressable
                onPress={() => {
                  // Después de entrar, vuelve a esta misma tienda (enlace compartido)
                  if (vendedorId) guardarRutaRetorno(`/tienda/${vendedorId}`);
                  marcarPasoEmbudo('muro');
                  router.push('/(auth)/login' as any);
                }}
                style={styles.btnContactar}
              >
                <MessageCircle color="#fff" size={18} />
                <Text style={styles.btnContactarTxt}>Entrar para pedir o chatear</Text>
              </Pressable>
            )}

            {uid && uid === vendedorId && vendedorId && (
              <Pressable
                onPress={() =>
                  compartirEnlaceTienda(vendedorId, info?.nombreTienda || info?.nombre || 'Mi tienda')
                    .then((r) => {
                      if (r === 'copiado') {
                        Alert.alert('Enlace copiado', 'Pégalo donde quieras para que vean tu catálogo.');
                      }
                    })
                    .catch(() => Alert.alert('Error', 'No se pudo compartir el enlace.'))
                }
                style={[styles.btnContactar, { backgroundColor: '#059669' }]}
              >
                <Text style={styles.btnContactarTxt}>🔗 Compartir enlace de mi tienda</Text>
              </Pressable>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color="#059669" style={{ marginTop: 40 }} />
          ) : (
            <View style={{ alignItems: 'center', marginTop: 40 }}>
              <Package color="#d1d5db" size={40} />
              <Text style={{ color: '#9ca3af', marginTop: 12 }}>
                Esta tienda aún no tiene productos.
              </Text>
            </View>
          )
        }
        renderItem={renderCard}
      />
    </View>
  );
}

const styles = {
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 14,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderColor: '#f3f4f6',
  } as any,
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
  } as any,
  profileCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 22,
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  } as any,
  avatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#d1fae5',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  } as any,
  nombreTienda: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
  } as any,
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  } as any,
  infoText: {
    color: '#4b5563',
    fontSize: 13,
    fontWeight: '600',
  } as any,
  productosCount: {
    color: '#059669',
    fontWeight: '700',
    fontSize: 13,
    marginTop: 12,
  } as any,
  btnContactar: {
    flexDirection: 'row',
    backgroundColor: '#059669',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 14,
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  } as any,
  btnContactarTxt: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  } as any,
  gridCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: '#f3f4f6',
  } as any,
  cardImg: {
    width: '100%',
    height: 90,
    borderRadius: 12,
    marginBottom: 8,
  } as any,
  cardImgPlaceholder: {
    width: '100%',
    height: 90,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  } as any,
  cardNombre: {
    fontWeight: '700',
    color: '#111827',
    fontSize: 14,
    minHeight: 36,
  } as any,
  cardDesc: {
    color: '#6b7280',
    fontSize: 12,
    marginTop: 2,
  } as any,
  cardPrecioRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  } as any,
  cardPrecio: {
    fontSize: 17,
    fontWeight: '800',
    color: '#059669',
  } as any,
  cardConsultar: {
    fontSize: 14,
    fontWeight: '700',
    color: '#d97706',
  } as any,
  cardStock: {
    color: '#9ca3af',
    fontSize: 11,
  } as any,
  btnPedirCard: {
    marginTop: 8,
    backgroundColor: '#059669',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  } as any,
};