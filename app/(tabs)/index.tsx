import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import {
  View,
  Text,
  Image,
  TextInput,
  Pressable,
  FlatList,
  Modal,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Platform,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  runTransaction,
  doc,
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
  addDoc,
  serverTimestamp,
  updateDoc,
  deleteDoc,
  orderBy,
  limit,
} from 'firebase/firestore';
import {
  MapPin,
  Navigation,
  Tag,
  Clock,
  Bike,
  X,
  Car,
  Star,
  Trash2,
  Lock,
  CheckCircle2,
  MessageCircle,
  Eye,
  EyeOff,
  Users,
  Zap,
  HelpCircle,
  ShieldCheck,
  Send,
  PlayCircle,
  BarChart3,
} from '@/components/iconos';
import { db, auth } from '@/lib/firebase';
import { obtenerDisponibilidadParadero } from '@/lib/metricas';
import { MapaZona, MapaSelector, MotoCercana, TAMBOGRANDE_DEFAULT } from '@/components/MapaZona';
import BannerInstalar from '@/components/BannerInstalar';
import { marcarPasoEmbudo } from '@/lib/embudo';
import { useCuentasVerificadas } from '@/hooks/useCuentasVerificadas';
import { SelloMini } from '@/components/SelloConfianza';
import { BotonComoNoCaer } from '@/components/TarjetaSeguridad';
import { useModoLiviano } from '@/lib/conexion';
import { abrirWhatsApp, mensajeCentral, registrarContacto, useCentralWhatsApp } from '@/lib/contacto';
import {
  CATEGORIA_AL_DIA,
  estaFijado,
  haceCuanto,
  infoTema,
  ordenarPorMovimiento,
  puntajeTema,
  totalComentarios,
  totalReacciones,
  esEncuesta,
} from '@/lib/aldia';
import PreguntaDelDia from '@/components/PreguntaDelDia';
import { marcarSeccion } from '@/lib/audiencia';
import TarjetaSorteo from '@/components/TarjetaSorteo';
import { imagenLigera } from '@/lib/conexion';
import { useAuthStore } from '@/store/useAuthStore';
import { useSoundAlerta } from '@/hooks/useSoundAlerta';
import { scheduleNotification } from '@/lib/notificaciones';
import { textoPrecio } from '@/lib/productos';
import { LIMITE_PENDIENTES, estaBloqueado, textoBloqueo } from '@/lib/confianza';

import type { Solicitud, Coordenada } from '@/types';

interface ContraOferta {
  id: string;
  solicitudId?: string;
  choferUid: string;
  choferNombre: string;
  choferPlan?: string;
  choferPlaca?: string;
  precio: number;
  calificacion: number;
  createdAt?: any;
}

const TIEMPO_EXPIRACION_SOLICITUD_MS = 12 * 60 * 1000;
const expiradasProcesadas = new Set<string>();

const ZONA_DEFAULT = {
  latitude: TAMBOGRANDE_DEFAULT.latitude,
  longitude: TAMBOGRANDE_DEFAULT.longitude,
  latitudeDelta: 0.025,
  longitudeDelta: 0.025,
};

const DESTINOS_FRECUENTES = [
  { id: 'tg_centro', nombre: 'Tambogrande Centro', lat: -4.9268, lng: -80.3435, tarifa: 7 },
  { id: 'mercado', nombre: 'Mercado Central', lat: -4.9284, lng: -80.3422, tarifa: 7 },
  { id: 'cp3_casa', nombre: 'CP3 / Sector Cólera', lat: -4.8925, lng: -80.3195, tarifa: 7 },
  { id: 'cp3_paradero', nombre: 'CP3 Paradero', lat: -4.895, lng: -80.3215, tarifa: 6 },
  { id: 'hualtaco', nombre: 'Hualtaco', lat: -4.903, lng: -80.328, tarifa: 5 },
  { id: 'cp2', nombre: 'CP2', lat: -4.911, lng: -80.334, tarifa: 3 },
  { id: 'vallecito', nombre: 'Vallecito', lat: -4.901, lng: -80.326, tarifa: 7 },
  { id: 'sanjuan', nombre: 'Valle de San Juan', lat: -4.881, lng: -80.308, tarifa: 8 },
  { id: 'yoque', nombre: 'Yoque Yupanqui', lat: -4.868, lng: -80.298, tarifa: 15 },
  { id: 'cp4', nombre: 'CP4 Bajo', lat: -4.872, lng: -80.301, tarifa: 8 },
  { id: 'cp11', nombre: 'CP11', lat: -4.865, lng: -80.295, tarifa: 9 },
  { id: 'cp12', nombre: 'CP12', lat: -4.858, lng: -80.288, tarifa: 9 },
];

// Rutas rápidas grandes del formulario (1 toque = destino + precio sugerido)
const IDS_RUTAS_RAPIDAS = ['tg_centro', 'mercado', 'hualtaco', 'cp2', 'vallecito', 'sanjuan', 'yoque'];
const RUTAS_RAPIDAS = IDS_RUTAS_RAPIDAS.map((id) => DESTINOS_FRECUENTES.find((d) => d.id === id)).filter(
  (d): d is (typeof DESTINOS_FRECUENTES)[number] => Boolean(d)
);
const PRECIOS_RAPIDOS = [3, 5, 7, 8, 10];

function tiempoRelativo(createdAt: any): string {
  const ms = createdAt?.seconds ? createdAt.seconds * 1000 : 0;
  if (!ms) return 'ahora';
  const minutos = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (minutos < 1) return 'ahora';
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  return `hace ${Math.round(horas / 24)} d`;
}

const MOTIVOS_CANCELACION_SOLICITUD = [
  'Tarifa muy alta',
  'No acordamos en el chat',
  'Chofer demora mucho',
  'Cambié de opinión / otro motivo',
];

const GUIA_CONTENIDO = {
  pasajeros: [
    {
      titulo: '1. Pide mototaxi con GPS exacto',
      desc: 'Toca "Pedir mototaxi", activa tu GPS con un botón, elige tu destino en Tambogrande o los caseríos y propón tu tarifa.',
    },
    {
      titulo: '2. Viaje compartido o Viaje solo',
      desc: 'Elige "Viaje compartido (más barato)" si vas en ruta troncal (CP3 - Hualtaco - CP2 - Tambogrande) para pagar tarifa económica, o "Viaje solo (más rápido)" para ir directo sin esperar.',
    },
    {
      titulo: '3. Encargos y Tienda Local',
      desc: 'Activa "Encargo" para pedir cosas sin viajar. En la pestaña Tienda puedes pedir comida o abarrotes con tu DNI y ver qué locales están abiertos.',
    },
  ],
  choferes: [
    {
      titulo: '1. Llena tu mototaxi sin perder tiempo',
      desc: 'Usa el selector "Asientos libres en moto" (1 o 2 cupos) cuando vayas rumbo a Tambogrande para sumar pasajeros en el camino.',
    },
    {
      titulo: '2. Ventaja de 15s y 30s por Rango',
      desc: 'Arrancas con 30 días gratis. Los rangos Platino reciben rutas 15s antes, y Oro / Premium las ven al instante (30s antes) y aparecen #1 en ofertas.',
    },
    {
      titulo: '3. Modo Sin Señal (CP11 / CP12)',
      desc: 'Al aceptar un viaje se genera un PIN de 4 dígitos. Si se va la señal en zonas rurales, puedes cerrar la carrera igual y se sincroniza al volver.',
    },
  ],
  tiendas: [
    {
      titulo: '1. Interruptor Abierto / Cerrado',
      desc: 'Desde tu Perfil puedes abrir o cerrar tu negocio en un toque. Cuando cierras, tus productos salen en gris para evitar pedidos fuera de horario.',
    },
    {
      titulo: '2. Bandeja Digital (Adiós al cuaderno)',
      desc: 'En "Mis Pedidos" recibes cada reserva ordenada con cantidad, total en soles, DNI de 8 dígitos y caserío de entrega.',
    },
    {
      titulo: '3. Anuncios Modo Flash (24 horas)',
      desc: 'Toca el botón amarillo "Flash" en Tienda para destacar tus ofertas arriba de todos por 24 horas (gratis en planes Oro/Premium o S/ 3 con Yape).',
    },
  ],
  seguridad: [
    {
      titulo: '1. Verifica siempre la placa',
      desc: 'Antes de subir a la mototaxi, confirma que la placa coincida con la tarjeta del viaje en curso.',
    },
    {
      titulo: '2. Mural Comunal Seguro',
      desc: 'En el Mural está prohibido publicar teléfonos personales o enlaces. Toda coordinación de chambas o avisos es visible y segura dentro de la app.',
    },
    {
      titulo: '3. Burbuja flotante de viaje',
      desc: 'Si sales del chat mientras viajas, una burbuja verde flotante te avisará si llegan mensajes nuevos para volver con un toque.',
    },
  ],
};

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

function getPesoPlanChofer(plan?: string): number {
  const p = (plan || 'plata').toLowerCase();
  if (p === 'premium') return 4;
  if (p === 'oro') return 3;
  if (p === 'platino') return 2;
  return 1;
}

function getEtiquetaPlanChofer(plan?: string): string {
  const p = (plan || 'plata').toLowerCase();
  if (p === 'premium') return '💎 VIP';
  if (p === 'oro') return '🥇 Oro';
  if (p === 'platino') return '💠 Platino';
  return '';
}

function calcularDistanciaHaversine(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatearDistancia(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

async function obtenerNombreLugar(lat: number, lng: number): Promise<string> {
  for (const d of DESTINOS_FRECUENTES) {
    if (calcularDistanciaHaversine(lat, lng, d.lat, d.lng) < 0.45) {
      return d.nombre;
    }
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=17`,
      {
        headers: { 'User-Agent': 'TamboRutaApp/1.0' },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    const json = await resp.json();
    const addr = json?.address || {};
    const calle = addr.road || addr.pedestrian || addr.neighbourhood || '';
    const sector =
      addr.suburb || addr.village || addr.hamlet || addr.town || addr.city || 'Tambogrande';
    if (calle && sector && calle !== sector) return `${calle}, ${sector}`;
    if (sector) return `Sector ${sector}`;
  } catch {}
  return 'Punto marcado en mapa (Tambogrande)';
}

async function geocodificarTextoDestino(textoDestino: string): Promise<Coordenada | null> {
  const limpio = textoDestino.trim().toLowerCase();
  if (!limpio) return null;

  if (
    limpio === 'tambogrande' ||
    limpio.includes('tambogrande centro') ||
    limpio.includes('tambogrande central') ||
    limpio.includes('plaza de tambogrande')
  ) {
    return { latitude: TAMBOGRANDE_DEFAULT.latitude, longitude: TAMBOGRANDE_DEFAULT.longitude };
  }

  for (const d of DESTINOS_FRECUENTES) {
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

function mensajeErrorAceptacion(e: any): string {
  const code = String(e?.code || '');
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return 'Sin conexión estable. Revisa tu señal: si la carrera llegó a confirmarse, se abrirá sola.';
  }
  return e?.message ?? 'No se pudo procesar.';
}

function getCreacionSolicitudMs(item: Solicitud): number {
  const s = item as any;
  if (s.creadoTimestamp) return Number(s.creadoTimestamp);
  if (s.createdAt?.seconds) return Number(s.createdAt.seconds) * 1000;
  return 0;
}

export default function RutasScreen() {
  const storeUser = useAuthStore((s: any) => s.user);
  const uid = storeUser?.uid || auth.currentUser?.uid;
  const router = useRouter();
  // 🛡️ Choferes verificados en persona (placa y DNI) por TamboRuta
  const choferesVerificados = useCuentasVerificadas('chofer');
  const { reproducir } = useSoundAlerta();

  const [modalBienvenida, setModalBienvenida] = useState(false);
  const [modalAyuda, setModalAyuda] = useState(false);
  const [tabGuia, setTabGuia] = useState<'pasajeros' | 'choferes' | 'tiendas' | 'seguridad'>(
    'pasajeros'
  );
  const [mensajeSupervisor, setMensajeSupervisor] = useState('');

  const [videoPromo, setVideoPromo] = useState<{ videoUrl: string; clave: string } | null>(null);
  const [modalVideoPromo, setModalVideoPromo] = useState(false);

  const [encuesta, setEncuesta] = useState<any>(null);
  const [modalEncuesta, setModalEncuesta] = useState(false);
  const [opcionEncuestaSel, setOpcionEncuestaSel] = useState<string | null>(null);
  const [respuestaEncuestaAbierta, setRespuestaEncuestaAbierta] = useState('');

  const [solicitudesRaw, setSolicitudesRaw] = useState<Solicitud[]>([]);
  const [ahoraTick, setAhoraTick] = useState(() => Date.now());
  const [filtroLista, setFiltroLista] = useState<'todas' | 'compartidos' | 'mandados' | 'mias'>(
    'todas'
  );
  const [mostrarMapaRadar, setMostrarMapaRadar] = useState(true);
  // 🪶 Modo liviano (señal lenta o ahorro de datos): el mapa empieza oculto
  const { liviano: modoLiviano } = useModoLiviano();
  const mapaAjustadoRef = useRef(false);
  useEffect(() => {
    if (modoLiviano && !mapaAjustadoRef.current) {
      mapaAjustadoRef.current = true;
      setMostrarMapaRadar(false);
    }
  }, [modoLiviano]);
  const [centroRadar, setCentroRadar] = useState<Coordenada>({
    latitude: TAMBOGRANDE_DEFAULT.latitude,
    longitude: TAMBOGRANDE_DEFAULT.longitude,
  });
  const [etiquetaRadar, setEtiquetaRadar] = useState<string>('');
  const [ubicandoRadar, setUbicandoRadar] = useState(false);

  const [ofertasFlashHome, setOfertasFlashHome] = useState<any[]>([]);
  // Novedades reales para la portada (Tienda + Mural)
  const [novedadesProductos, setNovedadesProductos] = useState<any[]>([]);
  const [novedadesMural, setNovedadesMural] = useState<any[]>([]);
  // 🔥 Al Día: temas aprobados vigentes (tarjeta propia, separada de las tiendas)
  const [temasAlDia, setTemasAlDia] = useState<any[]>([]);
  // 📊 La pregunta de hoy va en su propia tarjeta; la de Al Día muestra los temas normales
  const preguntaHoy = temasAlDia.find((t) => esEncuesta(t)) || null;
  const temasNormales = temasAlDia.filter((t) => !esEncuesta(t));
  const temaDestacado = temasNormales[0] || null;
  // Formulario simplificado: opciones extra plegadas y envío sin duplicados
  const [mostrarMasOpciones, setMostrarMasOpciones] = useState(false);
  const [enviandoSolicitud, setEnviandoSolicitud] = useState(false);
  const enviandoSolicitudRef = useRef(false);
  const [indiceFlash, setIndiceFlash] = useState(0);

  const [viajeActivo, setViajeActivo] = useState<{
    id: string;
    contraparte: string;
    precio: number;
  } | null>(null);
  const [mensajesSinLeer, setMensajesSinLeer] = useState(0);

  const [cuposLibresChofer, setCuposLibresChofer] = useState<number>(0);

  const [motosEnLinea, setMotosEnLinea] = useState<MotoCercana[]>([]);
  const [modalNuevo, setModalNuevo] = useState(false);
  const [modalMapaDestino, setModalMapaDestino] = useState(false);
  const [modalOfertas, setModalOfertas] = useState<Solicitud | null>(null);
  const [ofertas, setOfertas] = useState<ContraOferta[]>([]);
  // Ofertas de choferes por pedido propio (en tiempo real, sin abrir el modal)
  const [conteoOfertas, setConteoOfertas] = useState<Record<string, number>>({});
  const [ofertasVistas, setOfertasVistas] = useState<Record<string, number>>({});
  const conteoOfertasPrevRef = useRef<Record<string, number> | null>(null);
  const filtroInicialAplicadoRef = useRef(false);

  // Máximo una ventana emergente al abrir: bienvenida -> encuesta -> video
  const [ventanaInicial, setVentanaInicial] = useState<
    'bienvenida' | 'encuesta' | 'video' | 'ninguna' | null
  >(null);
  const [fuentesVentanas, setFuentesVentanas] = useState({
    bienvenida: false,
    encuesta: false,
    video: false,
  });
  const montajeMsRef = useRef(Date.now());
  const [modalContraofertar, setModalContraofertar] = useState<Solicitud | null>(null);
  const [precioContraoferta, setPrecioContraoferta] = useState('');

  const [solicitudACancelar, setSolicitudACancelar] = useState<Solicitud | null>(null);
  const [motivoSolSel, setMotivoSolSel] = useState(MOTIVOS_CANCELACION_SOLICITUD[0]);
  const [motivoSolExtra, setMotivoSolExtra] = useState('');

  const [loading, setLoading] = useState(true);
  const [timeoutActivo, setTimeoutActivo] = useState(false);
  const [aceptandoId, setAceptandoId] = useState<string | null>(null);
  const [buscandoNombreLugar, setBuscandoNombreLugar] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);
  const [avisoEnvioRuta, setAvisoEnvioRuta] = useState<string | null>(null);

  const [origenTexto, setOrigenTexto] = useState('');
  const [destino, setDestino] = useState('');
  const [referencia, setReferencia] = useState('');
  const [precio, setPrecio] = useState('6');
  const [esMandado, setEsMandado] = useState(false);
  const [modalidadViaje, setModalidadViaje] = useState<'compartido' | 'solo'>('compartido');
  const [cantidadPasajeros, setCantidadPasajeros] = useState<1 | 2 | 3>(1);
  const [tieneBorradorRuta, setTieneBorradorRuta] = useState(false);

  const [origen, setOrigen] = useState<Coordenada | null>(null);
  const [destinoCoord, setDestinoCoord] = useState<Coordenada | null>(null);
  const [regionActual, setRegionActual] = useState(ZONA_DEFAULT);
  const [ubicando, setUbicando] = useState(false);
  const [perfil, setPerfil] = useState<any>(null);
  const prevVisibleCountRef = useRef(0);

  useEffect(() => {
    if (!uid) return;
    const unsub = onSnapshot(doc(db, 'usuarios', uid), (snap) => {
      const data = snap.data() || null;
      setPerfil(data);
      if (typeof data?.cuposLibres === 'number') {
        setCuposLibresChofer(data.cuposLibres);
      }
      if (data?.rol === 'chofer') setTabGuia('choferes');
      else if (data?.rol === 'tienda') setTabGuia('tiendas');
    });
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    const timer = setInterval(() => setAhoraTick(Date.now()), 3000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const cargarFlash = async () => {
      try {
        const qFlash = query(collection(db, 'productos'), where('flash', '==', true));
        const snap = await getDocs(qFlash);
        const ahora = Date.now();
        const vigentes: any[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          if (data.activo !== false && (!data.flashExpiraEn || data.flashExpiraEn > ahora)) {
            vigentes.push({ id: d.id, ...data });
          }
        });
        setOfertasFlashHome(vigentes);
        setIndiceFlash(0);
      } catch {}
    };
    cargarFlash();
    const intervalFlash = setInterval(cargarFlash, 45000);
    return () => clearInterval(intervalFlash);
  }, []);

  // Novedades de portada: últimos productos de Tienda y avisos vigentes del Mural (lectura pública)
  useEffect(() => {
    let activo = true;
    const cargarNovedades = async () => {
      try {
        const snapProd = await getDocs(
          query(collection(db, 'productos'), orderBy('createdAt', 'desc'), limit(10))
        );
        if (!activo) return;
        const prods = snapProd.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((p) => p.activo !== false && p.nombre);
        setNovedadesProductos(prods.slice(0, 6));
      } catch {}
      try {
        const snapMural = await getDocs(
          query(
            collection(db, 'mural'),
            where('tipo', '==', 'comunidad'),
            where('estado', '==', 'abierta')
          )
        );
        if (!activo) return;
        const ahora = Date.now();
        const avisos = snapMural.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((a) => typeof a.expiraEn !== 'number' || a.expiraEn > ahora)
          .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        // Al Día va en su propia tarjeta: nunca mezclado con productos ni tiendas
        setNovedadesMural(avisos.filter((a) => a.categoria !== CATEGORIA_AL_DIA).slice(0, 4));
        // Fijado primero; luego "Lo más 🔥 de hoy" (reacciones + comentarios reales)
        setTemasAlDia(ordenarPorMovimiento(avisos.filter((a) => a.categoria === CATEGORIA_AL_DIA)));
      } catch {}
    };
    cargarNovedades();
    const intervalo = setInterval(cargarNovedades, 120000);
    return () => {
      activo = false;
      clearInterval(intervalo);
    };
  }, []);

  const rolActual = (perfil?.rol || storeUser?.rol) as string | undefined;
  const esChofer = rolActual === 'chofer';
  const esClienteOtienda =
    rolActual === 'pasajero' || rolActual === 'cliente' || rolActual === 'tienda';
  const disponibilidadCP3 = obtenerDisponibilidadParadero(motosEnLinea.length);
  // 📲 Central de mototaxis por WhatsApp: solo si no hay choferes conectados y el Admin la configuró
  const central = useCentralWhatsApp();
  const ofrecerCentral = Boolean(central) && motosEnLinea.length === 0;
  const pedirACentral = (conDatosDelFormulario: boolean) => {
    if (!central) return;
    registrarContacto('central_whatsapp');
    const zona = perfil?.caserio || storeUser?.caserio || '';
    abrirWhatsApp(
      central.whatsapp,
      mensajeCentral(
        conDatosDelFormulario
          ? {
              origen: origenTexto || zona,
              destino,
              precio,
              modalidad: modalidadViaje,
              nombre: perfil?.nombre || storeUser?.nombre,
            }
          : { origen: zona, nombre: perfil?.nombre || storeUser?.nombre }
      )
    );
  };

  const planChofer = (perfil?.plan || 'plata').toLowerCase();
  const retrasoSegundosChofer =
    planChofer === 'premium' || planChofer === 'oro' ? 0 : planChofer === 'platino' ? 15 : 30;

  const membresiaVencida =
    esChofer && (!perfil?.fechaVencimiento || perfil.fechaVencimiento < Date.now());
  const cuentaEnRevision = esChofer && perfil?.estadoMembresia === 'pendiente';
  const montoRenovacion = 'S/ 10.00';

  const gananciaHoy = Number(perfil?.gananciaHoy || 0);
  const metaDiaria = 50;
  const progresoMeta = Math.min(100, Math.round((gananciaHoy / metaDiaria) * 100));

  // Pasajeros y tiendas ven primero "Mis pedidos"; los choferes mantienen la lista pública
  useEffect(() => {
    if (filtroInicialAplicadoRef.current) return;
    if (!uid || !rolActual) return;
    filtroInicialAplicadoRef.current = true;
    if (!esChofer) setFiltroLista('mias');
  }, [uid, rolActual, esChofer]);

  const actualizarCuposChofer = async (nuevosCupos: number) => {
    setCuposLibresChofer(nuevosCupos);
    if (!uid) return;
    await updateDoc(doc(db, 'usuarios', uid), { cuposLibres: nuevosCupos }).catch(() => {});
  };

  const ubicarEnMapaPrincipal = async () => {
    if (ubicandoRadar) return;
    setUbicandoRadar(true);
    try {
      if (Platform.OS === 'web') {
        if (!navigator.geolocation) {
          mostrarAlerta('GPS no disponible', 'Tu navegador no soporta geolocalización.');
          setUbicandoRadar(false);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            const coord = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            };
            setCentroRadar(coord);
            setOrigen(coord);
            const lugar = await obtenerNombreLugar(coord.latitude, coord.longitude);
            setEtiquetaRadar(`Estás en: ${lugar}`);
            setUbicandoRadar(false);
          },
          () => {
            mostrarAlerta('GPS inactivo', 'Activa la ubicación del celular o navegador.');
            setUbicandoRadar(false);
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      } else {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          mostrarAlerta('Permiso GPS', 'Concede permiso de ubicación para ver dónde estás.');
          setUbicandoRadar(false);
          return;
        }
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const coord = {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        };
        setCentroRadar(coord);
        setOrigen(coord);
        const lugar = await obtenerNombreLugar(coord.latitude, coord.longitude);
        setEtiquetaRadar(`Estás en: ${lugar}`);
        setUbicandoRadar(false);
      }
    } catch {
      setUbicandoRadar(false);
    }
  };

  useEffect(() => {
    const cargarMotos = async () => {
      try {
        const q = query(
          collection(db, 'usuarios'),
          where('rol', '==', 'chofer'),
          where('enLinea', '==', true)
        );
        const snap = await getDocs(q);
        const activas: MotoCercana[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          const vigente = data.fechaVencimiento && data.fechaVencimiento > Date.now();
          if (vigente && typeof data.lat === 'number' && typeof data.lng === 'number') {
            activas.push({
              id: d.id,
              nombre: data.nombre || 'Chofer',
              latitude: data.lat,
              longitude: data.lng,
            });
          }
        });
        setMotosEnLinea(activas);
      } catch {}
    };
    cargarMotos();
    const intervalMotos = setInterval(cargarMotos, 45000);
    return () => clearInterval(intervalMotos);
  }, []);

  useEffect(() => {
    const marcarFuente = (fuente: 'bienvenida' | 'encuesta' | 'video') =>
      setFuentesVentanas((prev) => (prev[fuente] ? prev : { ...prev, [fuente]: true }));

    AsyncStorage.getItem('tamboruta_onboarding_visto')
      .then((visto) => {
        if (!visto) setModalBienvenida(true);
      })
      .finally(() => marcarFuente('bienvenida'));

    const unsubVideo = onSnapshot(
      doc(db, 'configuracion', 'video_promo'),
      (snap) => {
        if (!snap.exists()) {
          marcarFuente('video');
          return;
        }
        const data = snap.data() as any;
        if (data.activo && data.videoUrl) {
          const clave = `video_no_mostrar_${data.videoUrl.slice(-24)}`;
          AsyncStorage.getItem(clave)
            .then((oculto) => {
              if (!oculto) {
                setVideoPromo({ videoUrl: data.videoUrl, clave });
                setModalVideoPromo(true);
              }
            })
            .finally(() => marcarFuente('video'));
        } else {
          marcarFuente('video');
        }
      },
      () => marcarFuente('video')
    );

    const qEnc = query(collection(db, 'encuestas'), where('activa', '==', true));
    const unsubEnc = onSnapshot(
      qEnc,
      (snapshot) => {
        if (snapshot.empty) {
          marcarFuente('encuesta');
          return;
        }
        const enc = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() } as any;
        const yaParticipo =
          uid &&
          ((enc.tipo === 'abierta' && enc.respuestas && enc.respuestas[uid]) ||
            (enc.tipo !== 'abierta' && enc.votos && enc.votos[uid]));
        if (yaParticipo) {
          marcarFuente('encuesta');
          return;
        }

        AsyncStorage.getItem(`encuesta_no_mostrar_${enc.id}`)
          .then((oculto) => {
            if (!oculto) {
              setEncuesta(enc);
              setOpcionEncuestaSel(null);
              setRespuestaEncuestaAbierta('');
              setModalEncuesta(true);
            }
          })
          .finally(() => marcarFuente('encuesta'));
      },
      () => marcarFuente('encuesta')
    );

    return () => {
      unsubVideo();
      unsubEnc();
    };
  }, [uid]);

  // Elige UNA sola ventana al abrir, cuando ya respondieron las 3 fuentes (o tras 4 s)
  useEffect(() => {
    if (ventanaInicial !== null) return;
    const decidir = () => {
      if (modalBienvenida) setVentanaInicial('bienvenida');
      else if (modalEncuesta && encuesta) setVentanaInicial('encuesta');
      else if (modalVideoPromo && videoPromo) setVentanaInicial('video');
      else setVentanaInicial('ninguna');
    };
    if (fuentesVentanas.bienvenida && fuentesVentanas.encuesta && fuentesVentanas.video) {
      decidir();
      return;
    }
    const restante = Math.max(0, 4000 - (Date.now() - montajeMsRef.current));
    const t = setTimeout(decidir, restante);
    return () => clearTimeout(t);
  }, [
    ventanaInicial,
    fuentesVentanas,
    modalBienvenida,
    modalEncuesta,
    encuesta,
    modalVideoPromo,
    videoPromo,
  ]);

  const enviarVotoEncuesta = async () => {
    if (!encuesta) return;
    if (encuesta.tipo === 'abierta') {
      if (!respuestaEncuestaAbierta.trim()) {
        mostrarAlerta('Escribe tu respuesta', 'Comparte tu opinión antes de enviar.');
        return;
      }
      try {
        if (uid) {
          await updateDoc(doc(db, 'encuestas', encuesta.id), {
            [`respuestas.${uid}`]: respuestaEncuestaAbierta.trim(),
          });
        }
        await AsyncStorage.setItem(`encuesta_no_mostrar_${encuesta.id}`, 'true');
        setModalEncuesta(false);
        reproducir('exito');
        mostrarAlerta('¡Gracias por opinar!', 'Tu respuesta ayuda a mejorar TamboRuta.');
      } catch {
        setModalEncuesta(false);
      }
    } else {
      if (!opcionEncuestaSel) {
        mostrarAlerta('Elige una opción', 'Selecciona una alternativa antes de enviar.');
        return;
      }
      try {
        if (uid) {
          await updateDoc(doc(db, 'encuestas', encuesta.id), {
            [`votos.${uid}`]: opcionEncuestaSel,
          });
        }
        await AsyncStorage.setItem(`encuesta_no_mostrar_${encuesta.id}`, 'true');
        setModalEncuesta(false);
        reproducir('exito');
        mostrarAlerta('¡Gracias por opinar!', 'Tu voto ayuda a mejorar TamboRuta.');
      } catch {
        setModalEncuesta(false);
      }
    }
  };

  const enviarSoporte = async () => {
    if (!mensajeSupervisor.trim()) {
      mostrarAlerta('Escribe tu consulta', 'Detalla en qué podemos ayudarte antes de enviar.');
      return;
    }
    await addDoc(collection(db, 'soporte_supervisor'), {
      uid: uid || '',
      nombre: perfil?.nombre || storeUser?.nombre || 'Invitado / Usuario',
      mensaje: mensajeSupervisor.trim(),
      fecha: serverTimestamp(),
      atendido: false,
    });
    setMensajeSupervisor('');
    setModalAyuda(false);
    mostrarAlerta('Enviado al Supervisor', 'Hemos recibido tu consulta y te responderemos pronto.');
  };

  const distanciaKm =
    origen && destinoCoord
      ? calcularDistanciaHaversine(
          origen.latitude,
          origen.longitude,
          destinoCoord.latitude,
          destinoCoord.longitude
        )
      : null;

  const detectarUbicacion = async (silencioso = false) => {
    if (ubicando) return;
    setUbicando(true);
    try {
      if (Platform.OS === 'web') {
        if (!navigator.geolocation) {
          setUbicando(false);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const coord = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            };
            setOrigen(coord);
            setCentroRadar(coord);
            setRegionActual({
              latitude: coord.latitude,
              longitude: coord.longitude,
              latitudeDelta: 0.015,
              longitudeDelta: 0.015,
            });
            setOrigenTexto((prev) => prev || perfil?.caserio || 'Ubicación GPS activa');
            setUbicando(false);
          },
          () => setUbicando(false),
          { enableHighAccuracy: true, timeout: 8000 }
        );
      } else {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          if (!silencioso) {
            mostrarAlerta(
              'Permiso GPS',
              'Activa la ubicación de tu celular para enviar tus coordenadas al chofer.'
            );
          }
          setUbicando(false);
          return;
        }
        let loc = await Location.getLastKnownPositionAsync({});
        if (!loc) {
          loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
        }
        if (loc) {
          const coord = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
          };
          setOrigen(coord);
          setCentroRadar(coord);
          setRegionActual({
            latitude: coord.latitude,
            longitude: coord.longitude,
            latitudeDelta: 0.015,
            longitudeDelta: 0.015,
          });
          setOrigenTexto((prev) => prev || perfil?.caserio || 'Ubicación GPS activa');
        } else if (!silencioso) {
          mostrarAlerta('GPS débil', 'No se pudo leer el satélite aún. Intenta de nuevo.');
        }
        setUbicando(false);
      }
    } catch {
      setUbicando(false);
    }
  };

  const cargarBorradorRuta = async () => {
    try {
      const raw = await AsyncStorage.getItem('tamboruta_ultima_ruta_borrador');
      if (!raw) {
        setTieneBorradorRuta(false);
        return;
      }
      const b = JSON.parse(raw);
      setTieneBorradorRuta(true);
      if (b.caserio) setOrigenTexto(String(b.caserio));
      if (b.destino) setDestino(String(b.destino));
      if (b.referencia) setReferencia(String(b.referencia));
      if (b.precio) setPrecio(String(b.precio));
      if (typeof b.esMandado === 'boolean') setEsMandado(b.esMandado);
      if (b.modalidad === 'solo' || b.modalidad === 'compartido') setModalidadViaje(b.modalidad);
      if (b.cupos === 1 || b.cupos === 2 || b.cupos === 3) setCantidadPasajeros(b.cupos);
      if (b.esMandado === true || b.cupos === 2 || b.cupos === 3) setMostrarMasOpciones(true);
      if (typeof b.origenLat === 'number' && typeof b.origenLng === 'number') {
        setOrigen({ latitude: b.origenLat, longitude: b.origenLng });
      }
      if (typeof b.destinoLat === 'number' && typeof b.destinoLng === 'number') {
        setDestinoCoord({ latitude: b.destinoLat, longitude: b.destinoLng });
      }
    } catch {}
  };

  const limpiarFormularioRuta = () => {
    setOrigenTexto('');
    setDestino('');
    setReferencia('');
    setPrecio('6');
    setEsMandado(false);
    setModalidadViaje('compartido');
    setCantidadPasajeros(1);
    setMostrarMasOpciones(false);
    setOrigen(null);
    setDestinoCoord(null);
  };

  const abrirModalNuevaRuta = async () => {
    // Modo Mirón: cualquiera puede llenar el pedido; la cuenta se pide al enviarlo
    setModalNuevo(true);
    marcarSeccion('mototaxis');
    await cargarBorradorRuta();
    detectarUbicacion(true);
  };

  const seleccionarDestinoFrecuente = (item: (typeof DESTINOS_FRECUENTES)[number]) => {
    const coord = { latitude: item.lat, longitude: item.lng };
    setDestino(item.nombre);
    setDestinoCoord(coord);
    setRegionActual({
      latitude: item.lat,
      longitude: item.lng,
      latitudeDelta: 0.018,
      longitudeDelta: 0.018,
    });
    const base = item.tarifa;
    const extraMandado = esMandado ? 2 : 0;
    const extraSolo = modalidadViaje === 'solo' ? 2 : 0;
    setPrecio(String(base + extraMandado + extraSolo));
  };

  const toggleModoMandado = () => {
    const nuevo = !esMandado;
    setEsMandado(nuevo);
    const actual = Number(precio) || 6;
    setPrecio(String(nuevo ? actual + 2 : Math.max(2, actual - 2)));
  };

  const cambiarModalidadViaje = (nuevaMod: 'compartido' | 'solo') => {
    if (nuevaMod === modalidadViaje) return;
    setModalidadViaje(nuevaMod);
    const actual = Number(precio) || 6;
    setPrecio(String(nuevaMod === 'solo' ? actual + 2 : Math.max(2, actual - 2)));
  };

  const ajustarPrecio = (delta: number) => {
    const actual = Number(precio) || 3;
    setPrecio(String(Math.max(2, actual + delta)));
  };

  useEffect(() => {
    // firestore.rules exige sesión para leer solicitudes: sin cuenta no se escucha,
    // y al iniciar sesión se vuelve a suscribir (antes podía quedar vacía).
    if (!uid) {
      setSolicitudesRaw([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const q = query(collection(db, 'solicitudes'), where('estado', '==', 'abierta'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const lista: Solicitud[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          lista.push({ id: d.id, ...data });
        });
        lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setSolicitudesRaw(lista);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return unsub;
  }, [uid]);

  useEffect(() => {
    solicitudesRaw.forEach((item) => {
      const creadoMs = getCreacionSolicitudMs(item);
      if (!creadoMs) return;
      if (ahoraTick - creadoMs >= TIEMPO_EXPIRACION_SOLICITUD_MS && !expiradasProcesadas.has(item.id)) {
        expiradasProcesadas.add(item.id);
        // Se marca como "expirada" (no se borra) para que el Pulso del Admin cuente
        // todos los pedidos reales. Si falla, se intenta borrar como antes.
        updateDoc(doc(db, 'solicitudes', item.id), {
          estado: 'expirada',
          expiradaEn: serverTimestamp(),
        }).catch(() => {
          deleteDoc(doc(db, 'solicitudes', item.id)).catch(() => {});
        });
      }
    });
  }, [solicitudesRaw, ahoraTick]);

  const solicitudesVigentes = solicitudesRaw.filter((item) => {
    const creadoMs = getCreacionSolicitudMs(item);
    if (!creadoMs) return true;
    return ahoraTick - creadoMs < TIEMPO_EXPIRACION_SOLICITUD_MS;
  });

  const solicitudes = solicitudesVigentes.filter((item) => {
    if (!esChofer) return true;
    if (retrasoSegundosChofer === 0) return true;
    const creadoMs = getCreacionSolicitudMs(item);
    if (!creadoMs) return true;
    const segundosTranscurridos = (ahoraTick - creadoMs) / 1000;
    return segundosTranscurridos >= retrasoSegundosChofer;
  });

  useEffect(() => {
    if (esChofer && !membresiaVencida && solicitudes.length > prevVisibleCountRef.current) {
      reproducir('solicitud');
      scheduleNotification('Nueva Solicitud', 'Un pasajero solicita ruta hacia Tambogrande/Anexos.');
    }
    prevVisibleCountRef.current = solicitudes.length;
  }, [solicitudes.length, esChofer, membresiaVencida, reproducir]);

  useEffect(() => {
    if (!modalOfertas) {
      setOfertas([]);
      return;
    }
    const q = query(
      collection(db, 'contraofertas'),
      where('solicitudId', '==', modalOfertas.id)
    );
    const unsub = onSnapshot(q, (snap) => {
      const lista: ContraOferta[] = [];
      snap.forEach((d) => {
        const data = d.data() as any;
        lista.push({ id: d.id, ...data });
      });
      lista.sort((a, b) => {
        const diffRango = getPesoPlanChofer(b.choferPlan) - getPesoPlanChofer(a.choferPlan);
        if (diffRango !== 0) return diffRango;
        return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
      });
      setOfertas(lista);
      // El sonido/vibración ahora lo emite el listener global de ofertas (evita duplicados)
    });
    return unsub;
  }, [modalOfertas]);

  const idsMisPedidos = uid
    ? solicitudesRaw
        .filter((x) => x.clienteUid === uid)
        .map((x) => x.id)
        .sort()
        .slice(0, 30)
    : [];
  const claveMisPedidos = idsMisPedidos.join(',');

  useEffect(() => {
    if (esChofer || !claveMisPedidos) {
      setConteoOfertas({});
      return;
    }
    const ids = claveMisPedidos.split(',');
    const q = query(collection(db, 'contraofertas'), where('solicitudId', 'in', ids));
    const unsub = onSnapshot(q, (snap) => {
      const conteo: Record<string, number> = {};
      snap.forEach((d) => {
        const solId = (d.data() as any).solicitudId as string;
        if (solId) conteo[solId] = (conteo[solId] ?? 0) + 1;
      });
      const prev = conteoOfertasPrevRef.current;
      const hayNueva =
        prev !== null &&
        !snap.metadata.fromCache &&
        Object.keys(conteo).some((id) => conteo[id] > (prev[id] ?? 0));
      conteoOfertasPrevRef.current = conteo;
      setConteoOfertas(conteo);

      if (hayNueva) {
        reproducir('oferta');
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        scheduleNotification('Nueva oferta', 'Un chofer te ofreció precio para tu pedido.');
      }
    });
    return () => unsub();
  }, [claveMisPedidos, esChofer, reproducir]);

  // Al abrir "Ofertas de choferes" de un pedido, sus ofertas cuentan como vistas
  useEffect(() => {
    if (!modalOfertas) return;
    const total = conteoOfertas[modalOfertas.id] ?? 0;
    setOfertasVistas((prev) =>
      prev[modalOfertas.id] === total ? prev : { ...prev, [modalOfertas.id]: total }
    );
  }, [modalOfertas, conteoOfertas]);

  useEffect(() => {
    if (!uid) return;
    const campoUid = esChofer ? 'choferUid' : 'clienteUid';
    const q = query(
      collection(db, 'chats'),
      where(campoUid, '==', uid),
      where('estado', '==', 'en_curso')
    );

    const unsub = onSnapshot(q, async (snap) => {
      if (snap.empty) {
        setViajeActivo(null);
        setMensajesSinLeer(0);
        return;
      }
      const chatDoc = snap.docs[0];
      const data = chatDoc.data() as any;
      const placaChofer = String(data.choferPlaca || data.placa || '').trim();

      setViajeActivo({
        id: chatDoc.id,
        contraparte: esChofer
          ? 'Pasajero'
          : placaChofer
            ? `Placa ${placaChofer}`
            : 'Unidad en ruta',
        precio: data.precioAcordado ?? data.precio ?? 0,
      });

      const claveAuto = `chat_auto_abierto_${chatDoc.id}`;
      const yaAbierto = await AsyncStorage.getItem(claveAuto);
      if (!yaAbierto) {
        await AsyncStorage.setItem(claveAuto, '1');
        scheduleNotification('Viaje Aceptado', '¡Tu ruta está en curso!');
        router.push(`/viaje/${chatDoc.id}` as any);
      }
    });

    return () => unsub();
  }, [esChofer, uid, router]);

  useEffect(() => {
    if (!viajeActivo?.id || !uid) return;
    const q = query(
      collection(db, 'chats', viajeActivo.id, 'mensajes'),
      where('leido', '==', false)
    );
    const unsub = onSnapshot(q, (snap) => {
      let sinLeer = 0;
      snap.forEach((docMsg) => {
        const m = docMsg.data() as any;
        if (m.senderUid && m.senderUid !== uid) sinLeer++;
      });
      setMensajesSinLeer(sinLeer);
    });
    return () => unsub();
  }, [viajeActivo?.id, uid]);

  const manejarMarcarDestinoEnPantallaCompleta = async (coord: Coordenada) => {
    setDestinoCoord(coord);
    setBuscandoNombreLugar(true);
    setDestino('Buscando nombre del lugar...');
    const nombreReal = await obtenerNombreLugar(coord.latitude, coord.longitude);
    setDestino(nombreReal);
    setBuscandoNombreLugar(false);
  };

  const crearSolicitud = async () => {
    // Evita pedidos duplicados por doble toque o internet lento
    if (enviandoSolicitudRef.current) return;

    if (!destino.trim() || destino === 'Buscando nombre del lugar...') {
      mostrarAlerta('¿A dónde vas?', 'Toca uno de los lugares o escribe a dónde vas.');
      return;
    }
    if (!(Number(precio) > 0)) {
      mostrarAlerta('¿Cuánto pagas?', 'Toca uno de los precios (S/ 3, S/ 5, S/ 7...).');
      return;
    }

    if (!uid) {
      // Modo Mirón: guardamos lo que eligió y pedimos entrar con su cuenta
      await AsyncStorage.setItem(
        'tamboruta_ultima_ruta_borrador',
        JSON.stringify({
          caserio: origenTexto.trim(),
          destino: destino.trim(),
          referencia: referencia.trim(),
          precio: String(Number(precio)),
          esMandado,
          modalidad: esMandado ? 'mandado' : modalidadViaje,
          cupos: esMandado ? 1 : cantidadPasajeros,
          origenLat: origen?.latitude ?? null,
          origenLng: origen?.longitude ?? null,
          destinoLat: destinoCoord?.latitude ?? null,
          destinoLng: destinoCoord?.longitude ?? null,
          guardadoEn: Date.now(),
        })
      ).catch(() => {});
      setModalNuevo(false);
      mostrarAlerta(
        'Entra con tu cuenta',
        'Guardamos tu viaje. Entra o crea tu cuenta y vuelve a tocar "Pedir mototaxi" para enviarlo.'
      );
      marcarPasoEmbudo('muro');
      router.push('/(auth)/login' as any);
      return;
    }

    if (estaBloqueado(perfil)) {
      mostrarAlerta(
        'Cuenta suspendida',
        `No puedes pedir mototaxi ${textoBloqueo(perfil)}. Si crees que es un error, escribe a Soporte.`
      );
      return;
    }

    // Escudo anti-bromas: máximo de pedidos abiertos sin chofer a la vez
    const misAbiertas = solicitudesRaw.filter((s) => s.clienteUid === uid).length;
    if (misAbiertas >= LIMITE_PENDIENTES) {
      setModalNuevo(false);
      setFiltroLista('mias');
      mostrarAlerta(
        'Ya tienes pedidos esperando',
        `Tienes ${misAbiertas} pedidos de moto esperando chofer. Cancela uno en "Mis pedidos" o espera a que te respondan.`
      );
      return;
    }

    enviandoSolicitudRef.current = true;
    setEnviandoSolicitud(true);
    try {
      const destinoTextoLimpio = destino.trim();
      const origenTextoLimpio = origenTexto.trim();
      const referenciaLimpia = referencia.trim();
      const precioNum = Number(precio);
      const origenFinal = origen || {
        latitude: ZONA_DEFAULT.latitude,
        longitude: ZONA_DEFAULT.longitude,
      };

      let destinoFinal = destinoCoord;
      if (!destinoFinal) {
        destinoFinal = await geocodificarTextoDestino(destinoTextoLimpio);
      }

      setModalNuevo(false);
      setAvisoEnvioRuta(
        `✓ Pedido enviado a ${destinoTextoLimpio} · Avisando a los choferes de ${
          origenTextoLimpio || perfil?.caserio || 'CP3'
        }...`
      );
      setTimeout(() => setAvisoEnvioRuta(null), 6000);

      await AsyncStorage.setItem(
        'tamboruta_ultima_ruta_borrador',
        JSON.stringify({
          caserio: origenTextoLimpio || perfil?.caserio || storeUser?.caserio || 'CP3',
          destino: destinoTextoLimpio,
          referencia: referenciaLimpia,
          precio: String(precioNum),
          esMandado,
          modalidad: esMandado ? 'mandado' : modalidadViaje,
          cupos: esMandado ? 1 : cantidadPasajeros,
          origenLat: origenFinal.latitude,
          origenLng: origenFinal.longitude,
          destinoLat: destinoFinal?.latitude ?? null,
          destinoLng: destinoFinal?.longitude ?? null,
          guardadoEn: Date.now(),
        })
      ).catch(() => {});

      marcarPasoEmbudo('accion');
      addDoc(collection(db, 'solicitudes'), {
        clienteUid: uid,
        clienteNombre: perfil?.nombre || storeUser?.nombre || 'Pasajero',
        caserio: origenTextoLimpio || perfil?.caserio || storeUser?.caserio || 'CP3',
        origen: origenFinal,
        origenCoords: { latitude: origenFinal.latitude, longitude: origenFinal.longitude },
        origenLat: origenFinal.latitude,
        origenLng: origenFinal.longitude,
        destino: destinoTextoLimpio,
        destinoCoords: destinoFinal
          ? { latitude: destinoFinal.latitude, longitude: destinoFinal.longitude }
          : null,
        destinoLat: destinoFinal?.latitude ?? null,
        destinoLng: destinoFinal?.longitude ?? null,
        referencia: referenciaLimpia,
        esMandado,
        modalidad: esMandado ? 'mandado' : modalidadViaje,
        cupos: esMandado ? 1 : cantidadPasajeros,
        precio: precioNum,
        precioOferta: precioNum,
        estado: 'abierta',
        creadoTimestamp: Date.now(),
        createdAt: serverTimestamp(),
      }).catch(() => {
        mostrarAlerta('Aviso', 'Tu solicitud se enviará en cuanto tengas conexión.');
      });
    } finally {
      enviandoSolicitudRef.current = false;
      setEnviandoSolicitud(false);
    }
  };

  const eliminarSolicitud = (solId: string) => {
    if (eliminandoId === solId) return;
    const solObjetivo = solicitudesRaw.find((x) => x.id === solId) || null;
    if (!solObjetivo) return;
    setMotivoSolSel(MOTIVOS_CANCELACION_SOLICITUD[0]);
    setMotivoSolExtra('');
    setSolicitudACancelar(solObjetivo);
  };

  const confirmarCancelacionSolicitud = async () => {
    if (!solicitudACancelar || eliminandoId === solicitudACancelar.id) return;
    const solObjetivo = solicitudACancelar as any;
    const solId = solObjetivo.id;
    const motivoFinal = motivoSolExtra.trim()
      ? `${motivoSolSel} (${motivoSolExtra.trim()})`
      : motivoSolSel;

    setSolicitudACancelar(null);
    setEliminandoId(solId);

    await AsyncStorage.setItem(
      'tamboruta_ultima_ruta_borrador',
      JSON.stringify({
        caserio: solObjetivo.caserio || '',
        destino: solObjetivo.destino || '',
        referencia: solObjetivo.referencia || '',
        precio: String(solObjetivo.precio ?? solObjetivo.precioOferta ?? '6'),
        esMandado: Boolean(solObjetivo.esMandado),
        modalidad: solObjetivo.modalidad || 'compartido',
        cupos: solObjetivo.cupos || 1,
        origenLat: solObjetivo.origenLat ?? null,
        origenLng: solObjetivo.origenLng ?? null,
        destinoLat: solObjetivo.destinoLat ?? null,
        destinoLng: solObjetivo.destinoLng ?? null,
        guardadoEn: Date.now(),
      })
    ).catch(() => {});

    try {
      await updateDoc(doc(db, 'solicitudes', solId), {
        estado: 'cancelada',
        canceladoPor: uid || 'cliente',
        ultimoMotivoCancelacion: motivoFinal,
        fechaCancelacion: serverTimestamp(),
      });
    } catch {
      mostrarAlerta('Error', 'No se pudo cancelar la solicitud. Revisa tu conexión.');
    } finally {
      setEliminandoId(null);
    }
  };

  const enviarContraofertaChofer = () => {
    if (!uid || !modalContraofertar) return;
    if (cuentaEnRevision) {
      mostrarAlerta('Cuenta en revisión', 'Estamos verificando tu documentación.');
      return;
    }
    if (membresiaVencida) {
      mostrarAlerta('Cuenta pausada', 'Renueva tu plan para enviar contraofertas.');
      return;
    }
    const monto = Number(precioContraoferta);
    if (!monto || monto < 2) {
      mostrarAlerta('Monto inválido', 'Ingresa una tarifa válida en soles.');
      return;
    }

    const solTempId = modalContraofertar.id;
    setModalContraofertar(null);
    setPrecioContraoferta('');

    addDoc(collection(db, 'contraofertas'), {
      solicitudId: solTempId,
      choferUid: uid,
      choferNombre: perfil?.nombre || storeUser?.nombre || 'Chofer',
      choferPlan: planChofer,
      choferPlaca: perfil?.placa || storeUser?.placa || '',
      precio: monto,
      calificacion: Number(
        perfil?.calificacion_promedio ??
          storeUser?.calificacion_promedio ??
          perfil?.calificacion ??
          5.0
      ),
      createdAt: serverTimestamp(),
    })
      .then(() => {
        mostrarAlerta('Oferta enviada', 'El pasajero recibió tu propuesta.');
      })
      .catch(() => {
        mostrarAlerta('Aviso', 'La oferta se enviará cuando recuperes conexión.');
      });
  };

  const aceptarSolicitudDirecto = async (sol: Solicitud) => {
    if (!uid || aceptandoId) return;
    if (cuentaEnRevision) {
      mostrarAlerta('Cuenta en revisión', 'Estamos verificando tu documentación.');
      return;
    }
    if (membresiaVencida) {
      mostrarAlerta('Cuenta pausada', 'Renueva tu plan para aceptar carreras.');
      return;
    }

    setAceptandoId(sol.id);
    const s = sol as any;
    const nombreChofer = perfil?.nombre || storeUser?.nombre || 'Chofer';
    const placaChofer = perfil?.placa || 'Verificada';
    const montoFinal = s.precioOferta ?? s.precio ?? 0;
    const pinSeguridad = String(Math.floor(1000 + Math.random() * 9000));

    try {
      const chatId = await runTransaction(db, async (tx) => {
        const solRef = doc(db, 'solicitudes', sol.id);
        const solSnap = await tx.get(solRef);
        if (!solSnap.exists()) throw new Error('La solicitud ya no existe.');
        if (solSnap.data().estado !== 'abierta')
          throw new Error('Otro chofer ya tomó esta carrera.');

        tx.update(solRef, {
          estado: 'aceptada',
          choferUid: uid,
          choferNombre: nombreChofer,
          precioAcordado: montoFinal,
          pinSeguridad,
        });

        const chatRef = doc(collection(db, 'chats'));
        tx.set(chatRef, {
          solicitudId: sol.id,
          clienteUid: sol.clienteUid,
          choferUid: uid,
          clienteNombre: sol.clienteNombre,
          choferNombre: nombreChofer,
          choferPlaca: placaChofer,
          choferModelo: perfil?.vehiculoModelo || 'Mototaxi',
          choferColor: perfil?.vehiculoColor || '',
          origen: sol.caserio || 'Origen',
          destino: sol.destino,
          referencia: s.referencia || '',
          precio: montoFinal,
          precioAcordado: montoFinal,
          pinSeguridad,
          clienteRecogido: false,
          estado: 'en_curso',
          createdAt: serverTimestamp(),
          origenLat: s.origenLat ?? s.origenCoords?.latitude ?? null,
          origenLng: s.origenLng ?? s.origenCoords?.longitude ?? null,
          destinoLat: s.destinoLat ?? s.destinoCoords?.latitude ?? null,
          destinoLng: s.destinoLng ?? s.destinoCoords?.longitude ?? null,
        });

        const msgRef = doc(collection(chatRef, 'mensajes'));
        tx.set(msgRef, {
          tipo: 'sistema',
          texto: `🛡️ Carrera comprometida · Placa ${placaChofer}. Solo esta unidad puede realizar el servicio.`,
          createdAt: serverTimestamp(),
        });

        return chatRef.id;
      });

      await AsyncStorage.setItem(`chat_auto_abierto_${chatId}`, '1');

      await AsyncStorage.setItem(
        `viaje_offline_${chatId}`,
        JSON.stringify({
          chatId,
          pinSeguridad,
          destino: sol.destino,
          precioAcordado: montoFinal,
          clienteNombre: sol.clienteNombre,
          choferNombre: nombreChofer,
          choferPlaca: placaChofer,
        })
      );

      router.push(`/viaje/${chatId}` as any);
    } catch (e: any) {
      mostrarAlerta('Aviso', mensajeErrorAceptacion(e));
    } finally {
      setAceptandoId(null);
    }
  };

  const aceptarOferta = async (oferta: ContraOferta, sol: Solicitud) => {
    if (!uid || timeoutActivo) return;
    setTimeoutActivo(true);
    const s = sol as any;
    const pinSeguridad = String(Math.floor(1000 + Math.random() * 9000));
    const placaOferta = oferta.choferPlaca || '';

    try {
      const resultado = await runTransaction(db, async (tx) => {
        const solRef = doc(db, 'solicitudes', sol.id);
        const solSnap = await tx.get(solRef);
        if (!solSnap.exists()) throw new Error('La solicitud ya no existe.');
        if (solSnap.data().estado !== 'abierta')
          throw new Error('La solicitud ya fue aceptada.');

        tx.update(solRef, {
          estado: 'aceptada',
          choferUid: oferta.choferUid,
          choferNombre: oferta.choferNombre,
          precioAcordado: oferta.precio,
          pinSeguridad,
        });

        const chatRef = doc(collection(db, 'chats'));
        tx.set(chatRef, {
          solicitudId: sol.id,
          clienteUid: sol.clienteUid,
          choferUid: oferta.choferUid,
          clienteNombre: sol.clienteNombre,
          choferNombre: oferta.choferNombre,
          choferPlaca: placaOferta,
          origen: sol.caserio || 'Origen',
          destino: sol.destino,
          referencia: s.referencia || '',
          precio: oferta.precio,
          precioAcordado: oferta.precio,
          pinSeguridad,
          clienteRecogido: false,
          estado: 'en_curso',
          createdAt: serverTimestamp(),
          origenLat: s.origenLat ?? s.origenCoords?.latitude ?? null,
          origenLng: s.origenLng ?? s.origenCoords?.longitude ?? null,
          destinoLat: s.destinoLat ?? s.destinoCoords?.latitude ?? null,
          destinoLng: s.destinoLng ?? s.destinoCoords?.longitude ?? null,
        });

        const msgRef = doc(collection(chatRef, 'mensajes'));
        tx.set(msgRef, {
          tipo: 'sistema',
          texto: `🛡️ Carrera comprometida · Placa ${placaOferta}. Solo esta unidad puede realizar el servicio.`,
          createdAt: serverTimestamp(),
        });

        return chatRef.id;
      });

      await AsyncStorage.setItem(`chat_auto_abierto_${resultado}`, '1');

      await AsyncStorage.setItem(
        `viaje_offline_${resultado}`,
        JSON.stringify({
          chatId: resultado,
          pinSeguridad,
          destino: sol.destino,
          precioAcordado: oferta.precio,
          clienteNombre: sol.clienteNombre,
          choferNombre: oferta.choferNombre,
          choferPlaca: placaOferta,
        })
      );

      setModalOfertas(null);
      router.push(`/viaje/${resultado}` as any);
    } catch (e: any) {
      mostrarAlerta('Aviso', mensajeErrorAceptacion(e));
    } finally {
      setTimeoutActivo(false);
    }
  };

  // Ofertas Flash primero, luego los productos más nuevos (sin repetir)
  const idsFlashHome = new Set(ofertasFlashHome.map((p) => p.id));
  const tarjetasProductos = [
    ...ofertasFlashHome.map((p) => ({ ...p, flash: true })),
    ...novedadesProductos.filter((p) => !idsFlashHome.has(p.id)),
  ].slice(0, 6);

  const solicitudesFiltradas = solicitudes.filter((item) => {
    const s = item as any;
    if (filtroLista === 'compartidos') return s.modalidad === 'compartido';
    if (filtroLista === 'mandados') return Boolean(s.esMandado);
    if (filtroLista === 'mias') return Boolean(uid) && item.clienteUid === uid;
    return true;
  });

  return (
    <View style={{ flex: 1, backgroundColor: '#f9fafb' }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: Platform.OS === 'web' ? 16 : 54,
          paddingBottom: 10,
        }}
      >
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={{ fontSize: 26, fontWeight: '800', color: '#111827' }}>TamboRuta</Text>
          <Text style={{ fontSize: 13, color: '#6b7280', marginTop: 1 }}>
            {!esChofer
              ? 'CP3 · CP2 · Hualtaco · CP11 · CP12 · Tambogrande'
              : `${solicitudes.length} solicitudes visibles (${planChofer.toUpperCase()})`}
          </Text>
        </View>

        <Pressable onPress={() => setModalAyuda(true)} style={styles.btnGuiaHeader}>
          <HelpCircle color="#059669" size={17} />
          <Text style={{ fontWeight: '800', color: '#065f46', fontSize: 12 }}>Guía</Text>
        </Pressable>
      </View>

      {/* 📲 Instalar como app (solo web; se oculta si ya está instalada o durante un viaje) */}
      <BannerInstalar oculto={Boolean(viajeActivo)} />

      {avisoEnvioRuta && (
        <View
          style={{
            marginHorizontal: 20,
            marginBottom: 8,
            backgroundColor: '#111827',
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 9,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: '800', color: '#34d399' }}>
            {avisoEnvioRuta}
          </Text>
        </View>
      )}

      {modoLiviano && !mostrarMapaRadar && (
        <Text style={styles.avisoLiviano}>
          🪶 Modo liviano: mapa oculto para ahorrar datos. Toca "Mapa" si lo necesitas.
        </Text>
      )}

      {esChofer && (
        <View
          style={{
            marginHorizontal: 20,
            marginBottom: 10,
            backgroundColor: '#fff',
            borderRadius: 14,
            padding: 10,
            borderWidth: 1,
            borderColor: '#d1fae5',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#065f46' }}>
              Meta diaria: S/ {gananciaHoy.toFixed(2)} / S/ {metaDiaria.toFixed(2)}
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#059669' }}>
              {progresoMeta}%
            </Text>
          </View>
          <View style={{ height: 7, backgroundColor: '#e5e7eb', borderRadius: 6, overflow: 'hidden' }}>
            <View
              style={{
                width: `${progresoMeta}%`,
                height: '100%',
                backgroundColor: '#059669',
              }}
            />
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 8,
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: '#f3f4f6',
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#374151' }}>
              👥 Asientos libres en moto:
            </Text>
            <View style={{ flexDirection: 'row', gap: 5 }}>
              {[0, 1, 2].map((num) => (
                <Pressable
                  key={num}
                  onPress={() => actualizarCuposChofer(num)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 8,
                    backgroundColor: cuposLibresChofer === num ? '#059669' : '#f3f4f6',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: cuposLibresChofer === num ? '#fff' : '#374151',
                    }}
                  >
                    {num === 0 ? 'Lleno' : `${num} cupo${num > 1 ? 's' : ''}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      )}

      {mostrarMapaRadar && (
        <View
          style={{
            marginHorizontal: 20,
            height: 150,
            borderRadius: 20,
            overflow: 'hidden',
            backgroundColor: '#e5e7eb',
            marginBottom: 10,
            borderWidth: 1,
            borderColor: '#e5e7eb',
            position: 'relative',
          }}
        >
          <MapaZona
            latitude={centroRadar.latitude}
            longitude={centroRadar.longitude}
            label={
              etiquetaRadar ||
              `Zona ${perfil?.caserio ?? storeUser?.caserio ?? 'CP3 - Tambogrande'}`
            }
            motos={motosEnLinea}
            motosVisibles={disponibilidadCP3.motosVisibles}
          />
          <Pressable
            onPress={ubicarEnMapaPrincipal}
            disabled={ubicandoRadar}
            style={{
              position: 'absolute',
              bottom: 10,
              right: 10,
              zIndex: 15,
              backgroundColor: '#ffffff',
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: '#d1fae5',
              elevation: 4,
            }}
          >
            {ubicandoRadar ? (
              <ActivityIndicator size="small" color="#059669" />
            ) : (
              <Text style={{ color: '#059669', fontSize: 11, fontWeight: '800' }}>
                ⌖ Mi ubicación
              </Text>
            )}
          </Pressable>
        </View>
      )}

      {esChofer && membresiaVencida && (
        <View
          style={{
            marginHorizontal: 20,
            marginBottom: 12,
            backgroundColor: '#fef2f2',
            borderWidth: 1,
            borderColor: '#f87171',
            borderRadius: 14,
            padding: 12,
          }}
        >
          <Text style={{ color: '#b91c1c', fontWeight: '800', fontSize: 15, marginBottom: 4 }}>
            Cuenta Pausada (Avance guardado)
          </Text>
          <Text style={{ color: '#7f1d1d', fontSize: 13, marginBottom: 10 }}>
            Tus estrellas e historial siguen guardados. Renueva 30 días desde {montoRenovacion} en
            Perfil para seguir trabajando.
          </Text>
          <Pressable
            onPress={() => router.push('/(tabs)/perfil' as any)}
            style={{
              backgroundColor: '#dc2626',
              paddingVertical: 10,
              borderRadius: 10,
              alignItems: 'center',
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
              Ir a Perfil para renovar
            </Text>
          </Pressable>
        </View>
      )}

      {(!uid || esClienteOtienda) && (
        <View style={{ paddingHorizontal: 20, marginBottom: 10 }}>
          <Pressable
            onPress={abrirModalNuevaRuta}
            style={{
              backgroundColor: '#059669',
              paddingVertical: 14,
              borderRadius: 14,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 8,
              elevation: 2,
            }}
          >
            <Bike color="#fff" size={19} />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
              Pedir mototaxi
            </Text>
          </Pressable>
          {ofrecerCentral && (
            <Pressable onPress={() => pedirACentral(false)} style={styles.btnCentral}>
              <Text style={styles.btnCentralTxt}>📲 No hay motos conectadas · Pedir por WhatsApp</Text>
            </Pressable>
          )}
        </View>
      )}

      <FlatList
        data={solicitudesFiltradas}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          // Se desplaza con la lista: lo de arriba (mapa + Pedir mototaxi) queda siempre a la vista
          <View style={{ marginHorizontal: -20 }}>
            {/* 🔥 Franja de 1 línea: el tema de hoy (abre el tema en el Mural) */}
            {!viajeActivo && (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/mural',
                    params: {
                      seccion: 'aldia',
                      ...(temaDestacado ? { tema: temaDestacado.id } : {}),
                      t: String(Date.now()),
                    },
                  } as any)
                }
                style={styles.franjaAlDia}
                accessibilityLabel="Ver lo que pasa hoy en CP3 y Tambo"
              >
                <Text style={styles.franjaEtiqueta}>🔥 Hoy</Text>
                {temaDestacado?.fotoUrl ? (
                  <Image
                    source={{ uri: imagenLigera(temaDestacado.fotoUrl, 80) }}
                    style={styles.franjaMiniatura}
                    resizeMode="cover"
                  />
                ) : null}
                <Text style={styles.franjaTexto} numberOfLines={1}>
                  {temaDestacado ? temaDestacado.descripcion : '¿Qué pasa hoy en CP3 y Tambo?'}
                </Text>
                <Text style={styles.franjaMas}>
                  {temasNormales.length > 1 ? `${temasNormales.length} ›` : '›'}
                </Text>
              </Pressable>
            )}

          {/* 🎁 Sorteo o promo de la semana (solo si el Admin lo activó) */}
          {!viajeActivo && <TarjetaSorteo />}

            {!esChofer && (tarjetasProductos.length > 0 || novedadesMural.length > 0) && (
              <View style={{ marginBottom: 10 }}>
                <Text style={styles.novedadesTitulo}>🛒 Novedades en tu zona</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
                >
                  {tarjetasProductos.map((p) => (
                    <Pressable
                      key={`p-${p.id}`}
                      onPress={() =>
                        router.push(
                          (p.tiendaUid ? `/tienda/${p.tiendaUid}` : '/(tabs)/tienda') as any
                        )
                      }
                      style={[styles.novedadCard, p.flash && styles.novedadCardFlash]}
                    >
                      <Text style={styles.novedadEtiqueta}>{p.flash ? '⚡ OFERTA' : '🛒 NUEVO'}</Text>
                      <Text style={styles.novedadTitulo} numberOfLines={2}>
                        {p.nombre}
                      </Text>
                      <Text style={styles.novedadPrecio}>{textoPrecio(p.precio)}</Text>
                      <Text style={styles.novedadSub} numberOfLines={1}>
                        {p.tiendaNombre || 'Tienda local'}
                      </Text>
                    </Pressable>
                  ))}
                  {novedadesMural.map((a) => (
                    <Pressable
                      key={`m-${a.id}`}
                      onPress={() => router.push('/(tabs)/mural' as any)}
                      style={[styles.novedadCard, styles.novedadCardMural]}
                    >
                      <Text style={styles.novedadEtiqueta}>
                        {a.categoria === 'chambas'
                          ? '💼 CHAMBA'
                          : a.categoria === 'perdidos'
                            ? '🔍 PERDIDO'
                            : '📢 AVISO'}
                      </Text>
                      <Text style={styles.novedadTitulo} numberOfLines={3}>
                        {a.descripcion}
                      </Text>
                      <Text style={styles.novedadSub} numberOfLines={1}>
                        {a.creadorNombre || 'Vecino'} · {tiempoRelativo(a.createdAt)}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* 📊 La pregunta de hoy: votar en 1 toque (resultados visibles para todos) */}
            {!viajeActivo && preguntaHoy && (
              <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
                <PreguntaDelDia
                  pub={preguntaHoy}
                  compacto
                  onVerMas={() => router.push(`/t/${preguntaHoy.id}` as any)}
                />
              </View>
            )}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 20,
                marginBottom: 8,
                gap: 6,
              }}
            >
              {/* Filtros: solo con cuenta (los invitados no ven pedidos). Ancho limitado: no se meten bajo "Mapa" */}
              {Boolean(uid) ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingRight: 4 }}
              >
                <Pressable
                  onPress={() => setFiltroLista('todas')}
                  style={[styles.filterChip, filtroLista === 'todas' && styles.filterChipActivo]}
                >
                  <Text style={[styles.filterText, filtroLista === 'todas' && styles.filterTextActivo]}>
                    Todas ({solicitudes.length})
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setFiltroLista('compartidos')}
                  style={[styles.filterChip, filtroLista === 'compartidos' && styles.filterChipActivo]}
                >
                  <Text
                    style={[styles.filterText, filtroLista === 'compartidos' && styles.filterTextActivo]}
                  >
                    👥 Colectivo
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setFiltroLista('mandados')}
                  style={[styles.filterChip, filtroLista === 'mandados' && styles.filterChipActivo]}
                >
                  <Text style={[styles.filterText, filtroLista === 'mandados' && styles.filterTextActivo]}>
                    📦 Encargos
                  </Text>
                </Pressable>
                {!esChofer && Boolean(uid) && (
                  <Pressable
                    onPress={() => setFiltroLista('mias')}
                    style={[styles.filterChip, filtroLista === 'mias' && styles.filterChipActivo]}
                  >
                    <Text style={[styles.filterText, filtroLista === 'mias' && styles.filterTextActivo]}>
                      Mis pedidos
                    </Text>
                  </Pressable>
                )}
              </ScrollView>
              ) : (
                <View style={{ flex: 1 }} />
              )}

              <Pressable
                onPress={() => setMostrarMapaRadar(!mostrarMapaRadar)}
                style={styles.toggleMapBtn}
              >
                {mostrarMapaRadar ? (
                  <EyeOff color="#374151" size={14} />
                ) : (
                  <Eye color="#059669" size={14} />
                )}
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#374151' }}>
                  {mostrarMapaRadar ? 'Ocultar' : 'Mapa'}
                </Text>
              </Pressable>
            </View>
          </View>
        }
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 130 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => {}} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color="#059669" style={{ marginTop: 30 }} />
          ) : (
            <View style={{ alignItems: 'center', marginTop: 30 }}>
              <Text style={{ color: '#9ca3af', fontSize: 14 }}>
                {!uid
                  ? 'Toca "Pedir mototaxi" para pedir tu moto. Para ver los pedidos de la zona, entra con tu cuenta.'
                  : filtroLista === 'mias'
                    ? 'Aún no tienes pedidos. Toca "Pedir mototaxi" para empezar.'
                    : 'No hay solicitudes abiertas ahora.'}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const s = item as any;
          const monto = s.precio ?? s.precioOferta ?? 0;
          const esCompartido = s.modalidad === 'compartido';
          const numCupos = Number(s.cupos || 1);
          const etiquetaSolicitante =
            esChofer && item.clienteUid !== uid ? 'Pasajero' : item.clienteNombre;
          const bloqueadoEnEstaRuta =
            esChofer &&
            Boolean(uid) &&
            Array.isArray(s.choferesRechazadosEnRuta) &&
            s.choferesRechazadosEnRuta.includes(uid);

          return (
            <View style={styles.compactCard}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <View style={styles.carBadge}>
                    <Car color="#059669" size={16} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{ fontWeight: '800', color: '#111827', fontSize: 14 }}
                      numberOfLines={1}
                    >
                      {etiquetaSolicitante} {s.esMandado ? '· 📦 Encargo' : ''}
                    </Text>
                    <Text
                      style={{ color: '#059669', fontSize: 12, fontWeight: '700' }}
                      numberOfLines={1}
                    >
                      {item.caserio} → {item.destino}
                    </Text>
                    {!s.esMandado && (
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: esCompartido ? '#0369a1' : '#92400e',
                          marginTop: 2,
                        }}
                      >
                        {esCompartido
                          ? `👥 Viaje compartido (${numCupos} asiento${numCupos > 1 ? 's' : ''})`
                          : `🛵 Viaje solo (${numCupos} pasajero${numCupos > 1 ? 's' : ''})`}
                      </Text>
                    )}
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: '#059669' }}>
                    S/ {monto}
                  </Text>
                  {Boolean(uid) && item.clienteUid === uid && (
                    <Pressable
                      onPress={() => eliminarSolicitud(item.id)}
                      disabled={eliminandoId === item.id}
                      style={{
                        backgroundColor: '#fee2e2',
                        padding: 8,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: '#fecaca',
                      }}
                    >
                      {eliminandoId === item.id ? (
                        <ActivityIndicator size="small" color="#ef4444" />
                      ) : (
                        <Trash2 color="#ef4444" size={16} />
                      )}
                    </Pressable>
                  )}
                </View>
              </View>

              {esChofer ? (
                bloqueadoEnEstaRuta ? (
                  <View
                    style={{
                      marginTop: 8,
                      backgroundColor: '#f3f4f6',
                      paddingVertical: 8,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                    }}
                  >
                    <Text style={{ color: '#6b7280', fontSize: 11, fontWeight: '700' }}>
                      Ruta cancelada en este viaje · Sí puedes tomar otras rutas disponibles.
                    </Text>
                  </View>
                ) : (
                  <View style={{ marginTop: 8 }}>
                    <View
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6 }}
                    >
                      <Lock color="#6b7280" size={12} />
                      <Text style={{ color: '#6b7280', fontSize: 11 }}>
                        Ubicación GPS exacta y referencia se muestran al aceptar.
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={() => aceptarSolicitudDirecto(item)}
                        disabled={aceptandoId === item.id}
                        style={{
                          flex: 2,
                          backgroundColor: aceptandoId === item.id ? '#a7f3d0' : '#059669',
                          paddingVertical: 10,
                          borderRadius: 11,
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                          {aceptandoId === item.id ? 'Aceptando...' : `Aceptar (S/ ${monto})`}
                        </Text>
                      </Pressable>
                      {!membresiaVencida && (
                        <Pressable
                          onPress={() => {
                            setModalContraofertar(item);
                            setPrecioContraoferta(String(monto + 1));
                          }}
                          style={{
                            flex: 1,
                            backgroundColor: '#f3f4f6',
                            paddingVertical: 10,
                            borderRadius: 11,
                            alignItems: 'center',
                            borderWidth: 1,
                            borderColor: '#e5e7eb',
                          }}
                        >
                          <Text style={{ color: '#374151', fontWeight: '700', fontSize: 13 }}>
                            Ofertar
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )
              ) : esClienteOtienda && item.clienteUid === uid ? (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  <Pressable
                    onPress={() => setModalOfertas(item)}
                    style={{
                      flex: 2,
                      backgroundColor: '#059669',
                      paddingVertical: 9,
                      borderRadius: 10,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                      {(() => {
                        const total = conteoOfertas[item.id] ?? 0;
                        const nuevas = Math.max(0, total - (ofertasVistas[item.id] ?? 0));
                        if (nuevas > 0) {
                          return `🔔 ${nuevas} ${nuevas === 1 ? 'oferta nueva' : 'ofertas nuevas'}`;
                        }
                        return total > 0
                          ? `Ofertas de choferes (${total})`
                          : 'Ofertas de choferes';
                      })()}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => eliminarSolicitud(item.id)}
                    style={{
                      flex: 1,
                      backgroundColor: '#fef2f2',
                      paddingVertical: 9,
                      borderRadius: 10,
                      alignItems: 'center',
                      borderWidth: 1,
                      borderColor: '#fecaca',
                    }}
                  >
                    <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>
                      Eliminar
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 }}>
                  <Tag color="#9ca3af" size={13} />
                  <Text style={{ color: '#9ca3af', fontSize: 12 }}>Esperando choferes...</Text>
                </View>
              )}
            </View>
          );
        }}
      />

      {/* Modal Cancelar Solicitud con Motivo */}
      <Modal
        visible={!!solicitudACancelar}
        transparent
        animationType="fade"
        onRequestClose={() => setSolicitudACancelar(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: 'rgba(0,0,0,0.55)',
            padding: 24,
          }}
        >
          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 24,
              padding: 22,
              width: '100%',
              maxWidth: 340,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#dc2626', marginBottom: 4 }}>
              ¿Por qué cancelas esta ruta?
            </Text>
            <Text style={{ fontSize: 12, color: '#4b5563', marginBottom: 12 }}>
              Guardaremos tus datos para que puedas volver a pedir sin escribir todo de nuevo.
            </Text>

            {MOTIVOS_CANCELACION_SOLICITUD.map((mot) => {
              const activa = motivoSolSel === mot;
              return (
                <Pressable
                  key={mot}
                  onPress={() => setMotivoSolSel(mot)}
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
              value={motivoSolExtra}
              onChangeText={setMotivoSolExtra}
              placeholder="Detalle adicional (opcional)..."
              style={[styles.input, { fontSize: 14, marginTop: 4 }]}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable
                onPress={() => setSolicitudACancelar(null)}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  backgroundColor: '#f3f4f6',
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '700', color: '#6b7280' }}>Volver</Text>
              </Pressable>
              <Pressable
                onPress={confirmarCancelacionSolicitud}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  backgroundColor: '#dc2626',
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '800', color: '#fff' }}>Confirmar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Burbuja flotante estilo Messenger cuando hay un viaje activo */}
      {viajeActivo && (
        <Pressable
          onPress={() => router.push(`/viaje/${viajeActivo.id}` as any)}
          style={styles.burbujaFlotante}
        >
          <View style={styles.burbujaIconoWrap}>
            <MessageCircle color="#fff" size={22} />
            {mensajesSinLeer > 0 && (
              <View style={styles.burbujaBadge}>
                <Text style={styles.burbujaBadgeText}>{mensajesSinLeer}</Text>
              </View>
            )}
          </View>
          <View style={{ maxWidth: 175 }}>
            <Text style={styles.burbujaTitulo} numberOfLines={1}>
              🛵 Viaje activo · S/ {viajeActivo.precio}
            </Text>
            <Text style={styles.burbujaSubtitulo} numberOfLines={1}>
              {mensajesSinLeer > 0
                ? `¡${mensajesSinLeer} mensaje(s) nuevo(s)!`
                : `Chat · ${viajeActivo.contraparte}`}
            </Text>
          </View>
        </Pressable>
      )}

      {/* Modal Nueva Solicitud */}
      <Modal
        visible={modalNuevo}
        transparent
        animationType="slide"
        onRequestClose={() => setModalNuevo(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' }}
        >
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 20,
              paddingBottom: 32,
              maxHeight: '94%',
              flex: 1,
            }}
          >
            <ScrollView
              contentContainerStyle={{ paddingBottom: 90 }}
              keyboardShouldPersistTaps="always"
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 14,
                }}
              >
                <Text style={{ fontSize: 22, fontWeight: '800', color: '#111827' }}>
                  Pedir mototaxi
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {tieneBorradorRuta && (
                    <Pressable
                      onPress={limpiarFormularioRuta}
                      style={{
                        backgroundColor: '#f3f4f6',
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 10,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#374151' }}>
                        Limpiar
                      </Text>
                    </Pressable>
                  )}
                  <Pressable onPress={() => setModalNuevo(false)}>
                    <X color="#6b7280" size={24} />
                  </Pressable>
                </View>
              </View>

              {/* 1. ¿A dónde vas? — rutas rápidas grandes: 1 toque = destino + precio */}
              <Text style={styles.pasoTitulo}>¿A dónde vas?</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                {RUTAS_RAPIDAS.map((item) => {
                  const activo = destino === item.nombre;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => seleccionarDestinoFrecuente(item)}
                      style={{
                        width: '47%',
                        flexGrow: 1,
                        backgroundColor: activo ? '#059669' : '#f0fdf4',
                        borderWidth: 2,
                        borderColor: activo ? '#059669' : '#bbf7d0',
                        borderRadius: 16,
                        paddingVertical: 14,
                        paddingHorizontal: 8,
                        alignItems: 'center',
                      }}
                    >
                      <Text
                        numberOfLines={2}
                        style={{
                          fontSize: 15,
                          fontWeight: '900',
                          color: activo ? '#fff' : '#065f46',
                          textAlign: 'center',
                        }}
                      >
                        {item.nombre}
                      </Text>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '900',
                          color: activo ? '#d1fae5' : '#059669',
                          marginTop: 2,
                        }}
                      >
                        S/ {item.tarifa}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <TextInput
                value={destino}
                onChangeText={setDestino}
                placeholder="¿Otro lugar? Escríbelo aquí"
                style={[styles.input, { marginBottom: 8 }]}
              />
              <Pressable
                onPress={() => setModalMapaDestino(true)}
                style={{
                  backgroundColor: destinoCoord ? '#dcfce7' : '#e0f2fe',
                  paddingVertical: 10,
                  borderRadius: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  marginBottom: 4,
                }}
              >
                <Navigation color={destinoCoord ? '#15803d' : '#0369a1'} size={16} />
                <Text
                  style={{
                    color: destinoCoord ? '#15803d' : '#0369a1',
                    fontWeight: '800',
                    fontSize: 13,
                  }}
                >
                  {destinoCoord ? '✓ Lugar marcado en el mapa' : '🗺️ Marcar en el mapa'}
                </Text>
              </Pressable>
              {distanciaKm !== null && (
                <Text style={{ color: '#059669', fontWeight: '700', fontSize: 12, marginTop: 4 }}>
                  Distancia aproximada: {formatearDistancia(distanciaKm)}
                </Text>
              )}

              {/* 2. ¿Dónde te recogemos? */}
              <Text style={styles.pasoTitulo}>¿Dónde te recogemos?</Text>
              <Pressable
                onPress={() => detectarUbicacion(false)}
                disabled={ubicando}
                style={{
                  backgroundColor: origen ? '#059669' : '#111827',
                  paddingVertical: 15,
                  borderRadius: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  marginBottom: 4,
                }}
              >
                {ubicando ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <MapPin color="#fff" size={20} />
                )}
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 16 }}>
                  {ubicando
                    ? 'Buscando dónde estás...'
                    : origen
                      ? '📍 Ya tenemos tu ubicación'
                      : '📍 Usar mi ubicación'}
                </Text>
              </Pressable>
              {origen && !ubicando ? (
                <Text style={{ fontSize: 11, color: '#6b7280', textAlign: 'center', marginBottom: 6 }}>
                  Si te moviste, toca el botón para actualizarla
                </Text>
              ) : null}
              <TextInput
                value={origenTexto}
                onChangeText={setOrigenTexto}
                placeholder="Tu sector o caserío (Ej: San Martín CP3)"
                style={[styles.input, { marginTop: 4 }]}
              />
              <TextInput
                value={referencia}
                onChangeText={setReferencia}
                placeholder="Referencia (Ej: frente al colegio, portón azul)"
                style={[styles.input, { marginTop: 6 }]}
              />

              {/* 3. ¿Viajas solo o compartido? (no aplica a encargos) */}
              {!esMandado && (
                <>
                  <Text style={styles.pasoTitulo}>¿Viajas solo o compartido?</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      onPress={() => cambiarModalidadViaje('compartido')}
                      style={{
                        flex: 1,
                        paddingVertical: 14,
                        borderRadius: 14,
                        backgroundColor: modalidadViaje === 'compartido' ? '#059669' : '#fff',
                        borderWidth: 2,
                        borderColor: modalidadViaje === 'compartido' ? '#059669' : '#d1d5db',
                        alignItems: 'center',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: '900',
                          color: modalidadViaje === 'compartido' ? '#fff' : '#111827',
                        }}
                      >
                        👥 Compartido
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: modalidadViaje === 'compartido' ? '#d1fae5' : '#6b7280',
                        }}
                      >
                        Más barato
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => cambiarModalidadViaje('solo')}
                      style={{
                        flex: 1,
                        paddingVertical: 14,
                        borderRadius: 14,
                        backgroundColor: modalidadViaje === 'solo' ? '#111827' : '#fff',
                        borderWidth: 2,
                        borderColor: modalidadViaje === 'solo' ? '#111827' : '#d1d5db',
                        alignItems: 'center',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: '900',
                          color: modalidadViaje === 'solo' ? '#fff' : '#111827',
                        }}
                      >
                        🛵 Solo
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: modalidadViaje === 'solo' ? '#d1d5db' : '#6b7280',
                        }}
                      >
                        Más rápido · +S/ 2
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}

              {/* 4. ¿Cuánto pagas? — precios rápidos sin escribir */}
              <Text style={styles.pasoTitulo}>¿Cuánto pagas?</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                {PRECIOS_RAPIDOS.map((monto) => {
                  const activo = Number(precio) === monto;
                  return (
                    <Pressable
                      key={monto}
                      onPress={() => setPrecio(String(monto))}
                      style={{
                        flexGrow: 1,
                        minWidth: 56,
                        paddingVertical: 13,
                        borderRadius: 14,
                        alignItems: 'center',
                        backgroundColor: activo ? '#059669' : '#fff',
                        borderWidth: 2,
                        borderColor: activo ? '#059669' : '#d1d5db',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 17,
                          fontWeight: '900',
                          color: activo ? '#fff' : '#111827',
                        }}
                      >
                        S/ {monto}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  onPress={() => ajustarPrecio(-1)}
                  style={{
                    backgroundColor: '#f3f4f6',
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 17, fontWeight: '800', color: '#111827' }}>-1</Text>
                </Pressable>
                <TextInput
                  value={precio}
                  onChangeText={setPrecio}
                  placeholder="Otro monto"
                  keyboardType="numeric"
                  style={[styles.input, { flex: 1, minWidth: 0, textAlign: 'center', fontWeight: '800' }]}
                />
                <Pressable
                  onPress={() => ajustarPrecio(1)}
                  style={{
                    backgroundColor: '#f3f4f6',
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 17, fontWeight: '800', color: '#111827' }}>+1</Text>
                </Pressable>
              </View>

              {/* Opcional: encargo o más pasajeros (por defecto va 1 persona) */}
              <Pressable
                onPress={() => setMostrarMasOpciones((v) => !v)}
                style={{
                  marginTop: 14,
                  paddingVertical: 11,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: '#9ca3af',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#374151' }}>
                  {mostrarMasOpciones
                    ? '− Ocultar opciones'
                    : esMandado || cantidadPasajeros > 1
                      ? `+ Opciones (${esMandado ? 'encargo' : `${cantidadPasajeros} personas`})`
                      : '+ Enviar encargo o van más personas'}
                </Text>
              </Pressable>

              {mostrarMasOpciones && (
                <View
                  style={{
                    marginTop: 8,
                    backgroundColor: '#f9fafb',
                    borderRadius: 14,
                    padding: 12,
                    borderWidth: 1,
                    borderColor: '#e5e7eb',
                    gap: 10,
                  }}
                >
                  {!esMandado && (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                        ¿Cuántos viajan?
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {([1, 2, 3] as const).map((n) => (
                          <Pressable
                            key={n}
                            onPress={() => setCantidadPasajeros(n)}
                            style={{
                              paddingHorizontal: 14,
                              paddingVertical: 8,
                              borderRadius: 10,
                              backgroundColor: cantidadPasajeros === n ? '#059669' : '#fff',
                              borderWidth: 1,
                              borderColor: cantidadPasajeros === n ? '#059669' : '#d1d5db',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: '800',
                                color: cantidadPasajeros === n ? '#fff' : '#111827',
                              }}
                            >
                              {n}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  )}

                  <Pressable
                    onPress={toggleModoMandado}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      backgroundColor: esMandado ? '#ecfdf5' : '#fff',
                      padding: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: esMandado ? '#059669' : '#e5e7eb',
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', color: '#111827', fontSize: 14 }}>
                        📦 Es un encargo (+ S/ 2)
                      </Text>
                      <Text style={{ color: '#6b7280', fontSize: 12 }}>
                        Traer compras o paquetes sin que viajes
                      </Text>
                    </View>
                    <Text style={{ fontWeight: '900', color: esMandado ? '#059669' : '#9ca3af' }}>
                      {esMandado ? 'SÍ' : 'NO'}
                    </Text>
                  </Pressable>
                </View>
              )}

              {/* Botón principal: deshabilitado mientras se envía */}
              <Pressable
                onPress={crearSolicitud}
                disabled={enviandoSolicitud}
                style={{
                  backgroundColor: enviandoSolicitud ? '#6ee7b7' : '#059669',
                  paddingVertical: 18,
                  borderRadius: 18,
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexDirection: 'row',
                  gap: 8,
                  marginTop: 16,
                }}
              >
                {enviandoSolicitud ? <ActivityIndicator color="#fff" size="small" /> : null}
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 18 }}>
                  {enviandoSolicitud ? 'Enviando...' : `Pedir mototaxi ya · S/ ${precio || 0}`}
                </Text>
              </Pressable>
              {!uid ? (
                <Text style={{ fontSize: 12, color: '#6b7280', textAlign: 'center', marginTop: 8 }}>
                  Al enviar te pediremos entrar con tu cuenta. Lo que elegiste queda guardado.
                </Text>
              ) : null}
              {ofrecerCentral && (
                <View style={styles.cajaCentral}>
                  <Text style={styles.cajaCentralTxt}>
                    Ahora no hay motos conectadas en la app. Puedes pedir igual (avisamos apenas se
                    conecten) o escribir a la central:
                  </Text>
                  <Pressable onPress={() => pedirACentral(true)} style={styles.btnCentralLleno}>
                    <Text style={styles.btnCentralLlenoTxt}>📲 Pedir por WhatsApp a la central</Text>
                  </Pressable>
                  <Text style={styles.cajaCentralNota}>
                    Va con tu recojo, destino y precio ya escritos.
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Pantalla Completa para Elegir Destino y Ver Ruta en Carretera */}
      <Modal
        visible={modalMapaDestino}
        animationType="slide"
        onRequestClose={() => setModalMapaDestino(false)}
      >
        <View style={{ flex: 1, backgroundColor: '#111827' }}>
          <View
            style={{
              backgroundColor: '#fff',
              paddingTop: Platform.OS === 'web' ? 16 : 48,
              paddingBottom: 12,
              paddingHorizontal: 16,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottomWidth: 1,
              borderBottomColor: '#e5e7eb',
            }}
          >
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#111827' }} numberOfLines={1}>
                {destino ? destino : 'Toca en el mapa a dónde vas'}
              </Text>
              <Text style={{ fontSize: 12, color: '#059669', fontWeight: '700' }}>
                {buscandoNombreLugar
                  ? 'Identificando nombre del lugar...'
                  : destinoCoord
                    ? `Ruta por carretera lista ✓ ${distanciaKm ? `(${formatearDistancia(distanciaKm)})` : ''}`
                    : 'Toca un punto para ver el camino'}
              </Text>
            </View>
            <Pressable
              onPress={() => setModalMapaDestino(false)}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: '#f3f4f6',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <X color="#111827" size={20} />
            </Pressable>
          </View>

          <View style={{ flex: 1 }}>
            <MapaSelector
              region={regionActual}
              origen={origen}
              destino={destinoCoord}
              onMapPress={manejarMarcarDestinoEnPantallaCompleta}
              onPressMiUbicacion={() => detectarUbicacion(false)}
              ubicando={ubicando}
            />
          </View>

          <View
            style={{
              backgroundColor: '#fff',
              padding: 14,
              paddingBottom: 26,
              borderTopWidth: 1,
              borderTopColor: '#e5e7eb',
              gap: 8,
            }}
          >
            <TextInput
              value={destino}
              onChangeText={setDestino}
              placeholder="Escribe referencia del destino (Ej: Plaza de Tambogrande)"
              style={[styles.input, { paddingVertical: 10, fontSize: 14 }]}
            />
            <Pressable
              onPress={() => setModalMapaDestino(false)}
              style={{
                backgroundColor: '#059669',
                paddingVertical: 14,
                borderRadius: 14,
                flexDirection: 'row',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <CheckCircle2 color="#fff" size={20} />
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                Confirmar este destino
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal Enviar Contraoferta (Chofer) */}
      <Modal
        visible={!!modalContraofertar}
        transparent
        animationType="fade"
        onRequestClose={() => setModalContraofertar(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: 'rgba(0,0,0,0.5)',
            padding: 24,
          }}
        >
          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 24,
              padding: 24,
              width: '100%',
              maxWidth: 340,
            }}
          >
            <Text style={{ fontSize: 19, fontWeight: '800', color: '#111827', marginBottom: 4 }}>
              Enviar contraoferta
            </Text>
            <Text style={{ fontSize: 13, color: '#6b7280', marginBottom: 12 }}>
              Hacia: {modalContraofertar?.destino}
            </Text>
            <TextInput
              value={precioContraoferta}
              onChangeText={setPrecioContraoferta}
              placeholder="Ej: 8"
              keyboardType="numeric"
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable
                onPress={() => setModalContraofertar(null)}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  backgroundColor: '#f3f4f6',
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '700', color: '#6b7280' }}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={enviarContraofertaChofer}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  backgroundColor: '#059669',
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '700', color: '#fff' }}>Enviar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Bienvenida Renovado */}
      <Modal
        visible={ventanaInicial === 'bienvenida' && modalBienvenida && !viajeActivo}
        transparent
        animationType="fade"
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.55)',
            padding: 20,
          }}
        >
          <View style={{ backgroundColor: '#fff', padding: 24, borderRadius: 24 }}>
            <Text style={{ fontSize: 22, fontWeight: '900', color: '#111827', marginBottom: 4 }}>
              ¡Bienvenido a TamboRuta!
            </Text>
            <Text style={{ fontSize: 13, color: '#6b7280', marginBottom: 16 }}>
              Todo el transporte y comercio de CP3 y Tambogrande en un solo lugar:
            </Text>

            <View style={styles.guiaCardItem}>
              <Text style={styles.guiaCardTitle}>🛵 Rutas y Colectivos</Text>
              <Text style={styles.guiaCardDesc}>
                Pide tu moto con GPS, elige viaje compartido o viaje solo y negocia tu tarifa justa.
              </Text>
            </View>

            <View style={styles.guiaCardItem}>
              <Text style={styles.guiaCardTitle}>🏪 Tienda y Ofertas Flash</Text>
              <Text style={styles.guiaCardDesc}>
                Revisa bodegas, pollerías y ferreterías abiertas y pide en pocos toques.
              </Text>
            </View>

            <View style={styles.guiaCardItem}>
              <Text style={styles.guiaCardTitle}>📢 Mural Comunal</Text>
              <Text style={styles.guiaCardDesc}>
                Entérate de chambas, jornales y avisos vecinales de la zona sin intermediarios.
              </Text>
            </View>

            <View style={[styles.guiaCardItem, { backgroundColor: '#ecfdf5', borderColor: '#6ee7b7' }]}>
              <Text style={styles.guiaCardTitle}>🛡️ Busca el sello verde</Text>
              <Text style={styles.guiaCardDesc}>
                "Verificado por TamboRuta" = revisamos en persona su DNI y su local o placa. Paga al
                recibir y nunca adelantes dinero.
              </Text>
            </View>

            <Pressable
              onPress={async () => {
                await AsyncStorage.setItem('tamboruta_onboarding_visto', 'true');
                setModalBienvenida(false);
              }}
              style={{
                backgroundColor: '#059669',
                paddingVertical: 15,
                borderRadius: 14,
                marginTop: 10,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
                ¡Entendido, empezar!
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal Guía Interactiva Moderna por Roles */}
      <Modal
        visible={modalAyuda}
        transparent
        animationType="slide"
        onRequestClose={() => setModalAyuda(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}
        >
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 20,
              maxHeight: '88%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <View>
                <Text style={{ fontSize: 20, fontWeight: '900', color: '#111827' }}>
                  Guía de TamboRuta
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280' }}>
                  Aprende cómo sacar el máximo provecho a la app
                </Text>
              </View>
              <Pressable onPress={() => setModalAyuda(false)} style={{ padding: 4 }}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ maxHeight: 42, marginBottom: 12 }}
            >
              {(
                [
                  { id: 'pasajeros', label: '🙋 Pasajeros' },
                  { id: 'choferes', label: '🛵 Choferes' },
                  { id: 'tiendas', label: '🏪 Tiendas' },
                  { id: 'seguridad', label: '🛡️ Seguridad' },
                ] as const
              ).map((t) => (
                <Pressable
                  key={t.id}
                  onPress={() => setTabGuia(t.id)}
                  style={[
                    styles.guiaTabChip,
                    tabGuia === t.id && { backgroundColor: '#059669', borderColor: '#059669' },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: tabGuia === t.id ? '#fff' : '#374151',
                    }}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="always">
              {GUIA_CONTENIDO[tabGuia].map((bloque, idx) => (
                <View key={idx} style={styles.guiaCardItem}>
                  <Text style={styles.guiaCardTitle}>{bloque.titulo}</Text>
                  <Text style={styles.guiaCardDesc}>{bloque.desc}</Text>
                </View>
              ))}

              <View
                style={{
                  backgroundColor: '#ecfdf5',
                  borderRadius: 16,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: '#a7f3d0',
                  marginTop: 6,
                  marginBottom: 24,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <ShieldCheck color="#059669" size={18} />
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#065f46' }}>
                    ¿Necesitas ayuda directa?
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: '#047857', marginBottom: 8 }}>
                  Escríbele directo al Supervisor de Tambogrande / CP3:
                </Text>
                <TextInput
                  placeholder="Escribe tu duda o reporte aquí..."
                  value={mensajeSupervisor}
                  onChangeText={setMensajeSupervisor}
                  multiline
                  style={[
                    styles.input,
                    { backgroundColor: '#fff', minHeight: 58, textAlignVertical: 'top' },
                  ]}
                />
                <Pressable
                  onPress={enviarSoporte}
                  style={{
                    backgroundColor: '#059669',
                    paddingVertical: 13,
                    borderRadius: 12,
                    marginTop: 10,
                    flexDirection: 'row',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Send color="#fff" size={16} />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                    Enviar consulta al Supervisor
                  </Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Video Novedad / Anuncio del Admin con Omitir y No volver a mostrar */}
      <Modal
        visible={ventanaInicial === 'video' && modalVideoPromo && !!videoPromo && !viajeActivo}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVideoPromo(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.75)',
            padding: 20,
          }}
        >
          <View style={{ backgroundColor: '#fff', borderRadius: 24, padding: 18 }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <PlayCircle color="#7c3aed" size={20} />
                <Text style={{ fontSize: 17, fontWeight: '900', color: '#111827' }}>
                  Novedades TamboRuta
                </Text>
              </View>
              <Pressable onPress={() => setModalVideoPromo(false)}>
                <X color="#6b7280" size={22} />
              </Pressable>
            </View>

            {videoPromo?.videoUrl && Platform.OS === 'web' ? (
              <video
                src={videoPromo.videoUrl}
                controls
                autoPlay
                playsInline
                style={{
                  width: '100%',
                  height: 260,
                  borderRadius: 14,
                  backgroundColor: '#000',
                  objectFit: 'contain',
                }}
              />
            ) : (
              <Pressable
                onPress={() => {
                  if (videoPromo?.videoUrl) {
                    Linking.openURL(videoPromo.videoUrl).catch(() =>
                      mostrarAlerta('Aviso', 'No se pudo abrir el video.')
                    );
                  }
                }}
                style={{
                  height: 180,
                  borderRadius: 14,
                  backgroundColor: '#111827',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <PlayCircle color="#fff" size={44} />
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                  Tocar para ver video informativo
                </Text>
              </Pressable>
            )}

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              <Pressable
                onPress={() => setModalVideoPromo(false)}
                style={{
                  flex: 1,
                  backgroundColor: '#f3f4f6',
                  paddingVertical: 12,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '700', color: '#374151', fontSize: 13 }}>
                  Omitir por ahora
                </Text>
              </Pressable>

              <Pressable
                onPress={async () => {
                  if (videoPromo?.clave) {
                    await AsyncStorage.setItem(videoPromo.clave, 'true');
                  }
                  setModalVideoPromo(false);
                }}
                style={{
                  flex: 1,
                  backgroundColor: '#111827',
                  paddingVertical: 12,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '800', color: '#fff', fontSize: 13 }}>
                  No volver a mostrar
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Encuesta Interactiva con Opciones Reales */}
      <Modal
        visible={ventanaInicial === 'encuesta' && modalEncuesta && !!encuesta && !viajeActivo}
        transparent
        animationType="fade"
        onRequestClose={() => setModalEncuesta(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.55)',
            padding: 20,
          }}
        >
          <View style={{ backgroundColor: '#fff', padding: 22, borderRadius: 24 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <BarChart3 color="#0284c7" size={20} />
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#0284c7' }}>
                TU OPINIÓN CUENTA
              </Text>
            </View>

            <Text style={{ fontSize: 18, fontWeight: '900', color: '#111827', marginBottom: 14 }}>
              {encuesta?.pregunta || '¿Qué te gustaría mejorar en TamboRuta?'}
            </Text>

            {encuesta?.tipo === 'abierta' ? (
              <TextInput
                value={respuestaEncuestaAbierta}
                onChangeText={setRespuestaEncuestaAbierta}
                placeholder="Escribe tu respuesta libre aquí..."
                multiline
                style={{
                  backgroundColor: '#f9fafb',
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  fontSize: 15,
                  borderWidth: 1.5,
                  borderColor: '#e5e7eb',
                  color: '#111827',
                  minHeight: 80,
                  textAlignVertical: 'top',
                  marginBottom: 10,
                }}
              />
            ) : (
              (encuesta?.opciones || ['Más rutas a caseríos', 'Más tiendas y ofertas']).map(
                (op: string, idx: number) => {
                  const elegida = opcionEncuestaSel === op;
                  return (
                    <Pressable
                      key={idx}
                      onPress={() => setOpcionEncuestaSel(op)}
                      style={{
                        padding: 13,
                        borderRadius: 12,
                        borderWidth: 1.5,
                        borderColor: elegida ? '#059669' : '#e5e7eb',
                        backgroundColor: elegida ? '#ecfdf5' : '#f9fafb',
                        marginBottom: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontWeight: '700',
                          fontSize: 14,
                          color: elegida ? '#065f46' : '#111827',
                        }}
                      >
                        {elegida ? '● ' : '○ '}
                        {op}
                      </Text>
                    </Pressable>
                  );
                }
              )
            )}

            <Pressable
              onPress={enviarVotoEncuesta}
              style={{
                backgroundColor: '#059669',
                paddingVertical: 14,
                borderRadius: 12,
                alignItems: 'center',
                marginTop: 6,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>Enviar mi voto</Text>
            </Pressable>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Pressable
                onPress={() => setModalEncuesta(false)}
                style={{
                  flex: 1,
                  backgroundColor: '#f3f4f6',
                  paddingVertical: 10,
                  borderRadius: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#4b5563', fontWeight: '700', fontSize: 12 }}>Omitir</Text>
              </Pressable>

              <Pressable
                onPress={async () => {
                  if (encuesta?.id) {
                    await AsyncStorage.setItem(`encuesta_no_mostrar_${encuesta.id}`, 'true');
                  }
                  setModalEncuesta(false);
                }}
                style={{
                  flex: 1,
                  backgroundColor: '#fee2e2',
                  paddingVertical: 10,
                  borderRadius: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>
                  No volver a mostrar
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Ver Contraofertas */}
      <Modal
        visible={!!modalOfertas}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOfertas(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 24,
              paddingBottom: 40,
              maxHeight: '85%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 16,
              }}
            >
              <View>
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                  Ofertas de choferes
                </Text>
                <Text style={{ color: '#9ca3af', fontSize: 13 }}>
                  Hacia: {modalOfertas?.destino}
                </Text>
              </View>
              <Pressable onPress={() => setModalOfertas(null)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            {ofertas.length === 0 ? (
              <View style={{ alignItems: 'center', paddingVertical: 30 }}>
                <Clock color="#d1d5db" size={40} />
                <Text style={{ color: '#9ca3af', marginTop: 12 }}>Esperando choferes...</Text>
              </View>
            ) : (
              <ScrollView keyboardShouldPersistTaps="always">
                <View style={styles.consejoOfertas}>
                  <Text style={styles.consejoOfertasTxt}>
                    🛡️ Prefiere choferes verificados y confirma la placa antes de subir. Paga al llegar.
                  </Text>
                  <BotonComoNoCaer texto="Consejos" compacto />
                </View>
                {ofertas.map((o) => {
                  const esDestacado = o.choferPlan === 'premium' || o.choferPlan === 'oro';
                  const etiquetaPlan = getEtiquetaPlanChofer(o.choferPlan);

                  return (
                    <View
                      key={o.id}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        backgroundColor: esDestacado ? '#fffbeb' : '#f9fafb',
                        borderRadius: 16,
                        padding: 14,
                        marginBottom: 10,
                        borderWidth: esDestacado ? 1.5 : 1,
                        borderColor: esDestacado ? '#f59e0b' : '#e5e7eb',
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <View
                          style={{
                            width: 42,
                            height: 42,
                            borderRadius: 21,
                            backgroundColor: esDestacado ? '#fef3c7' : '#d1fae5',
                            justifyContent: 'center',
                            alignItems: 'center',
                          }}
                        >
                          <Car color={esDestacado ? '#d97706' : '#059669'} size={20} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontWeight: '700', color: '#111827', fontSize: 15 }}>
                            {o.choferNombre} {etiquetaPlan}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 3 }}>
                            <SelloMini verificado={choferesVerificados.has(o.choferUid)} />
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '800',
                                color: o.choferPlaca ? '#111827' : '#b45309',
                              }}
                            >
                              {o.choferPlaca ? `Placa ${o.choferPlaca}` : '⚠️ Sin placa registrada'}
                            </Text>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                            <Star color="#fbbf24" size={13} fill="#fbbf24" />
                            <Text style={{ color: '#6b7280', fontSize: 12 }}>
                              {o.calificacion > 0 ? o.calificacion.toFixed(1) : 'Nuevo (0.0)'}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={{ fontSize: 20, fontWeight: '800', color: '#059669' }}>
                          S/ {o.precio}
                        </Text>
                        <Pressable
                          onPress={() => aceptarOferta(o, modalOfertas!)}
                          disabled={timeoutActivo}
                          style={{
                            backgroundColor: timeoutActivo ? '#a7f3d0' : '#059669',
                            paddingHorizontal: 16,
                            paddingVertical: 8,
                            borderRadius: 10,
                            marginTop: 6,
                          }}
                        >
                          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                            {timeoutActivo ? 'Procesando...' : 'Aceptar'}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  pasoTitulo: { fontSize: 19, fontWeight: '900', color: '#111827', marginBottom: 10, marginTop: 8 },
  novedadesTitulo: {
    marginHorizontal: 20,
    fontSize: 13,
    fontWeight: '900',
    color: '#111827',
    marginBottom: 6,
  },
  novedadCard: {
    width: 150,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  novedadCardFlash: { borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
  novedadCardMural: { borderColor: '#bfdbfe', backgroundColor: '#eff6ff' },
  btnCentral: {
    marginTop: 8,
    borderWidth: 1.5,
    borderColor: '#16a34a',
    backgroundColor: '#f0fdf4',
    borderRadius: 14,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  btnCentralTxt: { color: '#166534', fontWeight: '800', fontSize: 13, textAlign: 'center' },
  cajaCentral: {
    marginTop: 14,
    backgroundColor: '#f0fdf4',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  cajaCentralTxt: { fontSize: 13, color: '#166534', fontWeight: '600', lineHeight: 18 },
  btnCentralLleno: {
    marginTop: 10,
    backgroundColor: '#16a34a',
    minHeight: 50,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnCentralLlenoTxt: { color: '#fff', fontWeight: '900', fontSize: 16 },
  cajaCentralNota: { fontSize: 11, color: '#15803d', textAlign: 'center', marginTop: 6 },
  avisoLiviano: {
    marginHorizontal: 20,
    marginBottom: 8,
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '700',
  },
  consejoOfertas: {
    backgroundColor: '#ecfdf5',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  consejoOfertasTxt: { fontSize: 12, color: '#065f46', fontWeight: '700', lineHeight: 17 },
  franjaAlDia: {
    marginHorizontal: 20,
    marginBottom: 10,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#7c2d12',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1.5,
    borderColor: '#fb923c',
  },
  franjaEtiqueta: { color: '#fdba74', fontSize: 12, fontWeight: '900' },
  franjaMiniatura: { width: 30, height: 30, borderRadius: 8, backgroundColor: '#9a3412' },
  franjaTexto: { flex: 1, minWidth: 0, color: '#fff', fontSize: 13, fontWeight: '800' },
  franjaMas: { color: '#fdba74', fontSize: 13, fontWeight: '900' },
  alDiaCard: {
    marginHorizontal: 20,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#7c2d12',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 2,
    borderColor: '#fb923c',
  },
  alDiaTitulo: { color: '#fff', fontSize: 15, fontWeight: '900' },
  alDiaTexto: { color: '#fed7aa', fontSize: 12, fontWeight: '700', marginTop: 2, lineHeight: 16 },
  alDiaEtiqueta: { color: '#fdba74', fontSize: 10, fontWeight: '900', marginTop: 3, letterSpacing: 0.3 },
  alDiaMovimiento: { color: '#ffffff', fontSize: 11, fontWeight: '800', marginTop: 3 },
  alDiaMiniatura: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: '#9a3412',
    borderWidth: 1,
    borderColor: '#fb923c',
  },
  alDiaContador: {
    backgroundColor: '#ea580c',
    borderRadius: 12,
    minWidth: 52,
    paddingVertical: 6,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  alDiaContadorNum: { color: '#fff', fontSize: 18, fontWeight: '900' },
  alDiaContadorTxt: { color: '#ffedd5', fontSize: 10, fontWeight: '800' },
  novedadEtiqueta: { fontSize: 10, fontWeight: '900', color: '#6b7280', marginBottom: 4 },
  novedadTitulo: { fontSize: 13, fontWeight: '800', color: '#111827' },
  novedadPrecio: { fontSize: 16, fontWeight: '900', color: '#059669', marginTop: 4 },
  novedadSub: { fontSize: 11, color: '#6b7280', marginTop: 2 },
  label: { fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 6, marginTop: 10 },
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
  btnGuiaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  guiaTabChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginRight: 8,
  },
  guiaCardItem: {
    backgroundColor: '#f9fafb',
    borderRadius: 14,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  guiaCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 4,
  },
  guiaCardDesc: {
    fontSize: 12,
    color: '#4b5563',
    lineHeight: 18,
  },
  flashHomeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 10,
    backgroundColor: '#fef3c7',
    borderWidth: 1.5,
    borderColor: '#f59e0b',
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  filterChip: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    marginRight: 6,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  filterChipActivo: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  filterText: { fontSize: 12, fontWeight: '700', color: '#374151' },
  filterTextActivo: { color: '#fff' },
  toggleMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  compactCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    elevation: 1,
  },
  carBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#d1fae5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  burbujaFlotante: {
    position: 'absolute',
    bottom: 24,
    right: 16,
    backgroundColor: '#059669',
    borderRadius: 30,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    borderWidth: 2,
    borderColor: '#ffffff',
    zIndex: 999,
  },
  burbujaIconoWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  burbujaBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#ef4444',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  burbujaBadgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  burbujaTitulo: { color: '#fff', fontSize: 12, fontWeight: '800' },
  burbujaSubtitulo: { color: '#d1fae5', fontSize: 11, fontWeight: '600' },
});