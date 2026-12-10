import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  StyleSheet,
  Modal,
  Image,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  doc,
  collection,
  query,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import * as ImagePicker from 'expo-image-picker';
import {
  ArrowLeft,
  Send,
  Mic,
  Check,
  CheckCheck,
  Camera,
  X,
  MessageSquare,
  MapPin,
  AlertTriangle,
  Play,
  Pause,
  Trash2,
} from 'lucide-react-native';
import { db } from '@/lib/firebase';
import { subirImagenStorage } from '@/lib/storage';
import { useAuthStore } from '@/store/useAuthStore';
import { useAudio } from '@/hooks/useAudio';
import type { Usuario, Coordenada, Mensaje } from '@/types';
import { MapaViaje } from '@/components/MapaZona';
import { estaBloqueado, revisarMensajeChat, textoBloqueo } from '@/lib/confianza';

export type ChatTipo = 'mural' | 'tienda' | 'viaje';

interface ChatConversacionProps {
  chatId: string;
  chatCollection: 'chats_mural' | 'chats_tienda' | 'chats';
  tipo: ChatTipo;
  titulo: string;
  subtitulo: string;
  origen?: Coordenada | null;
  destino?: Coordenada | null;
  mostrarMapa?: boolean;
  /** Contenido fijo bajo el encabezado (banner de seguridad, sello de confianza) */
  bannerSuperior?: ReactNode;
  /** Respuestas rápidas que se ENVÍAN en 1 toque (si no se pasan, solo rellenan el texto) */
  respuestasRapidas?: string[];
  /** Bloquea enlaces, celulares y apps externas en los mensajes de texto */
  filtrarContactoExterno?: boolean;
  /** Muestra el botón "⚑ Reportar problema / estafa" en el encabezado */
  onReportar?: () => void;
  /** Campos del documento del chat que cuentan mensajes sin leer de cada lado */
  contadores?: { propio: string; otro: string };
}

const ZONA_DEFAULT = {
  latitude: -5.059,
  longitude: -80.35,
  latitudeDelta: 0.02,
  longitudeDelta: 0.02,
};

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

export function ChatConversacion({
  chatId,
  chatCollection,
  tipo,
  titulo,
  subtitulo,
  origen,
  destino,
  mostrarMapa = true,
  bannerSuperior,
  respuestasRapidas,
  filtrarContactoExterno = false,
  onReportar,
  contadores,
}: ChatConversacionProps) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user) as Usuario | null;

  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState('');
  const [loading, setLoading] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [enviandoImagen, setEnviandoImagen] = useState(false);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [pestaActiva, setPestanaActiva] = useState<'mensajes' | 'mapa'>('mensajes');
  const [modalImagen, setModalImagen] = useState<string | null>(null);

  const flatListRef = useRef<FlatList<Mensaje>>(null);
  const mountedRef = useRef(true);
  const contadorPropio = contadores?.propio;
  const contadorReiniciadoRef = useRef(false);
  const contadorOtro = contadores?.otro;

  // Al recibir un mensaje: suma 1 al contador "sin leer" del otro lado
  const avisarMensajeNuevo = useCallback(
    (resumen: string) => {
      if (!contadorOtro || !chatId) return;
      updateDoc(doc(db, chatCollection, chatId), {
        [contadorOtro]: increment(1),
        ultimoMensaje: resumen.slice(0, 80),
        ultimoMensajeEn: serverTimestamp(),
      }).catch(() => {});
    },
    [contadorOtro, chatId, chatCollection]
  );

  const audio = useAudio();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      audio.limpiarRecursos();
    };
  }, []);

  useEffect(() => {
    if (!chatId || !user) return;

    const q = query(
      collection(db, chatCollection, chatId, 'mensajes'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      async (snap) => {
        if (!mountedRef.current) return;
        const lista: Mensaje[] = [];
        const updates: Promise<void>[] = [];

        snap.forEach((d) => {
          const data = d.data() as any;
          lista.push({ id: d.id, ...data } as Mensaje);

          if (data.senderUid !== user.uid && !data.leido) {
            updates.push(
              updateDoc(doc(db, chatCollection, chatId, 'mensajes', d.id), {
                leido: true,
              }).catch(() => {})
            );
          }
        });

        await Promise.all(updates);
        if (contadorPropio && (updates.length > 0 || !contadorReiniciadoRef.current)) {
          contadorReiniciadoRef.current = true;
          // Abrir el chat = mensajes leídos: el contador propio vuelve a 0
          updateDoc(doc(db, chatCollection, chatId), { [contadorPropio]: 0 }).catch(() => {});
        }
        if (!mountedRef.current) return;
        setMensajes(lista);
        setLoading(false);
      },
      () => {
        if (!mountedRef.current) return;
        setErrorCarga('No se pudieron cargar los mensajes.');
        setLoading(false);
      }
    );
    return unsub;
  }, [chatId, user, chatCollection, contadorPropio]);

  const enviarMensaje = useCallback(
    async (customTexto?: string, tipoMsg: 'texto' | 'audio' | 'imagen' = 'texto', audioUrl?: string) => {
      const mensajeFinal = customTexto || texto;
      if (!user || (!mensajeFinal.trim() && tipoMsg === 'texto') || !chatId || enviando) return;

      if (estaBloqueado(user as any)) {
        mostrarAlerta(
          'Cuenta suspendida',
          `No puedes enviar mensajes ${textoBloqueo(user as any)}. Si crees que es un error, escribe a Soporte.`
        );
        return;
      }
      if (filtrarContactoExterno && tipoMsg === 'texto') {
        const revision = revisarMensajeChat(mensajeFinal);
        if (!revision.valido) {
          mostrarAlerta('Mensaje bloqueado por seguridad', revision.razon);
          return;
        }
      }

      if (tipoMsg === 'texto' && !customTexto) setTexto('');
      setEnviando(true);
      try {
        const payload: Record<string, any> = {
          senderUid: user.uid,
          senderNombre: user.nombre,
          texto: tipoMsg === 'audio' ? '🎤 [Nota de voz]' : mensajeFinal.trim(),
          tipo: tipoMsg,
          leido: false,
          createdAt: serverTimestamp(),
        };
        if (tipoMsg === 'audio' && audioUrl) {
          payload.audioUrl = audioUrl;
        }
        await addDoc(collection(db, chatCollection, chatId, 'mensajes'), payload);
        avisarMensajeNuevo(tipoMsg === 'audio' ? '🎤 Nota de voz' : mensajeFinal.trim());
      } catch {
        if (mountedRef.current) {
          mostrarAlerta('Error', 'No se pudo enviar el mensaje. Revisa tu conexión.');
        }
      } finally {
        if (mountedRef.current) setEnviando(false);
      }
    },
    [user, chatId, enviando, texto, chatCollection, filtrarContactoExterno, avisarMensajeNuevo]
  );

  const enviarImagen = async () => {
    if (!user || !chatId || enviandoImagen) return;
    if (estaBloqueado(user as any)) {
      mostrarAlerta('Cuenta suspendida', `No puedes enviar mensajes ${textoBloqueo(user as any)}.`);
      return;
    }
    setEnviandoImagen(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.3,
      });

      if (result.canceled || !result.assets[0].uri) {
        setEnviandoImagen(false);
        return;
      }

      const imageUrl = await subirImagenStorage(
        result.assets[0].uri,
        `${chatCollection}/${chatId}/${Date.now()}.jpg`
      );

      await addDoc(collection(db, chatCollection, chatId, 'mensajes'), {
        senderUid: user.uid,
        senderNombre: user.nombre,
        texto: '📷 [Imagen]',
        tipo: 'imagen',
        imageUrl,
        leido: false,
        createdAt: serverTimestamp(),
      });
      avisarMensajeNuevo('📷 Foto');
    } catch (e: any) {
      if (mountedRef.current) {
        mostrarAlerta('Error', e?.message ?? 'No se pudo subir la imagen.');
      }
    } finally {
      if (mountedRef.current) setEnviandoImagen(false);
    }
  };

  const manejarMic = async () => {
    if (audio.estadoGrabacion === 'inactivo') {
      await audio.iniciarGrabacion();
    } else if (audio.estadoGrabacion === 'grabando') {
      const audioUrl = await audio.detenerGrabacion();
      if (audioUrl) {
        await enviarMensaje(undefined, 'audio', audioUrl);
      }
    }
  };

  const cancelarGrabacion = async () => {
    await audio.cancelarGrabacion();
  };

  const renderMensaje = ({ item }: { item: Mensaje }) => {
    const esMio = item.senderUid === user?.uid;
    const esAudio = item.tipo === 'audio';
    const estaReproduciendo = audio.reproduciendoId === item.id;

    return (
      <View style={[styles.bubble, esMio ? styles.bubbleMio : styles.bubbleOtro]}>
        <Text style={{ fontSize: 9, fontWeight: '700', color: esMio ? '#d1fae5' : '#6b7280' }}>
          {item.senderNombre}
        </Text>

        {item.tipo === 'imagen' && item.imageUrl ? (
          <Pressable onPress={() => setModalImagen(item.imageUrl!)}>
            <Image
              source={{ uri: item.imageUrl }}
              style={{ width: 200, height: 150, borderRadius: 10, marginTop: 4 }}
              resizeMode="cover"
            />
          </Pressable>
        ) : esAudio && item.audioUrl ? (
          <Pressable
            onPress={() => audio.reproducirAudio(item.audioUrl!, item.id)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: esMio ? 'rgba(255,255,255,0.25)' : '#059669',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              {estaReproduciendo ? (
                <Pause color="#fff" size={16} />
              ) : (
                <Play color="#fff" size={16} fill="#fff" />
              )}
            </View>
            <Text style={{ fontSize: 13, color: esMio ? '#fff' : '#111827' }}>
              {estaReproduciendo ? 'Reproduciendo...' : 'Nota de voz'}
            </Text>
          </Pressable>
        ) : (
          <Text style={{ fontSize: 13, color: esMio ? '#fff' : '#111827' }}>{item.texto}</Text>
        )}

        {esMio && (
          <View style={{ alignSelf: 'flex-end', marginTop: 2, flexDirection: 'row', alignItems: 'center' }}>
            {item.leido ? <CheckCheck color="#d1fae5" size={13} /> : <Check color="#d1fae5" size={13} />}
          </View>
        )}
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#059669" />
        <Text style={{ color: '#fff', marginTop: 12 }}>Cargando conversación...</Text>
      </View>
    );
  }

  if (errorCarga && mensajes.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <AlertTriangle color="#fbbf24" size={40} />
        <Text style={{ color: '#fff', marginTop: 12, textAlign: 'center' }}>{errorCarga}</Text>
        <Pressable onPress={() => router.back()} style={styles.errorBtn}>
          <Text style={{ color: '#fff', fontWeight: '700' }}>Volver</Text>
        </Pressable>
      </View>
    );
  }

  const mensajesRapidos = respuestasRapidas ?? [
    '📍 Estoy aquí',
    '👍 ¡Trato hecho!',
    '⏳ Un momento por favor',
    '❓ ¿Aún disponible?',
  ];
  const enviarEnUnToque = Boolean(respuestasRapidas);

  const webContainerStyle =
    Platform.OS === 'web'
      ? ({ height: '100dvh', maxHeight: '100dvh', overflow: 'hidden' } as any)
      : { flex: 1 };

  return (
    <View style={[{ backgroundColor: '#111827' }, webContainerStyle]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft color="#111827" size={18} />
        </Pressable>
        <View style={{ flex: 1, marginHorizontal: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827' }} numberOfLines={1}>
            {titulo}
          </Text>
          <Text style={{ fontSize: 12, color: '#6b7280' }} numberOfLines={1}>
            {subtitulo}
          </Text>
        </View>
        {onReportar ? (
          <Pressable onPress={onReportar} style={styles.reportarBtn} hitSlop={6}>
            <Text style={styles.reportarTxt}>⚑ Reportar</Text>
          </Pressable>
        ) : null}
      </View>

      {bannerSuperior ? <View style={styles.bannerSuperior}>{bannerSuperior}</View> : null}

      {/* Pestañas */}
      {mostrarMapa && (
        <View style={styles.tabsBar}>
          <Pressable
            onPress={() => setPestanaActiva('mensajes')}
            style={[styles.tab, pestaActiva === 'mensajes' && styles.tabActivo]}
          >
            <MessageSquare color={pestaActiva === 'mensajes' ? '#fff' : '#6b7280'} size={16} />
            <Text style={[styles.tabText, pestaActiva === 'mensajes' && styles.tabTextActivo]}>
              Mensajes
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setPestanaActiva('mapa')}
            style={[styles.tab, pestaActiva === 'mapa' && styles.tabActivo]}
          >
            <MapPin color={pestaActiva === 'mapa' ? '#fff' : '#6b7280'} size={16} />
            <Text style={[styles.tabText, pestaActiva === 'mapa' && styles.tabTextActivo]}>
              Mapa
            </Text>
          </Pressable>
        </View>
      )}

      {/* Contenido: Mensajes */}
      {pestaActiva === 'mensajes' || !mostrarMapa ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          enabled={Platform.OS !== 'web'}
          style={styles.bottomPanel}
        >
          <FlatList
            ref={flatListRef}
            data={mensajes}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8 }}
            style={{ flex: 1 }}
            renderItem={renderMensaje}
            onContentSizeChange={() => {
              if (mensajes.length > 0) {
                flatListRef.current?.scrollToEnd({ animated: true });
              }
            }}
          />

          {/* Indicador de grabación */}
          {audio.estadoGrabacion === 'grabando' && (
            <View style={styles.grabacionBar}>
              <View style={styles.grabacionDot} />
              <Text style={styles.grabacionTexto}>
                Grabando... {Math.floor(audio.duracionSeg / 60)}:
                {String(audio.duracionSeg % 60).padStart(2, '0')}
              </Text>
              <Pressable onPress={cancelarGrabacion} style={styles.cancelarBtn}>
                <Trash2 color="#fff" size={16} />
              </Pressable>
            </View>
          )}

          {audio.estadoGrabacion === 'procesando' && (
            <View style={styles.grabacionBar}>
              <ActivityIndicator color="#fff" size={16} />
              <Text style={styles.grabacionTexto}>Procesando audio...</Text>
            </View>
          )}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.quickScroll}>
            {mensajesRapidos.map((t, idx) => (
              <Pressable
                key={idx}
                onPress={() => (enviarEnUnToque ? enviarMensaje(t) : setTexto(t))}
                disabled={enviarEnUnToque && enviando}
                style={[
                  styles.quickChip,
                  enviarEnUnToque && styles.quickChipGrande,
                  enviarEnUnToque && enviando && { opacity: 0.5 },
                ]}
              >
                <Text
                  style={{
                    color: '#047857',
                    fontSize: enviarEnUnToque ? 13 : 11,
                    fontWeight: enviarEnUnToque ? '800' : '600',
                  }}
                >
                  {t}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {enviando ? (
            <Text style={styles.enviandoTxt}>Enviando...</Text>
          ) : null}

          <View style={styles.inputRow}>
            <Pressable onPress={enviarImagen} disabled={enviandoImagen} style={styles.cameraBtn}>
              {enviandoImagen ? (
                <ActivityIndicator color="#fff" size={18} />
              ) : (
                <Camera color="#fff" size={20} />
              )}
            </Pressable>

            <Pressable
              onPress={manejarMic}
              style={[
                styles.micBtn,
                audio.estadoGrabacion === 'grabando' && styles.micBtnGrabando,
              ]}
            >
              {audio.estadoGrabacion === 'procesando' ? (
                <ActivityIndicator color="#fff" size={20} />
              ) : (
                <Mic color="#fff" size={20} />
              )}
            </Pressable>

            <TextInput
              value={texto}
              onChangeText={setTexto}
              onFocus={() => {
                setTimeout(() => {
                  flatListRef.current?.scrollToEnd({ animated: true });
                }, 200);
              }}
              placeholder="Escribe un mensaje..."
              placeholderTextColor="#9ca3af"
              style={styles.textInput}
            />

            <Pressable
              onPress={() => enviarMensaje()}
              style={[styles.sendBtn, enviando && { opacity: 0.6 }]}
              disabled={enviando}
            >
              {enviando ? <ActivityIndicator color="#fff" size={18} /> : <Send color="#fff" size={18} />}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      ) : (
        /* Contenido: Mapa */
        <View style={{ flex: 1, position: 'relative' }}>
          <MapaViaje region={ZONA_DEFAULT} origen={origen} destino={destino} />
          {!origen && !destino && (
            <View style={styles.mapaInfo}>
              <MapPin color="#059669" size={28} />
              <Text style={styles.mapaInfoText}>
                {tipo === 'mural' ? 'Ubicación del vendedor disponible al confirmar' : 'Sin ubicación fijada'}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Visor de imagen */}
      <Modal
        visible={!!modalImagen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalImagen(null)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' }}>
          <Pressable
            onPress={() => setModalImagen(null)}
            style={{ position: 'absolute', top: 50, right: 20, zIndex: 10 }}
          >
            <X color="#fff" size={28} />
          </Pressable>
          {modalImagen && (
            <Image source={{ uri: modalImagen }} style={{ width: '90%', height: '70%' }} resizeMode="contain" />
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  reportarBtn: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  reportarTxt: { color: '#b91c1c', fontWeight: '800', fontSize: 12 },
  bannerSuperior: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 6,
  },
  quickChipGrande: { paddingHorizontal: 14, paddingVertical: 9 },
  enviandoTxt: {
    color: '#9ca3af',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'right',
    paddingHorizontal: 14,
    paddingBottom: 2,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#111827',
    padding: 24,
  },
  errorBtn: {
    marginTop: 16,
    backgroundColor: '#059669',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingTop: Platform.OS === 'web' ? 14 : 50,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabsBar: {
    flexDirection: 'row',
    backgroundColor: '#1f2937',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'transparent',
  },
  tabActivo: { backgroundColor: '#059669' },
  tabText: { fontSize: 13, fontWeight: '700', color: '#6b7280' },
  tabTextActivo: { color: '#fff' },
  bottomPanel: {
    flex: 1,
    backgroundColor: '#fff',
    minHeight: 0,
  },
  bubble: { maxWidth: '75%', padding: 8, borderRadius: 12, marginBottom: 4 },
  bubbleMio: { alignSelf: 'flex-end', backgroundColor: '#059669' },
  bubbleOtro: { alignSelf: 'flex-start', backgroundColor: '#f3f4f6' },
  grabacionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ef4444',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginHorizontal: 12,
    borderRadius: 12,
    marginBottom: 4,
  },
  grabacionDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#fff',
  },
  grabacionTexto: {
    flex: 1,
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  cancelarBtn: {
    padding: 4,
  },
  quickScroll: { paddingHorizontal: 12, maxHeight: 30, marginVertical: 4 },
  quickChip: {
    backgroundColor: '#d1fae5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    marginRight: 6,
    height: 24,
  },
  inputRow: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  cameraBtn: {
    backgroundColor: '#0284c7',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  micBtn: {
    backgroundColor: '#059669',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  micBtnGrabando: {
    backgroundColor: '#ef4444',
  },
  textInput: {
    flex: 1,
    backgroundColor: '#f9fafb',
    borderRadius: 22,
    paddingHorizontal: 16,
    height: 44,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    fontSize: 14,
    color: '#111827',
  },
  sendBtn: {
    backgroundColor: '#059669',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mapaInfo: {
    position: 'absolute',
    bottom: 40,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  mapaInfoText: {
    fontSize: 13,
    color: '#374151',
    textAlign: 'center',
    fontWeight: '600',
  },
});