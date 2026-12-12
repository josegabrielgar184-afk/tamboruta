import { useEffect, useState, useRef, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  doc,
  collection,
  query,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  getDoc,
  serverTimestamp,
  increment,
  arrayUnion,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Send,
  XCircle,
  CheckCircle,
  DollarSign,
  AlertTriangle,
  Check,
  CheckCheck,
  MapPin,
  MessageSquare,
  Share2,
  ShieldCheck,
  Volume2,
  Mic,
  Star,
} from '@/components/iconos';
import { db } from '@/lib/firebase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Usuario, Coordenada, ChatData, Mensaje } from '@/types';
import { MapaViaje } from '@/components/MapaZona';
import { URL_INVITACION_WHATSAPP } from '@/lib/productos';
import { SelloConfianza } from '@/components/SelloConfianza';
import { reportarEstafaDirecto } from '@/lib/reportes';
import { celularDePerfil, llamarA, registrarContacto } from '@/lib/contacto';
import { publicarCelularEnViaje, useCelularChoferEnViaje } from '@/lib/contactoPrivado';

const ZONA_DEFAULT = {
  latitude: -4.9268,
  longitude: -80.3435,
  latitudeDelta: 0.02,
  longitudeDelta: 0.02,
};

const DESTINOS_VIAJE = [
  { nombre: 'Tambogrande Centro', lat: -4.9268, lng: -80.3435 },
  { nombre: 'Mercado Central', lat: -4.9284, lng: -80.3422 },
  { nombre: 'CP3 / Sector Cólera', lat: -4.8925, lng: -80.3195 },
  { nombre: 'CP3 Paradero', lat: -4.895, lng: -80.3215 },
  { nombre: 'Hualtaco', lat: -4.903, lng: -80.328 },
  { nombre: 'CP2', lat: -4.911, lng: -80.334 },
  { nombre: 'Vallecito', lat: -4.901, lng: -80.326 },
  { nombre: 'Valle de San Juan', lat: -4.881, lng: -80.308 },
  { nombre: 'Yoque Yupanqui', lat: -4.868, lng: -80.298 },
  { nombre: 'CP4 Bajo', lat: -4.872, lng: -80.301 },
  { nombre: 'CP11', lat: -4.865, lng: -80.295 },
  { nombre: 'CP12', lat: -4.858, lng: -80.288 },
];

const MOTIVOS_CANCELACION = [
  'Tarifa muy alta',
  'No acordamos en el chat',
  'Chofer demora mucho',
  'Cambié de opinión / otro motivo',
];

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

async function resolverDestinoTexto(textoDestino?: string): Promise<Coordenada | null> {
  if (!textoDestino) return null;
  const limpio = textoDestino.trim().toLowerCase();
  if (!limpio) return null;

  if (
    limpio === 'tambogrande' ||
    limpio.includes('tambogrande centro') ||
    limpio.includes('tambogrande central') ||
    limpio.includes('plaza de tambogrande')
  ) {
    return { latitude: -4.9268, longitude: -80.3435 };
  }

  for (const d of DESTINOS_VIAJE) {
    const nom = d.nombre.toLowerCase();
    if (limpio.includes(nom) || nom.includes(limpio)) {
      return { latitude: d.lat, longitude: d.lng };
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const q = encodeURIComponent(`${textoDestino.trim()}, Tambogrande, Piura, Peru`);
    const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${q}&limit=1`, {
      headers: { 'User-Agent': 'TamboRutaApp/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = await resp.json();
    if (Array.isArray(data) && data[0]?.lat && data[0]?.lon) {
      return {
        latitude: parseFloat(data[0].lat),
        longitude: parseFloat(data[0].lon),
      };
    }
  } catch {}

  return null;
}

function contieneNumeroOContacto(texto: string): boolean {
  const limpio = texto.toLowerCase();
  if (/\d{6,}/.test(limpio.replace(/[\s.-]/g, ''))) return true;
  if (/(wsp|whatsapp|llámame|llamame|celular|teléfono|telefono|http|wa\.me|t\.me)/i.test(limpio)) {
    return true;
  }
  const palabrasNumeros = limpio.match(
    /\b(cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/g
  );
  return Boolean(palabrasNumeros && palabrasNumeros.length >= 5);
}

function detenerVoz() {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SpeechMod = require('expo-speech');
    SpeechMod?.stop?.();
  } catch {}
}

export default function ViajeChatScreen() {
  const { id } = useLocalSearchParams();
  const chatId = Array.isArray(id) ? id[0] : id;
  const router = useRouter();
  const user = useAuthStore((s) => s.user) as Usuario | null;

  const [chatData, setChatData] = useState<ChatData | null>(null);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState('');
  const [loading, setLoading] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [pinOffline, setPinOffline] = useState<string>('');
  const [leyendoId, setLeyendoId] = useState<string | null>(null);

  const [vistaMapaCompleto, setVistaMapaCompleto] = useState(false);

  const [regionMapa, setRegionMapa] = useState(ZONA_DEFAULT);
  const [choferPos, setChoferPos] = useState<Coordenada | null>(null);
  const [origen, setOrigen] = useState<Coordenada | null>(null);
  const [destino, setDestino] = useState<Coordenada | null>(null);

  const [modalOferta, setModalOferta] = useState(false);
  const [nuevoPrecio, setNuevoPrecio] = useState('');
  const [modalReporte, setModalReporte] = useState(false);
  const [motivoReporte, setMotivoReporte] = useState('');

  // Estados para Cancelación con Motivo
  const [modalCancelar, setModalCancelar] = useState(false);
  const [motivoCancelSel, setMotivoCancelSel] = useState(MOTIVOS_CANCELACION[0]);
  const [motivoCancelExtra, setMotivoCancelExtra] = useState('');
  const [cancelando, setCancelando] = useState(false);

  // Estados para Calificación Obligatoria
  const [modalCalificar, setModalCalificar] = useState(false);
  const [estrellas, setEstrellas] = useState(0);

  const flatListRef = useRef<FlatList<Mensaje>>(null);
  const inputRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const saliendoRef = useRef(false);
  const destinoResueltoRef = useRef(false);

  const esChofer = user?.rol === 'chofer';

  // 🛡️ Confirmación de placa: el pasajero ve el sello del chofer y confirma la placa antes de subir
  const [perfilChofer, setPerfilChofer] = useState<any>(null);
  const [placaConfirmada, setPlacaConfirmada] = useState(false);
  const [placaReportada, setPlacaReportada] = useState(false);
  const choferUidViaje = (chatData as any)?.choferUid as string | undefined;

  // 🔒 📞 Celular del chofer: ya no está en su perfil público. El chofer lo copia al viaje al abrirlo
  // (chats/{id}/privado/contacto) y el pasajero solo puede leerlo mientras el viaje está en curso.
  const viajeEnCurso = (chatData as any)?.estado === 'en_curso';
  useEffect(() => {
    if (!esChofer || !chatId || !viajeEnCurso || !user?.uid) return;
    if (choferUidViaje && choferUidViaje !== user.uid) return;
    publicarCelularEnViaje(String(chatId), user.uid);
  }, [esChofer, chatId, viajeEnCurso, user?.uid, choferUidViaje]);
  const celularChoferViaje = useCelularChoferEnViaje(chatId ? String(chatId) : null, !esChofer && viajeEnCurso);

  useEffect(() => {
    if (esChofer || !choferUidViaje) return;
    let activo = true;
    getDoc(doc(db, 'usuarios', choferUidViaje))
      .then((d) => {
        if (activo && d.exists()) setPerfilChofer(d.data());
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [esChofer, choferUidViaje]);

  useEffect(() => {
    if (!chatId) return;
    AsyncStorage.getItem(`placa_ok_${chatId}`)
      .then((v) => {
        if (v === '1') setPlacaConfirmada(true);
      })
      .catch(() => {});
  }, [chatId]);

  const confirmarPlaca = () => {
    setPlacaConfirmada(true);
    if (chatId) AsyncStorage.setItem(`placa_ok_${chatId}`, '1').catch(() => {});
  };

  const placaNoCoincide = async () => {
    if (placaReportada) return;
    const info: any = chatData;
    const ok = await reportarEstafaDirecto(
      {
        tipo: 'viaje_placa',
        referenciaId: String(chatId || ''),
        acusadoUid: info?.choferUid || null,
        acusadoNombre: info?.choferNombre || 'Chofer',
        resumen: `Placa esperada: ${info?.choferPlaca || 'sin registrar'}`,
        reportanteUid: user?.uid || null,
        reportanteNombre: user?.nombre,
      },
      'La placa de la moto no coincide con la del viaje'
    );
    if (ok) {
      setPlacaReportada(true);
      mostrarAlerta(
        'No subas a esa moto',
        'Ya avisamos al equipo de TamboRuta. Cancela este viaje y pide otro. Si te sientes en peligro, llama al 105.'
      );
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    saliendoRef.current = false;
    destinoResueltoRef.current = false;
    if (chatId) {
      AsyncStorage.getItem(`viaje_offline_${chatId}`).then((raw) => {
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed.pinSeguridad) setPinOffline(parsed.pinSeguridad);
          } catch {}
        }
      });
    }
    return () => {
      mountedRef.current = false;
      detenerVoz();
    };
  }, [chatId]);

  const leerMensajeEnVozAlta = (msg: Mensaje) => {
    detenerVoz();
    if (leyendoId === msg.id) {
      setLeyendoId(null);
      return;
    }

    const limpio = msg.texto
      .replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ0-9\s.,:;!?¡¿/-]/g, '')
      .trim() || msg.texto;

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utter = new SpeechSynthesisUtterance(limpio);
          utter.lang = 'es-PE';
          utter.rate = 0.95;
          utter.onend = () => {
            if (mountedRef.current) setLeyendoId(null);
          };
          utter.onerror = () => {
            if (mountedRef.current) setLeyendoId(null);
          };
          setLeyendoId(msg.id);
          window.speechSynthesis.speak(utter);
          return;
        } catch {}
      }
      setLeyendoId(null);
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const SpeechMod = require('expo-speech');
      if (!SpeechMod?.speak) {
        setLeyendoId(null);
        return;
      }
      setLeyendoId(msg.id);
      SpeechMod.speak(limpio, {
        language: 'es-PE',
        rate: 0.95,
        onDone: () => mountedRef.current && setLeyendoId(null),
        onStopped: () => mountedRef.current && setLeyendoId(null),
        onError: () => mountedRef.current && setLeyendoId(null),
      });
    } catch {
      setLeyendoId(null);
    }
  };

  const activarDictadoPorVoz = () => {
    inputRef.current?.focus?.();
    mostrarAlerta(
      'Hablar para escribir',
      'Toca el ícono de micrófono 🎤 en tu teclado (arriba de las letras) y habla; tu voz se convertirá en texto filtrado automáticamente.'
    );
  };

  useEffect(() => {
    if (!esChofer || !chatId) return;

    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;
      let ultimoEnvioWeb = 0;

      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!mountedRef.current || saliendoRef.current) return;
          const coord = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          };
          setChoferPos(coord);
          setRegionMapa({
            latitude: coord.latitude,
            longitude: coord.longitude,
            latitudeDelta: 0.015,
            longitudeDelta: 0.015,
          });

          const ahora = Date.now();
          if (ahora - ultimoEnvioWeb >= 5000) {
            ultimoEnvioWeb = ahora;
            updateDoc(doc(db, 'chats', chatId), {
              choferLat: coord.latitude,
              choferLng: coord.longitude,
            }).catch(() => {});
          }
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 10000 }
      );

      return () => {
        navigator.geolocation.clearWatch(watchId);
      };
    }

    let interval: ReturnType<typeof setInterval>;

    (async () => {
      try {
        const LocationMod = await import('expo-location');
        const Location = (LocationMod as any).default || LocationMod;
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;

        const actualizarGps = async () => {
          if (saliendoRef.current) return;
          try {
            const loc = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            if (!mountedRef.current || saliendoRef.current) return;
            const coord = {
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
            };
            setChoferPos(coord);
            setRegionMapa({
              latitude: coord.latitude,
              longitude: coord.longitude,
              latitudeDelta: 0.015,
              longitudeDelta: 0.015,
            });

            await updateDoc(doc(db, 'chats', chatId), {
              choferLat: coord.latitude,
              choferLng: coord.longitude,
            }).catch(() => {});
          } catch {}
        };

        actualizarGps();
        interval = setInterval(actualizarGps, 6000);
      } catch {}
    })();

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [esChofer, chatId]);

  useEffect(() => {
    if (!chatId) return;
    setLoading(true);

    const docRef = doc(db, 'chats', chatId);
    const unsubChat = onSnapshot(
      docRef,
      (snap) => {
        if (!mountedRef.current) return;
        if (snap.exists()) {
          const data = snap.data() as any;
          setChatData(data as ChatData);

          if (data.origenLat && data.origenLng) {
            setOrigen({ latitude: data.origenLat, longitude: data.origenLng });
          }

          const destLower = String(data.destino || '').trim().toLowerCase();
          const esTambograndeCentro =
            destLower === 'tambogrande' ||
            destLower.includes('tambogrande centro') ||
            destLower.includes('tambogrande central');

          if (esTambograndeCentro) {
            setDestino({ latitude: -4.9268, longitude: -80.3435 });
          } else if (data.destinoLat && data.destinoLng) {
            setDestino({ latitude: data.destinoLat, longitude: data.destinoLng });
          } else if (data.destino && !destinoResueltoRef.current) {
            destinoResueltoRef.current = true;
            resolverDestinoTexto(data.destino).then((coord) => {
              if (coord && mountedRef.current) {
                setDestino(coord);
              }
            });
          }
          if (data.choferLat && data.choferLng) {
            setChoferPos({ latitude: data.choferLat, longitude: data.choferLng });
          }

          if (data.estado === 'cancelado' && !saliendoRef.current) {
            saliendoRef.current = true;
            const motivoTexto = data.motivoCancelacion
              ? `Motivo: ${data.motivoCancelacion}`
              : 'La ruta volvió a quedar disponible.';
            router.replace('/(tabs)');
            setTimeout(() => {
              mostrarAlerta('Viaje cancelado', motivoTexto);
            }, 250);
          }
        }
        setLoading(false);
      },
      () => {
        if (!mountedRef.current) return;
        setLoading(false);
      }
    );
    return unsubChat;
  }, [chatId, router]);

  useEffect(() => {
    if (!chatId || !user) return;

    const q = query(
      collection(db, 'chats', chatId, 'mensajes'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      async (snap) => {
        if (!mountedRef.current || saliendoRef.current) return;
        const lista: Mensaje[] = [];
        const updates: Promise<void>[] = [];

        snap.forEach((d) => {
          const data = d.data() as any;
          lista.push({ id: d.id, ...data } as Mensaje);

          if (data.senderUid !== user.uid && !data.leido) {
            updates.push(
              updateDoc(doc(db, 'chats', chatId, 'mensajes', d.id), {
                leido: true,
              }).catch(() => {})
            );
          }
        });

        await Promise.all(updates);
        if (!mountedRef.current || saliendoRef.current) return;
        setMensajes(lista);
      },
      () => {}
    );
    return unsub;
  }, [chatId, user]);

  const enviarMensaje = useCallback(
    async (customTexto?: string) => {
      const mensajeFinal = customTexto || texto;
      if (!user || !mensajeFinal.trim() || !chatId || enviando) return;

      if (contieneNumeroOContacto(mensajeFinal)) {
        mostrarAlerta(
          'Seguridad TamboRuta',
          'Por seguridad, no compartas números de teléfono ni enlaces. Coordina solo el punto de encuentro.'
        );
        return;
      }

      if (!customTexto) setTexto('');
      setEnviando(true);
      try {
        await addDoc(collection(db, 'chats', chatId, 'mensajes'), {
          senderUid: user.uid,
          senderNombre: user.nombre,
          texto: mensajeFinal.trim(),
          tipo: 'texto',
          leido: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        if (mountedRef.current) {
          mostrarAlerta('Sin conexión', 'Revisa tu señal para enviar mensajes.');
        }
      } finally {
        if (mountedRef.current) setEnviando(false);
      }
    },
    [chatId, user, texto, enviando]
  );

  const marcarLlegadaAlPunto = async () => {
    if (!chatId) return;
    if (esChofer) {
      await updateDoc(doc(db, 'chats', chatId), {
        choferLlegoPunto: true,
        choferLlegoEn: serverTimestamp(),
      }).catch(() => {});
    }
    await enviarMensaje('📍 ¡Ya estoy aquí en el punto de encuentro!');
  };

  const marcarPasajeroRecogido = async () => {
    if (!chatId) return;
    try {
      await updateDoc(doc(db, 'chats', chatId), {
        clienteRecogido: true,
        recogidoEn: serverTimestamp(),
      });
      await enviarMensaje('🛵 Pasajero a bordo — Rumbo al destino');
      setVistaMapaCompleto(true);
    } catch {
      mostrarAlerta('Aviso', 'No se pudo actualizar el estado.');
    }
  };

  // Al compartir viaje por seguridad, sí se incluye el nombre del chofer y los datos de la unidad
  const compartirViajeWhatsApp = () => {
    const info = chatData as any;
    const msg =
      `🛡️ *Viaje seguro en TamboRuta*\n` +
      `Chofer: ${info?.choferNombre || 'Chofer'}\n` +
      `Placa: ${info?.choferPlaca || 'sin registrar'} (${info?.choferModelo || 'Mototaxi'} ${info?.choferColor || ''})\n` +
      `Desde: ${info?.origen || 'Punto de recojo'}\n` +
      `Hacia: ${info?.destino || 'Destino'}\n` +
      `Tarifa: S/ ${info?.precioAcordado ?? info?.precio ?? ''}\n\n` +
      `🛵 Pide tu mototaxi en ${URL_INVITACION_WHATSAPP}`;
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(msg)}`);
  };

  const enviarContraoferta = async () => {
    if (!chatId || !nuevoPrecio || isNaN(Number(nuevoPrecio))) return;
    try {
      await updateDoc(doc(db, 'chats', chatId), {
        precioAcordado: Number(nuevoPrecio),
      });
      await enviarMensaje(`💰 Propongo ajustar la tarifa a: S/ ${nuevoPrecio}`);
      setModalOferta(false);
      setNuevoPrecio('');
    } catch {
      mostrarAlerta('Error', 'No se pudo actualizar la tarifa.');
    }
  };

  const abrirModalCancelar = () => {
    setMotivoCancelSel(MOTIVOS_CANCELACION[0]);
    setMotivoCancelExtra('');
    setModalCancelar(true);
  };

  const confirmarCancelarConMotivo = async () => {
    if (!chatId || cancelando) return;
    setCancelando(true);
    saliendoRef.current = true;
    setModalCancelar(false);

    const motivoFinal = motivoCancelExtra.trim()
      ? `${motivoCancelSel} (${motivoCancelExtra.trim()})`
      : motivoCancelSel;

    const solId = (chatData as any)?.solicitudId;
    const info = chatData as any;
    const quienCancelaUid = user?.uid || 'usuario';
    const clienteId = info?.clienteUid;
    const choferAsignadoId = info?.choferUid;

    await AsyncStorage.setItem(
      'tamboruta_ultima_ruta_borrador',
      JSON.stringify({
        caserio: info?.origen || '',
        destino: info?.destino || '',
        referencia: info?.referencia || '',
        precio: String(info?.precioAcordado ?? info?.precio ?? '6'),
        origenLat: info?.origenLat ?? null,
        origenLng: info?.origenLng ?? null,
        destinoLat: info?.destinoLat ?? null,
        destinoLng: info?.destinoLng ?? null,
        guardadoEn: Date.now(),
      })
    ).catch(() => {});

    try {
      await addDoc(collection(db, 'chats', chatId, 'mensajes'), {
        tipo: 'sistema',
        texto: `⚠️ Viaje cancelado por ${esChofer ? 'el chofer' : 'el pasajero'}. Motivo: ${motivoFinal}`,
        createdAt: serverTimestamp(),
      }).catch(() => {});

      await updateDoc(doc(db, 'chats', chatId), {
        estado: 'cancelado',
        canceladoPor: quienCancelaUid,
        motivoCancelacion: motivoFinal,
        canceladoEn: serverTimestamp(),
      });

      if (solId) {
        if (esChofer) {
          await updateDoc(doc(db, 'solicitudes', solId), {
            estado: 'abierta',
            choferUid: null,
            choferNombre: null,
            ultimoMotivoCancelacion: motivoFinal,
          }).catch(() => {});
        } else {
          // El cliente canceló: devolvemos su ruta a 'abierta' y marcamos al chofer de este viaje
          // para que no acepte esta misma ruta, pero sí pueda tomar otras rutas
          await updateDoc(doc(db, 'solicitudes', solId), {
            estado: 'abierta',
            choferUid: null,
            choferNombre: null,
            ultimoMotivoCancelacion: motivoFinal,
            canceladoPor: quienCancelaUid,
            fechaCancelacion: serverTimestamp(),
            ...(choferAsignadoId
              ? { choferesRechazadosEnRuta: arrayUnion(choferAsignadoId) }
              : {}),
          }).catch(() => {});

          if (clienteId) {
            const uSnap = await getDoc(doc(db, 'usuarios', clienteId)).catch(() => null);
            const prevCancel = Number(uSnap?.data()?.cancelacionesViaje || 0);
            const nuevasCancel = prevCancel + 1;

            await updateDoc(doc(db, 'usuarios', clienteId), {
              cancelacionesViaje: increment(1),
            }).catch(() => {});

            if (nuevasCancel > 3) {
              await addDoc(collection(db, 'reportes'), {
                tipo: 'cancelaciones_reiteradas',
                viajeId: chatId,
                reportanteUid: clienteId,
                reportanteNombre: info?.clienteNombre || user?.nombre || 'Pasajero',
                acusadoUid: clienteId,
                acusadoNombre: info?.clienteNombre || user?.nombre || 'Pasajero',
                cancelacionesAcumuladas: nuevasCancel,
                motivo: `Superó 3 cancelaciones de ruta (${nuevasCancel} en total). Último motivo: ${motivoFinal}`,
                estado: 'pendiente',
                createdAt: serverTimestamp(),
              }).catch(() => {});
            }
          }
        }
      }
    } catch {}

    setCancelando(false);
    router.replace('/(tabs)');
  };

  const iniciarFinalizarViaje = () => {
    setModalCalificar(true);
  };

  const confirmarFinalizarViaje = async () => {
    if (!chatId) return;
    saliendoRef.current = true;
    setModalCalificar(false);

    const monto = Number((chatData as any)?.precioAcordado ?? (chatData as any)?.precio ?? 0);
    const info = chatData as any;

    try {
      const chatRef = doc(db, 'chats', chatId);

      await Promise.race([
        updateDoc(chatRef, {
          estado: 'finalizado',
          finalizadoPor: user?.nombre || 'Usuario',
          finalizadoEn: serverTimestamp(),
          [`calificacion_${esChofer ? 'chofer' : 'cliente'}`]: estrellas,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('offline')), 3500)),
      ]);

      if (esChofer && user?.uid && monto > 0) {
        await updateDoc(doc(db, 'usuarios', user.uid), {
          gananciaHoy: increment(monto),
        }).catch(() => {});
      }

      const targetUid = esChofer ? info?.clienteUid : info?.choferUid;
      if (targetUid) {
        await updateDoc(doc(db, 'usuarios', targetUid), {
          calificacionTotal: increment(estrellas),
          calificacionVotos: increment(1),
        }).catch(() => {});
      }

      await addDoc(collection(chatRef, 'mensajes'), {
        tipo: 'sistema',
        texto: `🏁 Viaje completado y calificado con ${estrellas} estrellas • Chat cerrado`,
        createdAt: serverTimestamp(),
      });

      router.replace('/(tabs)');
    } catch {
      await AsyncStorage.setItem(
        `pendiente_cierre_${chatId}`,
        JSON.stringify({
          chatId,
          monto,
          choferUid: user?.uid,
          estrellas,
          targetUid: esChofer ? info?.clienteUid : info?.choferUid,
          finalizadoEn: Date.now(),
        })
      );
      mostrarAlerta(
        'Finalizado sin señal',
        'El cierre y la calificación quedaron guardados en tu teléfono. Se sincronizará al volver la cobertura.'
      );
      router.replace('/(tabs)');
    }
  };

  const enviarReporte = async () => {
    if (!chatId || !motivoReporte.trim() || !user || !chatData) return;
    try {
      const reportaCliente = user.uid === chatData.clienteUid;
      const acusadoUid = reportaCliente ? chatData.choferUid : chatData.clienteUid;
      const acusadoNombre = reportaCliente
        ? (chatData as any)?.choferNombre || 'Chofer'
        : chatData.clienteNombre || 'Pasajero';

      await addDoc(collection(db, 'reportes'), {
        viajeId: chatId,
        reportanteUid: user.uid,
        reportanteNombre: user.nombre,
        acusadoUid: acusadoUid || 'desconocido',
        acusadoNombre,
        motivo: motivoReporte.trim(),
        mensajesSnapshot: mensajes.slice(-15).map((m) => `${m.senderNombre}: ${m.texto}`),
        estado: 'pendiente',
        createdAt: serverTimestamp(),
      });
      setModalReporte(false);
      setMotivoReporte('');
      mostrarAlerta('Reporte enviado', 'El administrador revisará la evidencia del viaje.');
    } catch {
      mostrarAlerta('Error', 'No se pudo enviar el reporte.');
    }
  };

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#111827' }}>
        <ActivityIndicator size="large" color="#059669" />
        <Text style={{ color: '#fff', marginTop: 12 }}>Cargando viaje y GPS...</Text>
      </View>
    );
  }

  const info = chatData as any;
  const placaMostrar = String(info?.choferPlaca || '').trim();
  // Durante el seguimiento normal del viaje, el pasajero ve la placa y el chofer ve 'Pasajero'
  const nombreContraparte = esChofer
    ? 'Pasajero'
    : placaMostrar
      ? `Placa ${placaMostrar}`
      : 'Unidad en ruta';
  const etapaActual: 'hacia_cliente' | 'hacia_destino' = info?.clienteRecogido
    ? 'hacia_destino'
    : 'hacia_cliente';
  const pinMostrar = info?.pinSeguridad || pinOffline || '----';

  const renderMensaje = ({ item }: { item: Mensaje }) => {
    if (item.tipo === 'sistema') {
      return (
        <View style={{ alignItems: 'center', marginVertical: 10 }}>
          <View style={{ backgroundColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 }}>
            <Text style={{ fontSize: 12, color: '#4b5563', fontWeight: '600', textAlign: 'center' }}>
              {item.texto}
            </Text>
          </View>
        </View>
      );
    }
    const esMio = item.senderUid === user?.uid;
    const estaLeyendo = leyendoId === item.id;
    return (
      <View style={[styles.bubble, esMio ? styles.bubbleMio : styles.bubbleOtro]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 2 }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: esMio ? '#d1fae5' : '#6b7280' }}>
            {item.senderNombre}
          </Text>
          <Pressable
            onPress={() => leerMensajeEnVozAlta(item)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 3,
              backgroundColor: esMio ? 'rgba(255,255,255,0.2)' : '#e5e7eb',
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: 10,
            }}
          >
            <Volume2 color={esMio ? '#fff' : '#059669'} size={13} />
            <Text style={{ fontSize: 10, fontWeight: '800', color: esMio ? '#fff' : '#059669' }}>
              {estaLeyendo ? 'Leyendo...' : 'Escuchar'}
            </Text>
          </Pressable>
        </View>
        <Text style={{ fontSize: 14, color: esMio ? '#fff' : '#111827' }}>{item.texto}</Text>
        {esMio && (
          <View style={{ alignSelf: 'flex-end', marginTop: 2, flexDirection: 'row', alignItems: 'center' }}>
            {item.leido ? <CheckCheck color="#93c5fd" size={13} /> : <Check color="#d1fae5" size={13} />}
          </View>
        )}
      </View>
    );
  };

  const webContainerStyle =
    Platform.OS === 'web'
      ? ({ height: '100dvh', maxHeight: '100dvh', overflow: 'hidden' } as any)
      : { flex: 1 };

  return (
    <View style={[{ backgroundColor: '#111827' }, webContainerStyle]}>
      {/* Header con info del viaje */}
      <View style={styles.topNavCard}>
        <Pressable onPress={() => router.replace('/(tabs)' as any)} style={styles.backBtn}>
          <ArrowLeft color="#111827" size={18} />
        </Pressable>
        <View style={{ flex: 1, marginHorizontal: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827' }} numberOfLines={1}>
            {nombreContraparte}
          </Text>
          <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700' }} numberOfLines={1}>
            Destino: {chatData?.destino} · S/ {info?.precioAcordado ?? info?.precio ?? ''}
          </Text>
        </View>
        <Pressable onPress={() => setModalReporte(true)} style={styles.reportBtn}>
          <AlertTriangle color="#ef4444" size={16} />
        </Pressable>
      </View>

      {/* Ficha de seguridad */}
      <View style={styles.securityBar}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <ShieldCheck color="#059669" size={18} />
          <View>
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#111827' }}>
              Placa: {placaMostrar || 'sin registrar'} · PIN: {pinMostrar}
            </Text>
            <Text style={{ fontSize: 11, color: '#6b7280' }}>
              {etapaActual === 'hacia_cliente'
                ? info?.choferLlegoPunto
                  ? 'El chofer ya llegó al punto de recojo ✓'
                  : 'El chofer viene en camino'
                : 'Vas en camino a tu destino'}
            </Text>
          </View>
        </View>
        {/* 📞 Solo el pasajero, solo durante el viaje (se oculta al finalizar o cancelar) */}
        {!esChofer &&
          info?.estado !== 'finalizado' &&
          info?.estado !== 'cancelado' &&
          (celularChoferViaje || celularDePerfil(perfilChofer)) && (
            <Pressable
              onPress={() => {
                const tel = celularChoferViaje || celularDePerfil(perfilChofer);
                if (!tel) return;
                registrarContacto('llamada_chofer');
                llamarA(tel);
              }}
              style={[styles.shareBtn, { backgroundColor: '#2563eb', marginRight: 6 }]}
              accessibilityLabel="Llamar al chofer"
            >
              <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>📞 Llamar</Text>
            </Pressable>
          )}
        {!esChofer && (
          <Pressable onPress={compartirViajeWhatsApp} style={styles.shareBtn}>
            <Share2 color="#fff" size={13} />
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Compartir</Text>
          </Pressable>
        )}
      </View>

      {/* 🛡️ Antes de subir: confirma la placa (solo pasajero, mientras el chofer viene) */}
      {!esChofer && etapaActual === 'hacia_cliente' && !placaConfirmada && (
        <View style={styles.placaCard}>
          <Text style={styles.placaTitulo}>🛵 Antes de subir, confirma la placa</Text>
          <Text style={styles.placaNumero}>{placaMostrar || 'SIN PLACA'}</Text>
          {!placaMostrar && (
            <Text style={styles.placaAviso}>
              Este chofer no registró placa. Pregúntale su nombre y compáralo: {info?.choferNombre || 'Chofer'}.
            </Text>
          )}
          <SelloConfianza perfil={perfilChofer} compacto />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <Pressable onPress={confirmarPlaca} style={[styles.placaBtn, { backgroundColor: '#059669' }]}>
              <Text style={styles.placaBtnTxt}>✅ Sí coincide</Text>
            </Pressable>
            <Pressable
              onPress={placaNoCoincide}
              disabled={placaReportada}
              style={[styles.placaBtn, { backgroundColor: placaReportada ? '#9ca3af' : '#dc2626' }]}
            >
              <Text style={styles.placaBtnTxt}>{placaReportada ? 'Reportado' : '⚠️ No coincide'}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Pestañas superiores */}
      <View style={styles.tabsBar}>
        <Pressable
          onPress={() => setVistaMapaCompleto(false)}
          style={[styles.tab, !vistaMapaCompleto && styles.tabActivo]}
        >
          <MessageSquare color={!vistaMapaCompleto ? '#fff' : '#9ca3af'} size={16} />
          <Text style={[styles.tabText, !vistaMapaCompleto && styles.tabTextActivo]}>
            Mensajes
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setVistaMapaCompleto(true)}
          style={[styles.tab, vistaMapaCompleto && styles.tabActivo]}
        >
          <MapPin color={vistaMapaCompleto ? '#fff' : '#9ca3af'} size={16} />
          <Text style={[styles.tabText, vistaMapaCompleto && styles.tabTextActivo]}>
            Mapa ({etapaActual === 'hacia_cliente' ? 'Al cliente' : 'Al destino'})
          </Text>
        </Pressable>
      </View>

      {/* Pestaña Mensajes */}
      {!vistaMapaCompleto && (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          enabled={Platform.OS !== 'web'}
          style={styles.bottomPanel}
        >
          <View style={styles.actionsRow}>
            {esChofer && etapaActual === 'hacia_cliente' ? (
              <>
                {!info?.choferLlegoPunto && (
                  <Pressable
                    onPress={marcarLlegadaAlPunto}
                    style={[styles.btnPrimary, { backgroundColor: '#0284c7' }]}
                    disabled={enviando}
                  >
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>
                      Ya llegué al punto
                    </Text>
                  </Pressable>
                )}
                <Pressable onPress={marcarPasajeroRecogido} style={styles.btnPrimary}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>
                    Ya recogí al pasajero
                  </Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                onPress={marcarLlegadaAlPunto}
                style={styles.btnPrimary}
                disabled={enviando}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>Ya estoy aquí</Text>
              </Pressable>
            )}
            <Pressable onPress={() => setModalOferta(true)} style={styles.btnOffer}>
              <DollarSign color="#d97706" size={13} />
              <Text style={{ color: '#d97706', fontWeight: '800', fontSize: 11 }}>Tarifa</Text>
            </Pressable>
            <Pressable onPress={abrirModalCancelar} style={styles.btnDanger}>
              <XCircle color="#dc2626" size={13} />
              <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 10 }}>Cancelar</Text>
            </Pressable>
            <Pressable onPress={iniciarFinalizarViaje} style={styles.btnSuccess}>
              <CheckCircle color="#fff" size={13} />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 10 }}>Finalizar</Text>
            </Pressable>
          </View>

          <FlatList
            ref={flatListRef}
            data={mensajes}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }}
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            renderItem={renderMensaje}
            onContentSizeChange={() => {
              if (mensajes.length > 0) {
                flatListRef.current?.scrollToEnd({ animated: true });
              }
            }}
          />

          {chatData?.estado !== 'finalizado' && chatData?.estado !== 'cancelado' && (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.quickScroll}
              >
                {[
                  '📍 Ya voy en camino',
                  '🚪 Estoy afuera esperando',
                  '⏳ Salgo en 1 minuto',
                  '🏡 Estoy en la esquina / referencia',
                ].map((t, idx) => (
                  <Pressable key={idx} onPress={() => enviarMensaje(t)} style={styles.quickChip}>
                    <Text style={{ color: '#047857', fontSize: 11, fontWeight: '700' }}>{t}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <View style={styles.inputRow}>
                <Pressable onPress={activarDictadoPorVoz} style={styles.dictadoBtn}>
                  <Mic color="#059669" size={19} />
                </Pressable>

                <TextInput
                  ref={inputRef}
                  value={texto}
                  onChangeText={setTexto}
                  onFocus={() => {
                    setTimeout(() => {
                      flatListRef.current?.scrollToEnd({ animated: true });
                    }, 200);
                  }}
                  placeholder="Escribe o usa el micrófono del teclado..."
                  placeholderTextColor="#9ca3af"
                  style={styles.textInput}
                />

                <Pressable onPress={() => enviarMensaje()} style={styles.sendBtn} disabled={enviando}>
                  <Send color="#fff" size={18} />
                </Pressable>
              </View>
            </>
          )}
        </KeyboardAvoidingView>
      )}

      {/* Pestaña Mapa: 2 etapas con ruta real por carretera */}
      {vistaMapaCompleto && (
        <View style={{ flex: 1, position: 'relative' }}>
          <MapaViaje
            region={regionMapa}
            origen={origen}
            destino={destino}
            choferPos={choferPos}
            etapa={etapaActual}
          />
          <View style={styles.mapaInfoOverlay}>
            <View style={{ width: '100%', alignItems: 'center', gap: 4 }}>
              <Text style={styles.mapaInfoText}>
                Recoger en: {info?.origen || 'Punto GPS'}
                {info?.referencia ? ` (${info.referencia})` : ''}
              </Text>
              <Text style={styles.mapaInfoText}>
                Destino: {chatData?.destino} · S/ {info?.precioAcordado ?? info?.precio ?? ''}
              </Text>
            </View>
            {esChofer && etapaActual === 'hacia_cliente' && (
              <Pressable
                onPress={marcarPasajeroRecogido}
                style={{
                  backgroundColor: '#059669',
                  paddingHorizontal: 20,
                  paddingVertical: 11,
                  borderRadius: 12,
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  Ya recogí al pasajero — Ver ruta a destino
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

      {/* Modal Cancelar con Motivo */}
      <Modal
        visible={modalCancelar}
        transparent
        animationType="fade"
        onRequestClose={() => setModalCancelar(false)}
      >
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#dc2626', marginBottom: 4 }}>
              ¿Por qué deseas cancelar?
            </Text>
            <Text style={{ fontSize: 12, color: '#4b5563', marginBottom: 12 }}>
              {esChofer
                ? 'Se avisará al pasajero y la ruta volverá a quedar disponible.'
                : 'Tu ruta quedará abierta para otro chofer sin tener que volver a escribirla.'}
            </Text>

            {MOTIVOS_CANCELACION.map((mot) => {
              const activa = motivoCancelSel === mot;
              return (
                <Pressable
                  key={mot}
                  onPress={() => setMotivoCancelSel(mot)}
                  style={{
                    paddingVertical: 10,
                    paddingHorizontal: 12,
                    borderRadius: 12,
                    marginBottom: 7,
                    borderWidth: 1.5,
                    borderColor: activa ? '#dc2626' : '#e5e7eb',
                    backgroundColor: activa ? '#fef2f2' : '#f9fafb',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: activa ? '#991b1b' : '#111827',
                    }}
                  >
                    {activa ? '● ' : '○ '}
                    {mot}
                  </Text>
                </Pressable>
              );
            })}

            <TextInput
              value={motivoCancelExtra}
              onChangeText={setMotivoCancelExtra}
              placeholder="Detalle adicional (opcional)..."
              style={[styles.modalInput, { fontSize: 14, marginTop: 4 }]}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable onPress={() => setModalCancelar(false)} style={styles.btnCancel}>
                <Text style={{ fontWeight: '700', color: '#6b7280' }}>Volver</Text>
              </Pressable>
              <Pressable
                onPress={confirmarCancelarConMotivo}
                disabled={cancelando}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  backgroundColor: '#dc2626',
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '800', color: '#fff' }}>
                  {cancelando ? 'Cancelando...' : 'Confirmar'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Contraoferta */}
      <Modal visible={modalOferta} transparent animationType="fade" onRequestClose={() => setModalOferta(false)}>
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#111827', marginBottom: 6 }}>Nueva Tarifa (S/)</Text>
            <TextInput
              value={nuevoPrecio}
              onChangeText={setNuevoPrecio}
              placeholder="Ej: 9"
              keyboardType="numeric"
              style={styles.modalInput}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Pressable onPress={() => setModalOferta(false)} style={styles.btnCancel}>
                <Text style={{ fontWeight: '700', color: '#6b7280' }}>Cancelar</Text>
              </Pressable>
              <Pressable onPress={enviarContraoferta} style={styles.btnConfirm}>
                <Text style={{ fontWeight: '700', color: '#fff' }}>Actualizar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Reporte */}
      <Modal visible={modalReporte} transparent animationType="fade" onRequestClose={() => setModalReporte(false)}>
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#ef4444', marginBottom: 6 }}>Reportar Incidencia</Text>
            <TextInput
              value={motivoReporte}
              onChangeText={setMotivoReporte}
              placeholder="Describe el motivo (se guardará copia del chat)..."
              multiline
              style={[styles.modalInput, { minHeight: 80, textAlignVertical: 'top' }]}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Pressable onPress={() => setModalReporte(false)} style={styles.btnCancel}>
                <Text style={{ fontWeight: '700', color: '#6b7280' }}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={enviarReporte}
                style={{ flex: 1, paddingVertical: 12, backgroundColor: '#ef4444', borderRadius: 12, alignItems: 'center' }}
              >
                <Text style={{ fontWeight: '700', color: '#fff' }}>Denunciar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Obligatorio para Calificar de 1 a 5 estrellas al Finalizar */}
      <Modal visible={modalCalificar} transparent animationType="slide">
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827', textAlign: 'center', marginBottom: 8 }}>
              Califica tu viaje
            </Text>
            <Text style={{ fontSize: 14, color: '#4b5563', textAlign: 'center', marginBottom: 20 }}>
              ¿Qué tal fue la atención de {nombreContraparte}? Tu calificación es anónima.
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, marginBottom: 24 }}>
              {[1, 2, 3, 4, 5].map((num) => (
                <Pressable key={num} onPress={() => setEstrellas(num)}>
                  <Star
                    color={estrellas >= num ? '#f59e0b' : '#d1d5db'}
                    size={36}
                    fill={estrellas >= num ? '#f59e0b' : 'transparent'}
                  />
                </Pressable>
              ))}
            </View>

            <Pressable
              onPress={confirmarFinalizarViaje}
              disabled={estrellas === 0}
              style={{
                backgroundColor: estrellas > 0 ? '#059669' : '#d1fae5',
                paddingVertical: 14,
                borderRadius: 12,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: estrellas > 0 ? '#fff' : '#059669', fontWeight: '800', fontSize: 15 }}>
                Confirmar y Cerrar
              </Text>
            </Pressable>

            <Pressable onPress={() => setModalCalificar(false)} style={{ marginTop: 16, alignItems: 'center' }}>
              <Text style={{ color: '#6b7280', fontWeight: '700' }}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topNavCard: {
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
  reportBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#fee2e2',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  placaCard: {
    backgroundColor: '#fff',
    marginHorizontal: 10,
    marginTop: 8,
    borderRadius: 14,
    padding: 12,
    borderWidth: 2,
    borderColor: '#f59e0b',
  },
  placaTitulo: { fontSize: 14, fontWeight: '900', color: '#111827' },
  placaNumero: {
    fontSize: 30,
    fontWeight: '900',
    color: '#111827',
    letterSpacing: 3,
    textAlign: 'center',
    backgroundColor: '#fef3c7',
    borderRadius: 10,
    paddingVertical: 6,
    marginVertical: 8,
  },
  placaAviso: { fontSize: 12, color: '#92400e', fontWeight: '700', marginBottom: 6 },
  placaBtn: { flex: 1, minHeight: 44, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  placaBtnTxt: { color: '#fff', fontWeight: '900', fontSize: 14 },
  securityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#d1fae5',
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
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
  tabText: { fontSize: 12, fontWeight: '700', color: '#9ca3af' },
  tabTextActivo: { color: '#fff' },
  bottomPanel: {
    flex: 1,
    backgroundColor: '#fff',
    minHeight: 0,
  },
  actionsRow: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingTop: 8,
    marginBottom: 6,
    gap: 4,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  btnPrimary: { backgroundColor: '#059669', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, alignItems: 'center' },
  btnOffer: { backgroundColor: '#fef3c7', paddingVertical: 8, paddingHorizontal: 8, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 2, borderWidth: 1, borderColor: '#fde68a' },
  btnDanger: { backgroundColor: '#fee2e2', paddingVertical: 8, paddingHorizontal: 8, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 2, borderWidth: 1, borderColor: '#fca5a5' },
  btnSuccess: { backgroundColor: '#059669', paddingVertical: 8, paddingHorizontal: 8, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 2 },
  bubble: { maxWidth: '80%', padding: 10, borderRadius: 14, marginBottom: 6 },
  bubbleMio: { alignSelf: 'flex-end', backgroundColor: '#059669' },
  bubbleOtro: { alignSelf: 'flex-start', backgroundColor: '#f3f4f6' },
  quickScroll: { paddingHorizontal: 12, maxHeight: 32, marginBottom: 4 },
  quickChip: { backgroundColor: '#d1fae5', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, marginRight: 6, height: 26 },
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
  dictadoBtn: {
    backgroundColor: '#d1fae5',
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    backgroundColor: '#f9fafb',
    borderRadius: 22,
    paddingHorizontal: 14,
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
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 24,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    width: '100%',
    maxWidth: 340,
  },
  modalInput: {
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    color: '#111827',
  },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    backgroundColor: '#f3f4f6',
    borderRadius: 12,
    alignItems: 'center',
  },
  btnConfirm: {
    flex: 1,
    paddingVertical: 12,
    backgroundColor: '#059669',
    borderRadius: 12,
    alignItems: 'center',
  },
  mapaInfoOverlay: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    gap: 8,
    elevation: 4,
  },
  mapaInfoText: {
    fontSize: 13,
    color: '#111827',
    textAlign: 'center',
    fontWeight: '700',
  },
});