import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  Alert,
  ScrollView,
  ActivityIndicator,
  Image,
  Modal,
  TextInput,
  Switch,
  Platform,
  Linking,
  StyleSheet,
  Share,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import {
  collection,
  query,
  where,
  onSnapshot,
  getDoc,
  doc,
  updateDoc,
  setDoc,
  addDoc,
  serverTimestamp,
  orderBy,
  getDocs,
  limit,
  getCountFromServer,
  Timestamp,
} from 'firebase/firestore';
import { deleteObject, getStorage, ref } from 'firebase/storage';
import * as ImagePicker from 'expo-image-picker';
import {
  ArrowLeft,
  Crown,
  Zap,
  CheckCircle2,
  X,
  AlertTriangle,
  QrCode,
  Upload,
  BarChart3,
  FileText,
  Search,
  Video as VideoIcon,
  ShieldCheck,
  MessageSquare,
  Trash2,
  CheckCheck,
  Ban,
  Phone,
  Send,
  RefreshCw,
} from '@/components/iconos';
import { db, auth } from '@/lib/firebase';
import { subirImagenStorage } from '@/lib/storage';
import { useAuthStore } from '@/store/useAuthStore';
import { scheduleNotification } from '@/lib/notificaciones';
import type { Usuario } from '@/types';
import { esRolAdmin } from '@/types';
import { esCorreoSuperAdmin } from '@/lib/admin';
import { obtenerResumenVisitas, type ResumenVisitas } from '@/lib/visitas';
import { URL_INVITACION_TIKTOK, URL_INVITACION_WHATSAPP } from '@/lib/productos';
import { consultaAlDiaPorRevisar } from '@/lib/aldia';
import { invalidarCuentasVerificadas } from '@/hooks/useCuentasVerificadas';
import PanelPueblo from '@/components/admin/PanelPueblo';
import PanelAudiencia from '@/components/admin/PanelAudiencia';
import { leerConectados } from '@/lib/audiencia';
import { leerContactosDelMes } from '@/lib/contacto';
import { ORIGENES_EMBUDO, PASOS_EMBUDO, leerEmbudo, valorEmbudo, type DatosEmbudo } from '@/lib/embudo';
import {
  DIAS_PRUEBA_GRATIS,
  ETIQUETA_PLAN,
  activarPruebaGratis,
  cambiarPlan,
  darCuposFlash,
  estadoPlan,
  extenderMembresia,
  type PlanAdmin,
} from '@/lib/membresias';
import {
  marcarVerificacionRevisada,
  migrarDatosPrivadosLegacy,
  tieneDatosPrivadosLegacy,
} from '@/lib/verificaciones';
import { useVerificacionesPendientes } from '@/hooks/useVerificacionesPendientes';
import {
  BLOQUEO_PERMANENTE_MS,
  esCuentaVerificada,
  estaBloqueado,
  textoBloqueo,
} from '@/lib/confianza';

type Sancion = '24h' | '7d' | 'permanente' | 'quitar';

// Botones de acción pensados para el dedo en un Android: mínimo 44 px de alto,
// se reparten en filas (flexGrow) y nunca cortan el texto.
function estiloBotonSancion(fondo: string) {
  return {
    backgroundColor: fondo,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 44,
    minWidth: 96,
    flexGrow: 1,
    borderRadius: 12,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 4,
  };
}

type FiltroCuentas = 'todos' | 'tiendas' | 'choferes' | 'por_vencer' | 'vencidos';

interface ConteoPulso {
  pedidos: number | null;
  reservas: number | null;
  avisos: number | null;
}

const ETIQUETA_REPORTE: Record<string, string> = {
  chat_tienda: '🛒 REPORTE DE CHAT DE TIENDA',
  producto: '📦 REPORTE DE PRODUCTO',
  aviso_mural: '📢 REPORTE DE AVISO DEL MURAL',
  comentario_mural: '💬 REPORTE DE COMENTARIO',
  tienda: '🏪 REPORTE DE TIENDA',
  viaje_placa: '🚨 PLACA NO COINCIDE (posible suplantación)',
  estafa_general: '🚨 INTENTO DE ESTAFA',
};
type AdminTab =
  | 'despacho'
  | 'membresias'
  | 'flash'
  | 'alertas'
  | 'equipo'
  | 'soporte'
  | 'metricas'
  | 'pueblo'
  | 'config';

interface ChoferAliado {
  id: string;
  nombre: string;
  telefono: string;
}

function getFechaPeruHoy(): string {
  const ahora = new Date();
  const utcMs = ahora.getTime() + ahora.getTimezoneOffset() * 60000;
  const peru = new Date(utcMs - 5 * 3600000);
  const yyyy = peru.getFullYear();
  const mm = String(peru.getMonth() + 1).padStart(2, '0');
  const dd = String(peru.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function normalizarTelefonoPe(tel: string): string {
  const soloDigitos = (tel || '').replace(/\D/g, '');
  if (!soloDigitos) return '';
  if (soloDigitos.startsWith('51') && soloDigitos.length >= 11) return soloDigitos;
  if (soloDigitos.length === 9) return `51${soloDigitos}`;
  return soloDigitos;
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
      { text: 'No', style: 'cancel' },
      { text: 'Sí, eliminar', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

export default function AdminDashboardScreen() {
  const user = useAuthStore((s) => s.user) as Usuario | null;
  const router = useRouter();
  const emailActual = (auth.currentUser?.email || (user as any)?.email || '')
    .trim()
    .toLowerCase();

  const [tab, setTab] = useState<AdminTab>('despacho');
  const [loading, setLoading] = useState(true);
  const [modalImagen, setModalImagen] = useState<string | null>(null);
  // Detalle de chat reportado (lectura completa, solo staff según firestore.rules)
  const [chatReportado, setChatReportado] = useState<{
    titulo: string;
    mensajes: { id: string; quien: string; texto: string; fecha: string }[];
    cargando: boolean;
  } | null>(null);
  const [reportesAbiertos, setReportesAbiertos] = useState<Record<string, boolean>>({});
  // Pulso del pueblo (conteos reales del servidor) y cobranza rápida
  const [pulsoHoy, setPulsoHoy] = useState<ConteoPulso>({ pedidos: null, reservas: null, avisos: null });
  const [pulsoSemana, setPulsoSemana] = useState<ConteoPulso>({
    pedidos: null,
    reservas: null,
    avisos: null,
  });
  const [cargandoPulso, setCargandoPulso] = useState(false);
  // Visitantes únicos reales (1 celular = 1 visita al día, sin contar al staff)
  const [visitas, setVisitas] = useState<ResumenVisitas | null>(null);
  // 🟢 Conectados ahora (presencia de los últimos 10 min)
  const [conectadosAhora, setConectadosAhora] = useState<{ cuentas: number; invitados: number } | null>(null);
  // 🚪 Embudo: dónde se cae el vecino entre "llegó" y "hizo algo"
  const [embudo, setEmbudo] = useState<{ hoy: DatosEmbudo; semana: DatosEmbudo } | null>(null);
  const [verEmbudoSemana, setVerEmbudoSemana] = useState(false);
  const [filtroCuentas, setFiltroCuentas] = useState<FiltroCuentas>('todos');
  const [cuentaProcesando, setCuentaProcesando] = useState<string | null>(null);

  // Despacho temporal (apagable cuando ya no se necesite)
  const [despachoHabilitado, setDespachoHabilitado] = useState(true);
  const [solicitudesAbiertas, setSolicitudesAbiertas] = useState<any[]>([]);
  const [choferesAliados, setChoferesAliados] = useState<ChoferAliado[]>([]);
  const [choferSeleccionadoId, setChoferSeleccionadoId] = useState<string>('');
  const [nuevoChoferNombre, setNuevoChoferNombre] = useState('');
  const [nuevoChoferTelefono, setNuevoChoferTelefono] = useState('');

  const [solicitudesMembresia, setSolicitudesMembresia] = useState<any[]>([]);
  const [pagosMes, setPagosMes] = useState<any[]>([]);
  const [solicitudesFlash, setSolicitudesFlash] = useState<any[]>([]);
  const [alertasReportes, setAlertasReportes] = useState<any[]>([]);
  const [metricasHoy, setMetricasHoy] = useState<any>({});
  const [cargandoMetricaManual, setCargandoMetricaManual] = useState(false);
  // null = todavía no llegó la primera carga del servidor (no notificar)
  const prevMemCount = useRef<number | null>(null);
  const prevFlashCount = useRef<number | null>(null);
  const prevAlDiaCount = useRef<number | null>(null);
  // 🔥 Al Día: temas de vecinos esperando revisión
  const [alDiaPorRevisar, setAlDiaPorRevisar] = useState(0);
  const prevAlertasCount = useRef<number | null>(null);

  const [todosUsuarios, setTodosUsuarios] = useState<any[]>([]);
  const [busquedaUsuario, setBusquedaUsuario] = useState('');

  const [videoPromoUrl, setVideoPromoUrl] = useState('');
  const [videoPromoActivo, setVideoPromoActivo] = useState(false);
  const [subiendoVideo, setSubiendoVideo] = useState(false);
  const [guardandoVideo, setGuardandoVideo] = useState(false);

  const [qrUrl, setQrUrl] = useState('');
  const [numeroYape, setNumeroYape] = useState('');
  const [titularYapeAdmin, setTitularYapeAdmin] = useState('');
  const [guiaPagoTexto, setGuiaPagoTexto] = useState(
    '1. Escanea el QR o yapea al número indicado.\n2. En el mensaje del Yape escribe tu NOMBRE COMPLETO de la app.\n3. Sube la captura aquí para activar al instante.'
  );
  const [subiendoQr, setSubiendoQr] = useState(false);
  const [guardandoConfig, setGuardandoConfig] = useState(false);

  const [preguntaEncuesta, setPreguntaEncuesta] = useState('');
  const [opcion1, setOpcion1] = useState('');
  const [opcion2, setOpcion2] = useState('');
  const [opcion3, setOpcion3] = useState('');
  const [encuestasLista, setEncuestasLista] = useState<any[]>([]);
  const [creandoEncuesta, setCreandoEncuesta] = useState(false);
  const [tipoEncuesta, setTipoEncuesta] = useState<'cerrada' | 'abierta'>('cerrada');

  const [mensajesSoporte, setMensajesSoporte] = useState<any[]>([]);

  const rolStr = (user?.rol || '') as string;
  const esSuperAdmin = Boolean(
    rolStr === 'super_admin' ||
      rolStr === 'superadmin' ||
      (user as any)?.esSuperAdmin ||
      esCorreoSuperAdmin(emailActual, auth.currentUser?.emailVerified)
  );
  const esAyudante = Boolean((user as any)?.esAyudante || rolStr === 'moderador');
  const tieneAcceso = Boolean(user && (esRolAdmin(user.rol) || esSuperAdmin || esAyudante));

  // DNI y fotos de choferes pendientes: verificaciones/{uid} (ya no en usuarios/{uid})
  // DNI y fotos: solo el Super Admin (firestore.rules)
  const verificacionesPendientes = useVerificacionesPendientes(tieneAcceso && esSuperAdmin);

  const permisosUser = (user as any)?.permisos || {};
  // 🔒 Cobros (pagos de planes y Flash): solo el Super Admin. Ayudantes: reportes, Al Día y alerta.
  const puedeMembresias = esSuperAdmin;
  const puedeFlash = esSuperAdmin;
  const puedeReportes = esSuperAdmin || permisosUser.revisarReportes !== false;

  useEffect(() => {
    AsyncStorage.getItem('tamboruta_despacho_temporal_activo').then((val) => {
      if (val === 'false') setDespachoHabilitado(false);
    });
    AsyncStorage.getItem('tamboruta_choferes_aliados').then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setChoferesAliados(parsed);
          if (parsed[0]?.id) setChoferSeleccionadoId(parsed[0].id);
        }
      } catch {}
    });
  }, []);

  const toggleDespachoTemporal = async (valor: boolean) => {
    setDespachoHabilitado(valor);
    await AsyncStorage.setItem('tamboruta_despacho_temporal_activo', String(valor)).catch(() => {});
  };

  const agregarChoferAliado = async () => {
    const nombreLimpio = nuevoChoferNombre.trim();
    const telLimpio = normalizarTelefonoPe(nuevoChoferTelefono);
    if (!nombreLimpio || telLimpio.length < 9) {
      mostrarAlerta('Datos incompletos', 'Ingresa el nombre y celular válido del chofer aliado.');
      return;
    }
    const nuevaLista: ChoferAliado[] = [
      ...choferesAliados,
      { id: String(Date.now()), nombre: nombreLimpio, telefono: telLimpio },
    ];
    setChoferesAliados(nuevaLista);
    setChoferSeleccionadoId(nuevaLista[nuevaLista.length - 1].id);
    setNuevoChoferNombre('');
    setNuevoChoferTelefono('');
    await AsyncStorage.setItem('tamboruta_choferes_aliados', JSON.stringify(nuevaLista)).catch(
      () => {}
    );
  };

  const quitarChoferAliado = async (id: string) => {
    const nuevaLista = choferesAliados.filter((c) => c.id !== id);
    setChoferesAliados(nuevaLista);
    if (choferSeleccionadoId === id) {
      setChoferSeleccionadoId(nuevaLista[0]?.id || '');
    }
    await AsyncStorage.setItem('tamboruta_choferes_aliados', JSON.stringify(nuevaLista)).catch(
      () => {}
    );
  };

  const getChoferParaDespacho = (sol: any): ChoferAliado | null => {
    if (choferSeleccionadoId) {
      const found = choferesAliados.find((c) => c.id === choferSeleccionadoId);
      if (found) return found;
    }
    if (choferesAliados.length > 0) return choferesAliados[0];
    if (sol?.choferTelefono) {
      return {
        id: 'sol_chofer',
        nombre: sol.choferNombre || 'Chofer',
        telefono: normalizarTelefonoPe(sol.choferTelefono),
      };
    }
    return null;
  };

  const despacharPorWhatsApp = (sol: any) => {
    const chofer = getChoferParaDespacho(sol);
    if (!chofer?.telefono) {
      mostrarAlerta('Sin chofer aliado', 'Agrega primero el nombre y celular de un chofer aliado.');
      return;
    }
    const monto = sol.precio ?? sol.precioOferta ?? 0;
    const texto = `Hola ${chofer.nombre}, carrera Tamboruta: recoger en ${sol.caserio || 'CP3'} (${
      sol.referencia || 'sin referencia'
    }) hacia ${sol.destino}. Pasajero: ${sol.clienteNombre || 'Cliente'}${
      sol.clienteTelefono ? ` (${sol.clienteTelefono})` : ''
    } · Tarifa: S/ ${monto}. ¿Vas?`;
    const url = `https://wa.me/${chofer.telefono}?text=${encodeURIComponent(texto)}`;
    Linking.openURL(url).catch(() => mostrarAlerta('Error', 'No se pudo abrir WhatsApp.'));
  };

  const llamarChoferDespacho = (sol: any) => {
    const chofer = getChoferParaDespacho(sol);
    if (!chofer?.telefono) {
      mostrarAlerta('Sin chofer aliado', 'Agrega primero el nombre y celular de un chofer aliado.');
      return;
    }
    Linking.openURL(`tel:+${chofer.telefono}`).catch(() =>
      mostrarAlerta('Error', 'No se pudo iniciar la llamada.')
    );
  };

  const actualizarMetricaHoyManual = async () => {
    setCargandoMetricaManual(true);
    try {
      const hoyId = getFechaPeruHoy();
      const snap = await getDoc(doc(db, 'metricas_diarias', hoyId));
      setMetricasHoy(snap.exists() ? snap.data() : {});
    } catch {
      mostrarAlerta('Aviso', 'No se pudo actualizar la métrica.');
    } finally {
      setCargandoMetricaManual(false);
    }
  };

  useEffect(() => {
    if (!tieneAcceso) return;

    prevMemCount.current = null;
    prevFlashCount.current = null;
    prevAlertasCount.current = null;
    prevAlDiaCount.current = null;

    // Solo notifica cuando el conteo sube DESPUÉS de la primera carga real del servidor.
    // Las cargas desde caché no notifican ni fijan la línea base inicial.
    const hayNuevos = (
      contador: { current: number | null },
      cantidad: number,
      desdeCache: boolean
    ): boolean => {
      const nuevo = contador.current !== null && !desdeCache && cantidad > contador.current;
      if (!desdeCache || contador.current !== null) contador.current = cantidad;
      return nuevo;
    };

    const qSolAbiertas = query(collection(db, 'solicitudes'), where('estado', '==', 'abierta'));
    const unsubSol = onSnapshot(qSolAbiertas, (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setSolicitudesAbiertas(lista);
    });

    const qMem = query(
      collection(db, 'solicitudes_membresia'),
      where('estado', '==', 'pendiente')
    );
    const sinPermiso = () => {};
    if (!esSuperAdmin) setLoading(false);
    const unsubMem = !esSuperAdmin ? sinPermiso : onSnapshot(
      qMem,
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        if (hayNuevos(prevMemCount, lista.length, snap.metadata.fromCache)) {
          scheduleNotification(
            '💳 Nueva Membresía por verificar',
            'Un chofer o tienda envió su voucher de pago.'
          );
        }
        setSolicitudesMembresia(lista);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const mesActual = getFechaPeruHoy().slice(0, 7);
    const qPagos = query(
      collection(db, 'solicitudes_membresia'),
      where('estado', '==', 'aprobada')
    );
    const unsubPagos = !esSuperAdmin ? sinPermiso : onSnapshot(qPagos, (snap) => {
      const lista = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .filter((p) => !p.mesContable || p.mesContable === mesActual);
      setPagosMes(lista);
    });

    const qFlash = query(
      collection(db, 'mural'),
      where('tipo', '==', 'flash'),
      where('estado', '==', 'pendiente')
    );
    const unsubFlash = !esSuperAdmin ? sinPermiso : onSnapshot(qFlash, (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      if (hayNuevos(prevFlashCount, lista.length, snap.metadata.fromCache)) {
        scheduleNotification(
          '⚡ Nueva solicitud Flash (S/ 3)',
          'Una tienda quiere destacar su producto por 24 horas.'
        );
      }
      setSolicitudesFlash(lista);
    });

    const unsubAlDia = onSnapshot(
      consultaAlDiaPorRevisar(),
      (snap) => {
        if (hayNuevos(prevAlDiaCount, snap.size, snap.metadata.fromCache)) {
          scheduleNotification(
            '🔥 Nuevo tema para Al Día',
            'Un vecino envió un tema. Revísalo antes de que se publique.'
          );
        }
        setAlDiaPorRevisar(snap.size);
      },
      () => setAlDiaPorRevisar(0)
    );

    const unsubReportes = onSnapshot(collection(db, 'reportes'), (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      // 🚨 Estafas pendientes primero; luego lo más reciente
      lista.sort((a, b) => {
        const ea = a.prioridad === 'estafa' && a.estado !== 'resuelto' ? 1 : 0;
        const eb = b.prioridad === 'estafa' && b.estado !== 'resuelto' ? 1 : 0;
        if (ea !== eb) return eb - ea;
        return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
      });
      const pendientes = lista.filter((r) => r.estado !== 'resuelto');
      if (hayNuevos(prevAlertasCount, pendientes.length, snap.metadata.fromCache)) {
        scheduleNotification(
          '⚠️ Nueva Alerta de Cancelaciones / Reporte',
          'Revisa la pestaña Alertas en tu panel de Admin.'
        );
      }
      setAlertasReportes(lista);
    });

    const unsubUsers = onSnapshot(collection(db, 'usuarios'), (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      setTodosUsuarios(lista);
    });

    const unsubConfig = onSnapshot(doc(db, 'configuracion', 'pagos'), (d) => {
      if (d.exists()) {
        const cfg = d.data() as any;
        if (cfg.qrUrl) setQrUrl(cfg.qrUrl);
        if (cfg.numeroYape) setNumeroYape(cfg.numeroYape);
        if (cfg.titularYape) setTitularYapeAdmin(cfg.titularYape);
        if (cfg.guiaPago) setGuiaPagoTexto(cfg.guiaPago);
      }
    });

    const unsubVideo = onSnapshot(doc(db, 'configuracion', 'video_promo'), (d) => {
      if (d.exists()) {
        const v = d.data() as any;
        setVideoPromoUrl(v.videoUrl || '');
        setVideoPromoActivo(Boolean(v.activo));
      }
    });

    const unsubEnc = onSnapshot(collection(db, 'encuestas'), (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setEncuestasLista(lista);
    });

    const qSoporte = query(collection(db, 'soporte_supervisor'), orderBy('fecha', 'desc'));
    const unsubSoporte = onSnapshot(qSoporte, (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      setMensajesSoporte(lista);
    });

    const hoyId = getFechaPeruHoy();
    getDoc(doc(db, 'metricas_diarias', hoyId))
      .then((d) => setMetricasHoy(d.exists() ? d.data() : {}))
      .catch(() => {});

    return () => {
      unsubSol();
      unsubMem();
      unsubPagos();
      unsubFlash();
      unsubAlDia();
      unsubReportes();
      unsubUsers();
      unsubConfig();
      unsubVideo();
      unsubEnc();
      unsubSoporte();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tieneAcceso, esSuperAdmin]);

  // 📞 Contactos medidos del mes (llamadas, central y WhatsApp de tiendas). ≤ 31 lecturas:
  // se cargan al abrir el panel y con "↻ Actualizar", no cada 5 minutos.
  const [contactosMes, setContactosMes] = useState<Awaited<ReturnType<typeof leerContactosDelMes>> | null>(null);
  const cargarContactos = () => {
    leerContactosDelMes()
      .then(setContactosMes)
      .catch(() => setContactosMes(null));
  };
  useEffect(() => {
    if (tieneAcceso) cargarContactos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tieneAcceso]);

  // Pulso del pueblo: cuenta en el servidor (sin descargar documentos) lo creado hoy y en 7 días
  const cargarPulso = async () => {
    setCargandoPulso(true);
    const inicioHoy = new Date();
    inicioHoy.setHours(0, 0, 0, 0);
    const hace7 = new Date(inicioHoy.getTime() - 6 * 24 * 60 * 60 * 1000);

    const contar = async (coleccion: string, desde: Date): Promise<number | null> => {
      try {
        const filtros =
          coleccion === 'mural'
            ? [where('tipo', '==', 'comunidad'), where('createdAt', '>=', Timestamp.fromDate(desde))]
            : [where('createdAt', '>=', Timestamp.fromDate(desde))];
        const snap = await getCountFromServer(query(collection(db, coleccion), ...filtros));
        return snap.data().count;
      } catch {
        if (coleccion !== 'mural') return null;
        // Si el índice tipo+createdAt aún no existe, cuenta todo el Mural de ese rango
        try {
          const snap = await getCountFromServer(
            query(collection(db, 'mural'), where('createdAt', '>=', Timestamp.fromDate(desde)))
          );
          return snap.data().count;
        } catch {
          return null;
        }
      }
    };

    const [pH, rH, aH, pS, rS, aS, resumenVisitas] = await Promise.all([
      contar('solicitudes', inicioHoy),
      contar('reservas', inicioHoy),
      contar('mural', inicioHoy),
      contar('solicitudes', hace7),
      contar('reservas', hace7),
      contar('mural', hace7),
      obtenerResumenVisitas().catch(() => null),
    ]);
    setVisitas(resumenVisitas);
    leerConectados()
      .then((c) => setConectadosAhora({ cuentas: c.cuentas.length, invitados: c.invitados }))
      .catch(() => setConectadosAhora(null));
    leerEmbudo()
      .then(setEmbudo)
      .catch(() => setEmbudo(null));
    setPulsoHoy({ pedidos: pH, reservas: rH, avisos: aH });
    setPulsoSemana({ pedidos: pS, reservas: rS, avisos: aS });
    setCargandoPulso(false);
  };

  useEffect(() => {
    if (!tieneAcceso) return;
    cargarPulso();
    const intervalo = setInterval(cargarPulso, 5 * 60 * 1000);
    return () => clearInterval(intervalo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tieneAcceso]);

  // Enlace con ?ref=wa para compartir en grupos de WhatsApp y medir cuántos llegan por ahí
  const compartirEnlaceWhatsApp = async () => {
    const mensaje = `🛵 Pide tu mototaxi y mira las tiendas de CP3 y Tambogrande en TamboRuta: ${URL_INVITACION_WHATSAPP}`;
    if (Platform.OS !== 'web') {
      try {
        await Share.share({ message: mensaje });
      } catch {}
      return;
    }
    try {
      await (navigator as any).clipboard.writeText(mensaje);
      mostrarAlerta('Enlace copiado', 'Pégalo en tus grupos de WhatsApp. Las visitas que lleguen por ahí se cuentan en el Pulso.');
    } catch {
      if (typeof window !== 'undefined') window.prompt('Copia este mensaje para WhatsApp:', mensaje);
    }
  };

  // Enlace para la bio de TikTok (?ref=tt): ahí sí se puede tocar
  const copiarEnlaceTiktok = async () => {
    if (Platform.OS !== 'web') {
      try {
        await Share.share({ message: URL_INVITACION_TIKTOK });
      } catch {}
      return;
    }
    try {
      await (navigator as any).clipboard.writeText(URL_INVITACION_TIKTOK);
      mostrarAlerta(
        'Enlace de TikTok copiado',
        'Pégalo en el perfil (bio) de tu cuenta de TikTok. Las visitas que lleguen por ahí se cuentan en el Pulso.'
      );
    } catch {
      if (typeof window !== 'undefined') window.prompt('Copia este enlace para TikTok:', URL_INVITACION_TIKTOK);
    }
  };

  // Cobranza rápida: +días, +Flash y cambio de plan en 1 toque
  const renovarDias = async (u: any, dias: number) => {
    if (cuentaProcesando) return;
    setCuentaProcesando(u.id);
    try {
      const planActual = u.plan && u.plan !== 'gratis' ? u.plan : 'plata';
      const nuevaFecha = await extenderMembresia(u.id, planActual, dias);
      mostrarAlerta(
        'Plan renovado',
        `${u.nombreTienda || u.nombre} +${dias} días. Vence el ${new Date(nuevaFecha).toLocaleDateString('es-PE')}.`
      );
    } catch {
      mostrarAlerta('Error', 'No se pudo renovar. Revisa la conexión.');
    } finally {
      setCuentaProcesando(null);
    }
  };

  const sumarFlash = async (u: any) => {
    if (cuentaProcesando) return;
    setCuentaProcesando(u.id);
    try {
      const cupos = await darCuposFlash(u.id, 1);
      mostrarAlerta(
        'Flash agregado',
        `${u.nombreTienda || u.nombre} tiene ${cupos} cupo(s) Flash: puede destacar un producto por 24 h desde su Tienda.`
      );
    } catch {
      mostrarAlerta('Error', 'No se pudo agregar el Flash.');
    } finally {
      setCuentaProcesando(null);
    }
  };

  const ponerPlan = async (u: any, plan: PlanAdmin) => {
    if (cuentaProcesando || u.plan === plan) return;
    setCuentaProcesando(u.id);
    try {
      await cambiarPlan(u.id, plan);
    } catch {
      mostrarAlerta('Error', 'No se pudo cambiar el plan.');
    } finally {
      setCuentaProcesando(null);
    }
  };

  // Migración única: cuentas antiguas que aún guardan DNI/fotos en usuarios/{uid}
  const migradosRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!esSuperAdmin) return;
    const pendientes = todosUsuarios.filter(
      (u) => tieneDatosPrivadosLegacy(u) && !migradosRef.current.has(u.id)
    );
    if (pendientes.length === 0) return;
    (async () => {
      for (const u of pendientes) {
        migradosRef.current.add(u.id);
        await migrarDatosPrivadosLegacy(u.id, u).catch(() => {
          migradosRef.current.delete(u.id);
        });
      }
    })();
  }, [todosUsuarios, esSuperAdmin]);

  const resolverReporte = async (repId: string) => {
    await updateDoc(doc(db, 'reportes', repId), {
      estado: 'resuelto',
      resueltoPor: user?.nombre || 'Admin',
      resueltoEn: serverTimestamp(),
    }).catch(() => {});
  };

  /** Suspender 24 h / 7 días, bloquear o quitar la sanción (bloqueadoHasta lo respeta firestore.rules). */
  const sancionarUsuario = async (
    acusadoUid: string | undefined,
    acusadoNombre: string | undefined,
    sancion: Sancion,
    reporteId?: string
  ) => {
    if (!acusadoUid || acusadoUid === 'desconocido') return;
    const DIA = 24 * 60 * 60 * 1000;
    const hasta =
      sancion === '24h'
        ? Date.now() + DIA
        : sancion === '7d'
          ? Date.now() + 7 * DIA
          : sancion === 'permanente'
            ? Date.now() + BLOQUEO_PERMANENTE_MS
            : 0;
    const textos: Record<Sancion, string> = {
      '24h': 'suspendido por 24 horas',
      '7d': 'suspendido por 7 días',
      permanente: 'bloqueado (hasta que lo desbloquees)',
      quitar: 'desbloqueado',
    };

    const ejecutar = async () => {
      try {
        await updateDoc(doc(db, 'usuarios', acusadoUid), {
          bloqueadoHasta: hasta,
          ...(sancion !== 'quitar' ? { sancionadoPor: user?.nombre || 'Admin' } : {}),
        });
        if (reporteId && sancion !== 'quitar') {
          await updateDoc(doc(db, 'reportes', reporteId), {
            estado: 'resuelto',
            accionTomada: sancion === 'permanente' ? 'bloqueo_permanente' : `suspension_${sancion}`,
            resueltoPor: user?.nombre || 'Admin',
            resueltoEn: serverTimestamp(),
          });
        }
        mostrarAlerta('Listo', `${acusadoNombre || 'El usuario'} quedó ${textos[sancion]}.`);
      } catch {
        mostrarAlerta('Error', 'No se pudo aplicar la acción. Revisa tus permisos o la conexión.');
      }
    };

    if (sancion === 'permanente') {
      if (Platform.OS === 'web') {
        if (window.confirm(`¿Bloquear a ${acusadoNombre || 'este usuario'}?`)) void ejecutar();
      } else {
        Alert.alert('Bloquear cuenta', `¿Bloquear a ${acusadoNombre || 'este usuario'}?`, [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Bloquear', style: 'destructive', onPress: () => void ejecutar() },
        ]);
      }
      return;
    }
    await ejecutar();
  };

  /** Sello "🛡️ Verificado en la zona" para tiendas y choferes. */
  const alternarVerificacion = async (u: any) => {
    const verificar = !esCuentaVerificada(u);
    try {
      // Al dar el sello se guarda QUÉ se revisó en persona y CUÁNDO (se muestra a los vecinos)
      const detalle = u.rol === 'chofer' ? { dni: true, placa: true } : { dni: true, local: true };
      await updateDoc(
        doc(db, 'usuarios', u.id),
        verificar
          ? {
              estadoVerificacion: 'verificado',
              verificadoEn: Date.now(),
              verificacionDetalle: detalle,
              verificadoPor: user?.nombre || 'Admin',
            }
          : { estadoVerificacion: 'sin_verificar', verificadoEn: null, verificacionDetalle: null }
      );
      invalidarCuentasVerificadas();
      mostrarAlerta(
        verificar ? 'Cuenta verificada' : 'Sello retirado',
        verificar
          ? `${u.nombreTienda || u.nombre} ya muestra "🛡️ Verificado por TamboRuta" (${
              u.rol === 'chofer' ? 'DNI y placa revisados' : 'DNI y local revisados'
            }). Solo da el sello si lo revisaste EN PERSONA.`
          : `${u.nombreTienda || u.nombre} vuelve a mostrarse como "👤 Vecino" (sin verificar).`
      );
    } catch {
      mostrarAlerta('Error', 'No se pudo cambiar la verificación.');
    }
  };

  /** Carga el chat completo de un reporte (tienda o viaje). */
  const verChatReportado = async (rep: any) => {
    const coleccion: 'chats_tienda' | 'chats' | null = rep.chatId
      ? rep.chatColeccion === 'chats'
        ? 'chats'
        : 'chats_tienda'
      : rep.viajeId
        ? 'chats'
        : null;
    const chatId: string | undefined = rep.chatId || rep.viajeId;
    if (!coleccion || !chatId) return;
    setChatReportado({ titulo: rep.acusadoNombre || 'Chat reportado', mensajes: [], cargando: true });
    try {
      const snap = await getDocs(
        query(collection(db, coleccion, chatId, 'mensajes'), orderBy('createdAt', 'asc'), limit(200))
      );
      setChatReportado({
        titulo: `${coleccion === 'chats' ? 'Viaje' : 'Chat de tienda'} · ${rep.acusadoNombre || ''}`,
        cargando: false,
        mensajes: snap.docs.map((d) => {
          const m = d.data() as any;
          const ms = m.createdAt?.seconds ? m.createdAt.seconds * 1000 : 0;
          return {
            id: d.id,
            quien: m.tipo === 'sistema' ? 'Sistema' : m.senderNombre || 'Usuario',
            texto: m.texto || (m.imageUrl ? '📷 Imagen' : ''),
            fecha: ms ? new Date(ms).toLocaleString('es-PE') : '',
          };
        }),
      });
    } catch {
      setChatReportado(null);
      mostrarAlerta('Error', 'No se pudo cargar el chat reportado.');
    }
  };

  const eliminarVoucherStorage = async (url?: string) => {
    if (!url || !url.startsWith('http')) return;
    try {
      await deleteObject(ref(getStorage(), url));
    } catch {}
  };

  const aprobarChoferVerificado = async (chofer: any) => {
    try {
      // Cuentas antiguas: saca DNI/fotos de usuarios/{uid} antes de aprobar
      await migrarDatosPrivadosLegacy(chofer.id, chofer);
      const resultado = await activarPruebaGratis(chofer.id, {
        estadoVerificacion: 'verificado',
        estadoMembresia: 'activa',
      });
      await marcarVerificacionRevisada(chofer.id, 'verificado', user?.uid || 'admin');
      mostrarAlerta(
        'Titularidad Verificada',
        resultado.otorgada
          ? `${chofer.nombre} ya tiene el sello Verificado y ${DIAS_PRUEBA_GRATIS} días gratis.`
          : `${chofer.nombre} ya tiene el sello Verificado. Ya había usado su prueba gratis, así que su vencimiento no cambió.`
      );
    } catch {
      mostrarAlerta('Error', 'No se pudo verificar.');
    }
  };

  const aprobarMembresia = async (sol: any) => {
    if (!puedeMembresias) {
      mostrarAlerta('Sin permiso', 'El Super Admin no te habilitó aprobar membresías.');
      return;
    }
    try {
      const dias = Number(sol.dias || 30);
      const plan = sol.plan || 'plata';
      // Suma sobre la fecha vigente sin pisar días ya pagados (lib/membresias)
      await extenderMembresia(sol.uid, plan, dias);

      await eliminarVoucherStorage(sol.voucherUrl);

      await updateDoc(doc(db, 'solicitudes_membresia', sol.id), {
        estado: 'aprobada',
        voucherUrl: 'eliminado_storage',
        revisadoPor: user?.nombre || 'Admin',
        aprobadoEn: serverTimestamp(),
      });

      mostrarAlerta(
        'Membresía activada',
        `Plan ${sol.planNombre} (+${dias} días) activado. El voucher se eliminó de Storage.`
      );
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo aprobar.');
    }
  };

  const rechazarMembresia = async (sol: any) => {
    await eliminarVoucherStorage(sol.voucherUrl);
    await updateDoc(doc(db, 'solicitudes_membresia', sol.id), {
      estado: 'rechazada',
      voucherUrl: 'eliminado_storage',
      revisadoPor: user?.nombre || 'Admin',
    }).catch(() => {});
  };

  const aprobarFlash = async (item: any) => {
    if (!puedeFlash) {
      mostrarAlerta('Sin permiso', 'El Super Admin no te habilitó aprobar anuncios Flash.');
      return;
    }
    try {
      const expiraEn = Date.now() + 24 * 60 * 60 * 1000;
      if (item.productoId) {
        await updateDoc(doc(db, 'productos', item.productoId), {
          flash: true,
          flashExpiraEn: expiraEn,
          estadoPromocion: 'aprobado',
        }).catch(() => {});
      }

      await eliminarVoucherStorage(item.voucherUrl);

      await updateDoc(doc(db, 'mural', item.id), {
        estado: 'activa',
        voucherUrl: 'eliminado_storage',
        expiraEn,
        revisadoPor: user?.nombre || 'Admin',
        aprobadoEn: serverTimestamp(),
      });

      mostrarAlerta(
        'Flash publicado (24h)',
        'El producto ya gira en la sección Flash de Tienda y el voucher fue limpiado.'
      );
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo aprobar el Flash.');
    }
  };

  const rechazarFlash = async (item: any) => {
    await eliminarVoucherStorage(item.voucherUrl);
    await updateDoc(doc(db, 'mural', item.id), {
      estado: 'rechazada',
      voucherUrl: 'eliminado_storage',
      revisadoPor: user?.nombre || 'Admin',
    }).catch(() => {});
  };

  const toggleAyudante = async (targetUser: any) => {
    if (!esSuperAdmin) return;
    const esModActual = Boolean(targetUser.esAyudante || targetUser.rol === 'moderador');
    try {
      if (esModActual) {
        await updateDoc(doc(db, 'usuarios', targetUser.id), {
          rol:
            targetUser.rolAnterior && targetUser.rolAnterior !== 'pasajero'
              ? targetUser.rolAnterior
              : 'cliente',
          esAyudante: false,
          permisos: null,
        });
        mostrarAlerta('Actualizado', `${targetUser.nombre} ya no es ayudante.`);
      } else {
        await updateDoc(doc(db, 'usuarios', targetUser.id), {
          rolAnterior: targetUser.rol || 'cliente',
          rol: 'moderador',
          esAyudante: true,
          permisos: {
            revisarReportes: true,
            moderarMural: true,
            // ⛈️ Alerta del Pueblo: solo si el Super Admin lo autoriza (Equipo → interruptor)
            alertaPueblo: false,
          },
        });
        mostrarAlerta(
          'Ayudante asignado',
          `${targetUser.nombre} ahora puede revisar reportes y aprobar temas de Al Día. Cobros, planes, central y Yape siguen siendo solo tuyos.`
        );
      }
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo cambiar el rol.');
    }
  };

  const togglePermisoAyudante = async (
    targetUser: any,
    clave: 'revisarReportes' | 'moderarMural' | 'alertaPueblo'
  ) => {
    if (!esSuperAdmin) return;
    const actuales = targetUser.permisos || { revisarReportes: true, moderarMural: true, alertaPueblo: false };
    // alertaPueblo solo vale si es true explícito (firestore.rules); el resto, si no es false
    const valorActual = clave === 'alertaPueblo' ? actuales[clave] === true : actuales[clave] !== false;
    await updateDoc(doc(db, 'usuarios', targetUser.id), {
      permisos: {
        ...actuales,
        [clave]: !valorActual,
      },
    }).catch(() => {});
  };

  const seleccionarVideoGaleria = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        const asset = res.assets[0];
        setSubiendoVideo(true);
        // Extensión real del video (mp4, mov, webm...) en lugar de asumir siempre .mp4
        const extDesdeMime = asset.mimeType?.startsWith('video/')
          ? asset.mimeType.split('/')[1]?.replace('quicktime', 'mov')
          : undefined;
        const extDesdeNombre = asset.fileName?.split('.').pop()?.toLowerCase();
        const extension = extDesdeMime || extDesdeNombre || 'mp4';
        const url = await subirImagenStorage(
          asset.uri,
          `configuracion/video_promo_${Date.now()}.${extension}`
        );
        setVideoPromoUrl(url);
        setVideoPromoActivo(true);
        mostrarAlerta('Video listo', 'Pulsa Guardar Video Promo para activarlo en tu pantalla.');
      }
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo subir el video.');
    } finally {
      setSubiendoVideo(false);
    }
  };

  const guardarVideoPromo = async () => {
    if (!esSuperAdmin) return;
    setGuardandoVideo(true);
    try {
      await setDoc(
        doc(db, 'configuracion', 'video_promo'),
        {
          videoUrl: videoPromoUrl.trim(),
          activo: videoPromoActivo,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      mostrarAlerta('Video guardado', videoPromoActivo ? 'Activado.' : 'Desactivado.');
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo guardar.');
    } finally {
      setGuardandoVideo(false);
    }
  };

  const subirImagenQr = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6,
      });
      if (!res.canceled && res.assets[0].uri) {
        setSubiendoQr(true);
        const url = await subirImagenStorage(res.assets[0].uri, `configuracion/qr_yape_oficial.jpg`);
        setQrUrl(url);
      }
    } catch {
      mostrarAlerta('Error', 'No se pudo subir la imagen del QR.');
    } finally {
      setSubiendoQr(false);
    }
  };

  const guardarConfigPagos = async () => {
    if (!esSuperAdmin) return;
    setGuardandoConfig(true);
    try {
      await setDoc(
        doc(db, 'configuracion', 'pagos'),
        {
          qrUrl: qrUrl.trim(),
          numeroYape: numeroYape.trim(),
          titularYape: titularYapeAdmin.trim(),
          guiaPago: guiaPagoTexto.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      mostrarAlerta(
        'Guardado',
        'Tu QR, número de Yape y guía visual ya están activos en toda la app.'
      );
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo guardar.');
    } finally {
      setGuardandoConfig(false);
    }
  };

  const lanzarEncuesta = async () => {
    if (!esSuperAdmin) return;
    if (!preguntaEncuesta.trim()) {
      mostrarAlerta('Faltan datos', 'Escribe la pregunta de la encuesta.');
      return;
    }
    if (tipoEncuesta === 'cerrada' && (!opcion1.trim() || !opcion2.trim())) {
      mostrarAlerta(
        'Faltan datos',
        'Escribe al menos 2 opciones de respuesta para la encuesta cerrada.'
      );
      return;
    }
    setCreandoEncuesta(true);
    try {
      const semanaActual = obtenerSemanaActual();
      for (const enc of encuestasLista) {
        if (enc.activa && enc.semana === semanaActual) {
          await updateDoc(doc(db, 'encuestas', enc.id), { activa: false }).catch(() => {});
        }
      }

      const datosEncuesta: any = {
        pregunta: preguntaEncuesta.trim(),
        tipo: tipoEncuesta,
        semana: semanaActual,
        activa: true,
        creadoPor: user?.nombre || 'Super Admin',
        createdAt: serverTimestamp(),
      };

      if (tipoEncuesta === 'cerrada') {
        const opciones = [opcion1.trim(), opcion2.trim()];
        if (opcion3.trim()) opciones.push(opcion3.trim());
        datosEncuesta.opciones = opciones;
        datosEncuesta.votos = {};
      } else {
        datosEncuesta.respuestas = {};
      }

      await addDoc(collection(db, 'encuestas'), datosEncuesta);

      setPreguntaEncuesta('');
      setOpcion1('');
      setOpcion2('');
      setOpcion3('');
      mostrarAlerta(
        'Encuesta semanal publicada',
        `Semana ${semanaActual}. Los usuarios la verán al abrir TamboRuta.`
      );
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo crear la encuesta.');
    } finally {
      setCreandoEncuesta(false);
    }
  };

  const cerrarEncuesta = async (encId: string) => {
    await updateDoc(doc(db, 'encuestas', encId), { activa: false }).catch(() => {});
  };

  const obtenerSemanaActual = () => {
    const ahora = new Date();
    const enero4 = new Date(ahora.getFullYear(), 0, 4);
    const diffDias = Math.floor((ahora.getTime() - enero4.getTime()) / 86400000);
    const numSemana = Math.ceil((diffDias + enero4.getDay() + 1) / 7);
    return `${ahora.getFullYear()}-W${String(numSemana).padStart(2, '0')}`;
  };

  const marcarSoporteResuelto = async (solId: string) => {
    await updateDoc(doc(db, 'soporte_supervisor', solId), {
      atendido: true,
      resueltoEn: serverTimestamp(),
    }).catch(() => {});
  };

  const eliminarMensajeSoporte = (solId: string) => {
    confirmarAccion('Eliminar consulta', '¿Seguro que deseas eliminar este mensaje?', () => {
      updateDoc(doc(db, 'soporte_supervisor', solId), {
        eliminado: true,
      }).catch(() => {});
    });
  };

  if (!tieneAcceso) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: 20,
          backgroundColor: '#f9fafb',
        }}
      >
        <AlertTriangle color="#ef4444" size={48} />
        <Text style={{ fontSize: 18, fontWeight: '800', color: '#111827', marginTop: 12 }}>
          Acceso Denegado
        </Text>
        <Text style={{ color: '#6b7280', textAlign: 'center', marginTop: 6, marginBottom: 20 }}>
          No tienes permisos de administración para ver este panel.
        </Text>
        <Pressable
          onPress={() => router.replace('/(tabs)/perfil' as any)}
          style={{
            backgroundColor: '#059669',
            paddingVertical: 12,
            paddingHorizontal: 24,
            borderRadius: 12,
          }}
        >
          <Text style={{ color: '#fff', fontWeight: '700' }}>Volver al perfil</Text>
        </Pressable>
      </View>
    );
  }

  const choferesPendientes = todosUsuarios.filter(
    (u) => u.rol === 'chofer' && u.estadoVerificacion === 'pendiente'
  );
  const choferesPendientesConDatos = choferesPendientes.map((ch) => {
    const v = verificacionesPendientes[ch.id];
    return {
      ...ch,
      dniNumero: v?.dniNumero ?? ch.dniNumero ?? '—',
      fotoDniUrl: v?.fotoDniUrl ?? ch.fotoDniUrl,
      fotoPlacaUrl: v?.fotoPlacaUrl ?? ch.fotoPlacaUrl,
    };
  });
  const choferesEnLineaReales = todosUsuarios.filter(
    (u) => u.rol === 'chofer' && u.enLinea === true
  );
  const alertasPendientes = alertasReportes.filter((r) => r.estado !== 'resuelto');

  const rolesContados = {
    invitado: Number(metricasHoy['roles.invitado'] ?? metricasHoy.roles?.invitado ?? 0),
    cliente: Number(metricasHoy['roles.cliente'] ?? metricasHoy.roles?.cliente ?? 0),
    chofer: Number(metricasHoy['roles.chofer'] ?? metricasHoy.roles?.chofer ?? 0),
    vendedor: Number(metricasHoy['roles.vendedor'] ?? metricasHoy.roles?.vendedor ?? 0),
  };

  const horasActivas = Array.from({ length: 24 }, (_, h) => {
    const key = String(h).padStart(2, '0');
    const cant = Number(metricasHoy[`horas.${key}`] ?? metricasHoy.horas?.[key] ?? 0);
    return { hora: `${key}:00`, cant };
  }).filter((item) => item.cant > 0);

  const soporteSinAtender = mensajesSoporte.filter((m) => !m.atendido && !m.eliminado).length;
  const pestanasAdmin: { id: AdminTab; etiqueta: string; color: string; urgente?: boolean }[] = [
    { id: 'despacho', etiqueta: `🛵 Despacho (${solicitudesAbiertas.length})`, color: '#16a34a' },
    ...(esSuperAdmin ? [{
      id: 'membresias' as AdminTab,
      etiqueta: `💳 Pagos (${solicitudesMembresia.length})`,
      color: '#059669',
      urgente: solicitudesMembresia.length > 0,
    },
    {
      id: 'flash' as AdminTab,
      etiqueta: `⚡ Flash (${solicitudesFlash.length})`,
      color: '#d97706',
      urgente: solicitudesFlash.length > 0,
    }] : []),
    ...(puedeReportes ? [{
      id: 'alertas' as AdminTab,
      etiqueta: `🚨 Alertas (${alertasPendientes.length})`,
      color: '#dc2626',
      urgente: alertasPendientes.length > 0,
    }] : []),
    { id: 'equipo', etiqueta: `👥 Cuentas (${choferesPendientes.length})`, color: '#111827' },
    {
      id: 'soporte',
      etiqueta: `💬 Soporte (${soporteSinAtender})`,
      color: '#0284c7',
      urgente: soporteSinAtender > 0,
    },
    { id: 'metricas', etiqueta: '📊 Métricas', color: '#0d9488' },
    { id: 'pueblo', etiqueta: '⛈️ Central, alerta y teléfonos', color: '#b91c1c' },
    ...(esSuperAdmin ? [{ id: 'config' as AdminTab, etiqueta: '🔑 Mi QR', color: '#7c3aed' }] : []),
  ];

  // Cobranza: tiendas y choferes por estado de plan (los que vencen primero arriba)
  const esCuentaCobrable = (u: any) => u.rol === 'tienda' || u.rol === 'chofer';
  const conteoCobranza = {
    porVencer: todosUsuarios.filter(
      (u) => esCuentaCobrable(u) && estadoPlan(u).tipo === 'por_vencer'
    ).length,
    vencidos: todosUsuarios.filter((u) => esCuentaCobrable(u) && estadoPlan(u).tipo === 'vencido')
      .length,
  };

  const tiendasVerificadas = todosUsuarios.filter(
    (u) => u.rol === 'tienda' && esCuentaVerificada(u)
  ).length;
  const choferesVerificados = todosUsuarios.filter(
    (u) => u.rol === 'chofer' && esCuentaVerificada(u)
  ).length;

  const usuariosFiltrados = todosUsuarios.filter((u) => {
    if (u.id === user?.uid) return false;
    if (filtroCuentas === 'tiendas' && u.rol !== 'tienda') return false;
    if (filtroCuentas === 'choferes' && u.rol !== 'chofer') return false;
    if (filtroCuentas === 'por_vencer' && !(esCuentaCobrable(u) && estadoPlan(u).tipo === 'por_vencer'))
      return false;
    if (filtroCuentas === 'vencidos' && !(esCuentaCobrable(u) && estadoPlan(u).tipo === 'vencido'))
      return false;
    const q = busquedaUsuario.toLowerCase().trim();
    if (!q) return true;
    return (
      (u.nombre || '').toLowerCase().includes(q) ||
      (u.nombreTienda || '').toLowerCase().includes(q) ||
      (u.placa || '').toLowerCase().includes(q)
    );
  });

  const cuentasVisibles =
    filtroCuentas === 'por_vencer' || filtroCuentas === 'vencidos'
      ? [...usuariosFiltrados].sort((a, b) => estadoPlan(a).dias - estadoPlan(b).dias)
      : usuariosFiltrados;

  return (
    <View style={{ flex: 1, backgroundColor: '#f9fafb' }}>
      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: Platform.OS === 'web' ? 16 : 52,
          paddingBottom: 12,
          backgroundColor: '#fff',
          borderBottomWidth: 1,
          borderColor: '#e5e7eb',
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <Pressable
            onPress={() => router.replace('/(tabs)' as any)}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: '#f3f4f6',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <ArrowLeft color="#111827" size={20} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
              {esSuperAdmin ? 'Super Admin 👑' : 'Panel de Ayudante 🛡️'}
            </Text>
            <Text style={{ color: '#6b7280', fontSize: 12 }}>
              {esSuperAdmin
                ? 'Despacho temporal, métricas reales, pagos y alertas'
                : 'Reportes, Al Día y despacho · 🔒 cobros y planes: solo Super Admin'}
            </Text>
          </View>
        </View>

        {/* Pulso del pueblo: actividad real de hoy y de los últimos 7 días */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
        >
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/(tabs)/mural',
                params: { seccion: 'aldia', t: String(Date.now()) },
              } as any)
            }
            style={[
              estilosPanel.pulsoCard,
              alDiaPorRevisar > 0
                ? { backgroundColor: '#fff7ed', borderColor: '#ea580c', borderWidth: 2 }
                : { backgroundColor: '#fff7ed', borderColor: '#fed7aa' },
            ]}
          >
            <Text style={estilosPanel.pulsoTitulo}>🔥 Al Día</Text>
            <Text style={estilosPanel.pulsoNumero}>{alDiaPorRevisar}</Text>
            <Text style={estilosPanel.pulsoSub}>
              {alDiaPorRevisar > 0 ? 'por revisar · toca aquí' : 'nada por revisar'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('metricas')}
            style={[estilosPanel.pulsoCard, { backgroundColor: '#f0fdf4', borderColor: '#86efac' }]}
          >
            <Text style={estilosPanel.pulsoTitulo}>🟢 Conectados ahora</Text>
            <Text style={estilosPanel.pulsoNumero}>
              {conectadosAhora ? conectadosAhora.cuentas + conectadosAhora.invitados : '–'}
            </Text>
            <Text style={estilosPanel.pulsoSub}>
              {conectadosAhora
                ? `${conectadosAhora.cuentas} con cuenta · ${conectadosAhora.invitados} invitados`
                : 'últimos 10 min'}
            </Text>
            <Text style={[estilosPanel.pulsoSub, { color: '#15803d', fontWeight: '800' }]}>Ver audiencia ›</Text>
          </Pressable>
          <View style={[estilosPanel.pulsoCard, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}>
            <Text style={estilosPanel.pulsoTitulo}>👀 Visitantes únicos</Text>
            <Text style={estilosPanel.pulsoNumero}>{visitas?.hoyUnicos ?? '–'}</Text>
            <Text style={estilosPanel.pulsoSub}>
              hoy · {visitas?.semanaUnicos ?? '–'} en 7 días
            </Text>
            {visitas && visitas.porDia.some((d) => (d.unicos ?? 0) > 0) && (
              <View style={estilosPanel.miniBarras}>
                {visitas.porDia.map((d) => {
                  const max = Math.max(1, ...visitas.porDia.map((x) => x.unicos ?? 0));
                  const alto = Math.max(2, Math.round(((d.unicos ?? 0) / max) * 22));
                  return <View key={d.fecha} style={[estilosPanel.miniBarra, { height: alto }]} />;
                })}
              </View>
            )}
          </View>
          <View style={[estilosPanel.pulsoCard, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }]}>
            <Text style={estilosPanel.pulsoTitulo}>💬 Llegaron por WhatsApp</Text>
            <Text style={estilosPanel.pulsoNumero}>{visitas?.hoyWhatsapp ?? '–'}</Text>
            <Text style={estilosPanel.pulsoSub}>
              hoy · {visitas?.semanaWhatsapp ?? '–'} en 7 días
            </Text>
            <Text style={estilosPanel.pulsoSub}>
              Hoy: 🎵 TikTok {visitas?.hoyTiktok ?? '–'} · 📘 Facebook {visitas?.hoyFacebook ?? '–'}
            </Text>
            <Pressable onPress={compartirEnlaceWhatsApp} style={estilosPanel.pulsoBotonMini}>
              <Text style={estilosPanel.pulsoBotonMiniTxt}>🔗 Copiar enlace</Text>
            </Pressable>
            <Pressable
              onPress={copiarEnlaceTiktok}
              style={[estilosPanel.pulsoBotonMini, { backgroundColor: '#111827' }]}
            >
              <Text style={estilosPanel.pulsoBotonMiniTxt}>🎵 Enlace TikTok</Text>
            </Pressable>
          </View>
          <View style={[estilosPanel.pulsoCard, { backgroundColor: '#eff6ff', borderColor: '#93c5fd' }]}>
            <Text style={estilosPanel.pulsoTitulo}>📞 Contactos hoy</Text>
            <Text style={estilosPanel.pulsoNumero}>
              {contactosMes
                ? contactosMes.hoy.llamada_chofer + contactosMes.hoy.central_whatsapp + contactosMes.hoy.whatsapp_tienda
                : '–'}
            </Text>
            <Text style={estilosPanel.pulsoSub}>
              📞 chofer {contactosMes?.hoy.llamada_chofer ?? '–'} · 📲 central{' '}
              {contactosMes?.hoy.central_whatsapp ?? '–'} · 💬 tiendas {contactosMes?.hoy.whatsapp_tienda ?? '–'}
            </Text>
            <Text style={estilosPanel.pulsoSub}>
              Mes: {contactosMes
                ? contactosMes.porTipo.llamada_chofer +
                  contactosMes.porTipo.central_whatsapp +
                  contactosMes.porTipo.whatsapp_tienda
                : '–'}
            </Text>
          </View>
          <View style={estilosPanel.pulsoCard}>
            <Text style={estilosPanel.pulsoTitulo}>📲 App instalada</Text>
            <Text style={estilosPanel.pulsoNumero}>{visitas?.hoyApp ?? '–'}</Text>
            <Text style={estilosPanel.pulsoSub}>abrieron desde el ícono hoy</Text>
          </View>
          {[
            { icono: '🛵', titulo: 'Pedidos moto', hoy: pulsoHoy.pedidos, semana: pulsoSemana.pedidos },
            { icono: '🛒', titulo: 'Reservas', hoy: pulsoHoy.reservas, semana: pulsoSemana.reservas },
            { icono: '📢', titulo: 'Avisos Mural', hoy: pulsoHoy.avisos, semana: pulsoSemana.avisos },
          ].map((t) => (
            <View key={t.titulo} style={estilosPanel.pulsoCard}>
              <Text style={estilosPanel.pulsoTitulo}>
                {t.icono} {t.titulo}
              </Text>
              <Text style={estilosPanel.pulsoNumero}>{t.hoy ?? '–'}</Text>
              <Text style={estilosPanel.pulsoSub}>hoy · {t.semana ?? '–'} en 7 días</Text>
            </View>
          ))}
          <View style={[estilosPanel.pulsoCard, { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}>
            <Text style={estilosPanel.pulsoTitulo}>🛡️ Verificados</Text>
            <Text style={estilosPanel.pulsoNumero}>{tiendasVerificadas}</Text>
            <Text style={estilosPanel.pulsoSub}>
              negocios · {choferesVerificados} choferes
            </Text>
          </View>
          <Pressable
            onPress={() => {
              cargarPulso();
              cargarContactos();
            }}
            disabled={cargandoPulso}
            style={[estilosPanel.pulsoCard, { justifyContent: 'center', alignItems: 'center', minWidth: 76 }]}
          >
            {cargandoPulso ? (
              <ActivityIndicator color="#059669" />
            ) : (
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#059669' }}>↻ Actualizar</Text>
            )}
          </Pressable>
        </ScrollView>

        {/* 🚪 Embudo de conversión por origen (1 vez por celular y por día, sin staff) */}
        {embudo && (
          <View style={estilosPanel.embudoCaja}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
              <Text style={[estilosPanel.pulsoTitulo, { flex: 1 }]}>
                🚪 Embudo {verEmbudoSemana ? 'de los últimos 7 días' : 'de hoy'}
              </Text>
              <Pressable onPress={() => setVerEmbudoSemana((v) => !v)} hitSlop={8}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#059669' }}>
                  {verEmbudoSemana ? 'Ver hoy' : 'Ver 7 días'}
                </Text>
              </Pressable>
            </View>
            {(() => {
              const datos = verEmbudoSemana ? embudo.semana : embudo.hoy;
              const columnas: { id: 'todos' | 'wa' | 'fb' | 'tt'; etiqueta: string }[] = [
                { id: 'todos', etiqueta: 'Todos' },
                ...ORIGENES_EMBUDO.filter((o) => ['wa', 'fb', 'tt'].includes(o.id)).map((o) => ({
                  id: o.id as 'wa' | 'fb' | 'tt',
                  etiqueta: o.id === 'wa' ? 'WhatsApp' : o.id === 'fb' ? 'Facebook' : 'TikTok',
                })),
              ];
              // "Llegaron" sale de las visitas únicas (solo hay desglose por red para hoy)
              const llegaron = (col: string): number | null => {
                if (!visitas) return null;
                if (verEmbudoSemana) {
                  if (col === 'todos') return visitas.semanaUnicos;
                  if (col === 'wa') return visitas.semanaWhatsapp;
                  return null;
                }
                if (col === 'todos') return visitas.hoyUnicos;
                if (col === 'wa') return visitas.hoyWhatsapp;
                if (col === 'fb') return visitas.hoyFacebook;
                if (col === 'tt') return visitas.hoyTiktok;
                return null;
              };
              return (
                <View>
                  <View style={estilosPanel.embudoFila}>
                    <Text style={[estilosPanel.embudoPaso, { fontWeight: '900' }]}>Paso</Text>
                    {columnas.map((c) => (
                      <Text key={c.id} style={[estilosPanel.embudoNum, { fontWeight: '900', fontSize: 11 }]}>
                        {c.etiqueta}
                      </Text>
                    ))}
                  </View>
                  {PASOS_EMBUDO.map((paso) => (
                    <View key={paso.id} style={estilosPanel.embudoFila}>
                      <Text style={estilosPanel.embudoPaso}>{paso.etiqueta}</Text>
                      {columnas.map((c) => {
                        const v =
                          paso.id === 'llegaron'
                            ? llegaron(c.id)
                            : valorEmbudo(datos, c.id, paso.id);
                        return (
                          <Text key={c.id} style={estilosPanel.embudoNum}>
                            {v === null ? '–' : v}
                          </Text>
                        );
                      })}
                    </View>
                  ))}
                  <Text style={estilosPanel.pulsoSub}>
                    Si "Les pedimos cuenta" es alto y "Crearon cuenta" bajo, el registro los está espantando.
                    {'\n'}Dentro de Facebook/WhatsApp/TikTok hoy:{' '}
                    {valorEmbudo(embudo.hoy, 'todos', 'navegador_interno')} llegaron a la pantalla de cuenta.
                  </Text>
                </View>
              );
            })()}
          </View>
        )}

        {/* Pestañas en cuadrícula: todas visibles en un celular angosto, sin deslizar */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {pestanasAdmin.map((t) => {
            const activa = tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                style={{
                  flexGrow: 1,
                  flexBasis: '30%',
                  minHeight: 44,
                  paddingHorizontal: 8,
                  paddingVertical: 8,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: activa ? t.color : '#f3f4f6',
                  borderWidth: t.urgente && !activa ? 1.5 : 0,
                  borderColor: '#dc2626',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontWeight: '800',
                    fontSize: 13,
                    color: activa ? '#fff' : t.urgente ? '#b91c1c' : '#374151',
                  }}
                >
                  {t.etiqueta}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color="#059669" style={{ marginTop: 40 }} />
      ) : tab === 'despacho' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 14,
              marginBottom: 14,
              borderWidth: 1,
              borderColor: despachoHabilitado ? '#86efac' : '#e5e7eb',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ fontSize: 15, fontWeight: '900', color: '#111827' }}>
                  Despacho Puente WhatsApp / Llamada (Temporal)
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                  {despachoHabilitado
                    ? 'Activo para el arranque en CP3. Apágalo cuando la app camine sola.'
                    : 'Pausado. Ya no se usa el puente manual por WhatsApp/llamada.'}
                </Text>
              </View>
              <Switch value={despachoHabilitado} onValueChange={toggleDespachoTemporal} />
            </View>
          </View>

          {!despachoHabilitado ? (
            <View
              style={{
                backgroundColor: '#fff',
                borderRadius: 16,
                padding: 24,
                alignItems: 'center',
                borderWidth: 1,
                borderColor: '#e5e7eb',
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#374151' }}>
                Despacho temporal desactivado
              </Text>
              <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 4, textAlign: 'center' }}>
                Puedes volver a encender el interruptor de arriba en cualquier momento si lo necesitas.
              </Text>
            </View>
          ) : (
            <>
              <View
                style={{
                  backgroundColor: '#fff',
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 14,
                  borderWidth: 1,
                  borderColor: '#e5e7eb',
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#111827', marginBottom: 8 }}>
                  Choferes aliados de CP3 para avisar al toque
                </Text>

                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                  <TextInput
                    value={nuevoChoferNombre}
                    onChangeText={setNuevoChoferNombre}
                    placeholder="Nombre (Ej: Primo Juan)"
                    style={[inputStyle, { flex: 1, marginBottom: 0 }]}
                  />
                  <TextInput
                    value={nuevoChoferTelefono}
                    onChangeText={setNuevoChoferTelefono}
                    placeholder="Celular (9XXXXXXXX)"
                    keyboardType="phone-pad"
                    style={[inputStyle, { flex: 1, marginBottom: 0 }]}
                  />
                </View>

                <Pressable
                  onPress={agregarChoferAliado}
                  style={{
                    backgroundColor: '#059669',
                    paddingVertical: 10,
                    borderRadius: 10,
                    alignItems: 'center',
                    marginBottom: 10,
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                    + Guardar chofer aliado
                  </Text>
                </Pressable>

                {choferesAliados.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {choferesAliados.map((ch) => {
                      const sel = ch.id === choferSeleccionadoId;
                      return (
                        <View
                          key={ch.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            backgroundColor: sel ? '#ecfdf5' : '#f9fafb',
                            borderWidth: 1,
                            borderColor: sel ? '#059669' : '#d1d5db',
                            borderRadius: 12,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            marginRight: 8,
                          }}
                        >
                          <Pressable onPress={() => setChoferSeleccionadoId(ch.id)}>
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '800',
                                color: sel ? '#065f46' : '#374151',
                              }}
                            >
                              {sel ? '● ' : ''}
                              {ch.nombre} ({ch.telefono})
                            </Text>
                          </Pressable>
                          <Pressable onPress={() => quitarChoferAliado(ch.id)}>
                            <X color="#dc2626" size={14} />
                          </Pressable>
                        </View>
                      );
                    })}
                  </ScrollView>
                )}
              </View>

              <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827', marginBottom: 10 }}>
                Solicitudes abiertas ({solicitudesAbiertas.length})
              </Text>

              {solicitudesAbiertas.length === 0 ? (
                <View
                  style={{
                    backgroundColor: '#fff',
                    borderRadius: 16,
                    padding: 24,
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: '#e5e7eb',
                  }}
                >
                  <Text style={{ color: '#9ca3af', fontSize: 13 }}>
                    No hay solicitudes abiertas en este momento.
                  </Text>
                </View>
              ) : (
                solicitudesAbiertas.map((sol) => {
                  const monto = sol.precio ?? sol.precioOferta ?? 0;
                  return (
                    <View
                      key={sol.id}
                      style={{
                        backgroundColor: '#fff',
                        borderRadius: 16,
                        padding: 14,
                        marginBottom: 10,
                        borderWidth: 1,
                        borderColor: '#e5e7eb',
                      }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontWeight: '800', fontSize: 15, color: '#111827' }}>
                          {sol.caserio || 'CP3'} → {sol.destino}
                        </Text>
                        <Text style={{ fontSize: 17, fontWeight: '900', color: '#059669' }}>
                          S/ {monto}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 12, color: '#4b5563', marginTop: 3 }}>
                        Cliente: {sol.clienteNombre || 'Pasajero'}
                        {sol.clienteTelefono ? ` · Cel: ${sol.clienteTelefono}` : ''}
                      </Text>
                      {sol.referencia ? (
                        <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                          Ref: {sol.referencia}
                        </Text>
                      ) : null}

                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                        <Pressable
                          onPress={() => despacharPorWhatsApp(sol)}
                          style={{
                            flex: 1,
                            backgroundColor: '#16a34a',
                            paddingVertical: 10,
                            borderRadius: 10,
                            flexDirection: 'row',
                            justifyContent: 'center',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <Send color="#fff" size={15} />
                          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                            WhatsApp Chofer
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => llamarChoferDespacho(sol)}
                          style={{
                            flex: 1,
                            backgroundColor: '#0284c7',
                            paddingVertical: 10,
                            borderRadius: 10,
                            flexDirection: 'row',
                            justifyContent: 'center',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <Phone color="#fff" size={15} />
                          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                            Llamar Chofer
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
      ) : tab === 'membresias' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827', marginBottom: 10 }}>
            Solicitudes de Membresía Pendientes
          </Text>
          {solicitudesMembresia.length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                paddingVertical: 28,
                backgroundColor: '#fff',
                borderRadius: 16,
              }}
            >
              <Crown color="#d1d5db" size={36} />
              <Text style={{ color: '#9ca3af', marginTop: 8, fontSize: 13 }}>
                No hay pagos de membresía pendientes.
              </Text>
            </View>
          ) : (
            solicitudesMembresia.map((item) => (
              <View
                key={item.id}
                style={{
                  backgroundColor: '#fff',
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 12,
                  borderWidth: 1,
                  borderColor: '#e5e7eb',
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontWeight: '800', color: '#111827', fontSize: 15 }}>
                    {item.nombre} ({item.rol})
                  </Text>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: '#059669' }}>
                    S/ {item.monto}.00
                  </Text>
                </View>
                <Text style={{ color: '#4b5563', fontSize: 13, marginTop: 3 }}>
                  Plan: <Text style={{ fontWeight: '700' }}>{item.planNombre}</Text> (+{item.dias}{' '}
                  días)
                </Text>
                <Text style={{ color: '#4b5563', fontSize: 13 }}>
                  Titular Yape: <Text style={{ fontWeight: '800' }}>{item.titularYape}</Text> · Op: #
                  {item.codigoOperacion}
                </Text>

                {item.iaAnalisis && (
                  <View
                    style={{
                      backgroundColor: '#ecfdf5',
                      padding: 8,
                      borderRadius: 8,
                      marginTop: 6,
                      borderWidth: 1,
                      borderColor: '#a7f3d0',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#047857' }}>
                      🤖 IA OCR ({item.iaAnalisis.confianza}):
                    </Text>
                    <Text style={{ fontSize: 11, color: '#065f46' }}>
                      {item.iaAnalisis.resumenTexto}
                    </Text>
                  </View>
                )}

                {item.voucherUrl && item.voucherUrl.startsWith('http') && (
                  <Pressable
                    onPress={() => setModalImagen(item.voucherUrl)}
                    style={{ marginVertical: 10 }}
                  >
                    <Image
                      source={{ uri: item.voucherUrl }}
                      style={{ width: '100%', height: 170, borderRadius: 10 }}
                      resizeMode="cover"
                    />
                    <Text
                      style={{
                        color: '#059669',
                        fontSize: 11,
                        fontWeight: '700',
                        textAlign: 'center',
                        marginTop: 4,
                      }}
                    >
                      Toca para ampliar voucher
                    </Text>
                  </Pressable>
                )}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <Pressable
                    onPress={() => aprobarMembresia(item)}
                    style={{
                      flex: 2,
                      backgroundColor: '#059669',
                      paddingVertical: 11,
                      borderRadius: 10,
                      alignItems: 'center',
                      flexDirection: 'row',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    <CheckCircle2 color="#fff" size={16} />
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                      Aprobar y borrar foto
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => rechazarMembresia(item)}
                    style={{
                      flex: 1,
                      backgroundColor: '#fee2e2',
                      paddingVertical: 11,
                      borderRadius: 10,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>
                      Rechazar
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}

          <View style={{ marginTop: 22 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <FileText color="#111827" size={18} />
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827' }}>
                Pagos verificados este mes ({pagosMes.length})
              </Text>
            </View>
            {pagosMes.length === 0 ? (
              <Text style={{ color: '#6b7280', fontSize: 13 }}>
                Aún no hay pagos aprobados este mes.
              </Text>
            ) : (
              pagosMes.map((pago) => {
                const uActual = todosUsuarios.find((u) => u.id === pago.uid);
                const diasQuedan = uActual?.fechaVencimiento
                  ? Math.max(
                      0,
                      Math.ceil((uActual.fechaVencimiento - Date.now()) / (1000 * 60 * 60 * 24))
                    )
                  : 0;
                return (
                  <View
                    key={pago.id}
                    style={{
                      backgroundColor: '#fff',
                      padding: 12,
                      borderRadius: 12,
                      marginBottom: 8,
                      borderWidth: 1,
                      borderColor: '#e5e7eb',
                    }}
                  >
                    <Text style={{ fontWeight: '800', fontSize: 13, color: '#111827' }}>
                      {pago.nombre} · Yape: {pago.titularYape}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#4b5563' }}>
                      Op #{pago.codigoOperacion} · S/ {pago.monto}.00 · Aprobado por:{' '}
                      {pago.revisadoPor || 'Admin'}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#059669', fontWeight: '700', marginTop: 2 }}>
                      Le quedan {diasQuedan} días · Voucher eliminado ✓
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      ) : tab === 'flash' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827', marginBottom: 10 }}>
            Validación Modo Flash en Tienda (S/ 3 · 24h)
          </Text>
          {solicitudesFlash.length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                paddingVertical: 30,
                backgroundColor: '#fff',
                borderRadius: 16,
              }}
            >
              <Zap color="#d1d5db" size={36} />
              <Text style={{ color: '#9ca3af', marginTop: 8, fontSize: 13 }}>
                No hay promociones Flash pendientes de aprobación.
              </Text>
            </View>
          ) : (
            solicitudesFlash.map((item) => (
              <View
                key={item.id}
                style={{
                  backgroundColor: '#fff',
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 12,
                  borderWidth: 1,
                  borderColor: '#fde68a',
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontWeight: '800', color: '#111827', fontSize: 15 }}>
                    {item.autorNombre || item.tiendaNombre || 'Tienda'}
                  </Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: '#d97706' }}>
                    S/ {item.monto || 3}.00
                  </Text>
                </View>
                <Text style={{ color: '#374151', fontSize: 13, marginTop: 3 }}>
                  {item.titulo || item.productoNombre}
                </Text>
                <Text style={{ color: '#4b5563', fontSize: 12 }}>
                  Titular Yape: {item.titularYape || '-'} · Op: #{item.codigoOperacion || '-'}
                </Text>

                {item.voucherUrl && item.voucherUrl.startsWith('http') && (
                  <Pressable
                    onPress={() => setModalImagen(item.voucherUrl)}
                    style={{ marginVertical: 10 }}
                  >
                    <Image
                      source={{ uri: item.voucherUrl }}
                      style={{ width: '100%', height: 170, borderRadius: 10 }}
                      resizeMode="contain"
                    />
                  </Pressable>
                )}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <Pressable
                    onPress={() => aprobarFlash(item)}
                    style={{
                      flex: 2,
                      backgroundColor: '#d97706',
                      paddingVertical: 11,
                      borderRadius: 10,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                      Activar Flash 24h (Borra foto)
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => rechazarFlash(item)}
                    style={{
                      flex: 1,
                      backgroundColor: '#fee2e2',
                      paddingVertical: 11,
                      borderRadius: 10,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>
                      Rechazar
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      ) : tab === 'alertas' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <AlertTriangle color="#dc2626" size={18} />
            <Text style={{ fontSize: 15, fontWeight: '900', color: '#111827' }}>
              Alertas de Cancelaciones (&gt; 3) y Reportes ({alertasReportes.length})
            </Text>
          </View>
          <Text style={{ color: '#6b7280', fontSize: 12, marginBottom: 12 }}>
            Aquí llegan automáticamente las alertas cuando un usuario supera 3 cancelaciones o envía
            un reporte.
          </Text>

          {alertasReportes.length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                paddingVertical: 30,
                backgroundColor: '#fff',
                borderRadius: 16,
              }}
            >
              <ShieldCheck color="#059669" size={36} />
              <Text style={{ color: '#9ca3af', marginTop: 8, fontSize: 13 }}>
                No hay alertas ni reportes registrados.
              </Text>
            </View>
          ) : (
            alertasReportes.map((rep) => {
              const esReincidencia = rep.tipo === 'cancelaciones_reiteradas';
              const estaResuelto = rep.estado === 'resuelto';
              const acusado = todosUsuarios.find((u) => u.id === rep.acusadoUid);
              const acusadoBloqueado = estaBloqueado(acusado);
              const mensajesEvidencia: string[] = Array.isArray(rep.mensajesSnapshot)
                ? rep.mensajesSnapshot
                : [];
              const tieneChat = Boolean(rep.chatId || rep.viajeId);
              const abierto = Boolean(reportesAbiertos[rep.id]);
              return (
                <View
                  key={rep.id}
                  style={{
                    backgroundColor: '#fff',
                    borderRadius: 16,
                    padding: 14,
                    marginBottom: 12,
                    borderWidth: 1.5,
                    borderColor: estaResuelto
                      ? '#e5e7eb'
                      : esReincidencia
                        ? '#dc2626'
                        : '#f59e0b',
                    opacity: estaResuelto ? 0.72 : 1,
                  }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                      marginBottom: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '900',
                        color: esReincidencia ? '#dc2626' : '#b45309',
                        flexShrink: 1,
                      }}
                    >
                      {esReincidencia
                        ? `⚠️ REINCIDENCIA (${rep.cancelacionesAcumuladas || '>3'} CANCELACIONES)`
                        : ETIQUETA_REPORTE[rep.tipo] || '🚨 REPORTE DE VIAJE'}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '800',
                        color: estaResuelto ? '#059669' : '#dc2626',
                      }}
                    >
                      {estaResuelto ? 'RESUELTO' : 'PENDIENTE'}
                    </Text>
                  </View>

                  {rep.prioridad === 'estafa' && !estaResuelto ? (
                    <Text
                      style={{
                        alignSelf: 'flex-start',
                        backgroundColor: '#dc2626',
                        color: '#fff',
                        fontWeight: '900',
                        fontSize: 11,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 6,
                        marginBottom: 6,
                        overflow: 'hidden',
                      }}
                    >
                      🚨 ESTAFA · REVISAR PRIMERO
                    </Text>
                  ) : null}
                  <Text style={{ fontWeight: '800', fontSize: 15, color: '#111827' }}>
                    Usuario: {rep.acusadoNombre || rep.reportanteNombre || 'Usuario'}
                  </Text>
                  <Text style={{ fontSize: 13, color: '#374151', marginTop: 4, lineHeight: 19 }}>
                    {rep.motivo}
                  </Text>

                  {rep.reportanteNombre ? (
                    <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>
                      Reportado por: {rep.reportanteNombre}
                    </Text>
                  ) : null}
                  {acusadoBloqueado ? (
                    <Text style={{ fontSize: 12, color: '#b91c1c', fontWeight: '800', marginTop: 4 }}>
                      🚫 Cuenta sancionada {textoBloqueo(acusado)}
                    </Text>
                  ) : null}

                  {mensajesEvidencia.length > 0 && (
                    <View style={{ marginTop: 10 }}>
                      <Pressable
                        onPress={() =>
                          setReportesAbiertos((prev) => ({ ...prev, [rep.id]: !prev[rep.id] }))
                        }
                      >
                        <Text style={{ color: '#0284c7', fontWeight: '800', fontSize: 12 }}>
                          {abierto ? '▲ Ocultar' : '▼ Ver'} últimos {mensajesEvidencia.length} mensajes
                          guardados como evidencia
                        </Text>
                      </Pressable>
                      {abierto && (
                        <View
                          style={{
                            marginTop: 6,
                            backgroundColor: '#f9fafb',
                            borderRadius: 10,
                            padding: 10,
                            gap: 4,
                          }}
                        >
                          {mensajesEvidencia.map((linea, idx) => (
                            <Text key={idx} style={{ fontSize: 14, color: '#374151', lineHeight: 20 }}>
                              {linea}
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  )}

                  {tieneChat && (
                    <Pressable
                      onPress={() => verChatReportado(rep)}
                      style={{
                        marginTop: 10,
                        backgroundColor: '#e0f2fe',
                        minHeight: 44,
                        justifyContent: 'center',
                        borderRadius: 12,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#0369a1', fontWeight: '800', fontSize: 14 }}>
                        💬 Ver chat completo
                      </Text>
                    </Pressable>
                  )}

                  {!estaResuelto && (
                    <Pressable
                      onPress={() => resolverReporte(rep.id)}
                      style={{
                        marginTop: 10,
                        backgroundColor: '#059669',
                        minHeight: 44,
                        justifyContent: 'center',
                        borderRadius: 12,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                        ✓ Marcar resuelto (sin sanción)
                      </Text>
                    </Pressable>
                  )}

                  {rep.acusadoUid && rep.acusadoUid !== 'desconocido' && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {acusadoBloqueado ? (
                        <Pressable
                          onPress={() =>
                            sancionarUsuario(rep.acusadoUid, rep.acusadoNombre, 'quitar')
                          }
                          style={estiloBotonSancion('#ecfdf5')}
                        >
                          <Text style={{ color: '#047857', fontWeight: '800', fontSize: 12 }}>
                            ✓ Quitar sanción
                          </Text>
                        </Pressable>
                      ) : (
                        <>
                          <Pressable
                            onPress={() =>
                              sancionarUsuario(rep.acusadoUid, rep.acusadoNombre, '24h', rep.id)
                            }
                            style={estiloBotonSancion('#fef3c7')}
                          >
                            <Text style={{ color: '#92400e', fontWeight: '800', fontSize: 12 }}>
                              Suspender 24h
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() =>
                              sancionarUsuario(rep.acusadoUid, rep.acusadoNombre, '7d', rep.id)
                            }
                            style={estiloBotonSancion('#fee2e2')}
                          >
                            <Text style={{ color: '#b91c1c', fontWeight: '800', fontSize: 12 }}>
                              Suspender 7 días
                            </Text>
                          </Pressable>
                          {esSuperAdmin && (
                            <Pressable
                              onPress={() =>
                                sancionarUsuario(rep.acusadoUid, rep.acusadoNombre, 'permanente', rep.id)
                              }
                              style={estiloBotonSancion('#dc2626')}
                            >
                              <Ban color="#fff" size={13} />
                              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                                Bloquear cuenta
                              </Text>
                            </Pressable>
                          )}
                        </>
                      )}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      ) : tab === 'equipo' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          {esSuperAdmin && choferesPendientes.length > 0 && (
            <View style={{ marginBottom: 18 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <ShieldCheck color="#b45309" size={18} />
                <Text style={{ fontSize: 15, fontWeight: '900', color: '#b45309' }}>
                  Choferes esperando validación de titularidad ({choferesPendientes.length})
                </Text>
              </View>
              {choferesPendientesConDatos.map((ch) => (
                <View
                  key={ch.id}
                  style={{
                    backgroundColor: '#fff',
                    borderRadius: 14,
                    padding: 14,
                    marginBottom: 10,
                    borderWidth: 1.5,
                    borderColor: '#f59e0b',
                  }}
                >
                  <Text style={{ fontWeight: '800', fontSize: 15, color: '#111827' }}>
                    {ch.nombre}
                  </Text>
                  <Text style={{ fontSize: 12, color: '#4b5563', marginTop: 2 }}>
                    DNI: {ch.dniNumero} · Placa: {ch.placa} ({ch.vehiculoModelo})
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8 }}>
                    {ch.fotoDniUrl ? (
                      <Pressable onPress={() => setModalImagen(ch.fotoDniUrl)} style={{ flex: 1 }}>
                        <Image
                          source={{ uri: ch.fotoDniUrl }}
                          style={{ width: '100%', height: 110, borderRadius: 8 }}
                          resizeMode="cover"
                        />
                      </Pressable>
                    ) : null}
                    {ch.fotoPlacaUrl ? (
                      <Pressable onPress={() => setModalImagen(ch.fotoPlacaUrl)} style={{ flex: 1 }}>
                        <Image
                          source={{ uri: ch.fotoPlacaUrl }}
                          style={{ width: '100%', height: 110, borderRadius: 8 }}
                          resizeMode="cover"
                        />
                      </Pressable>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => aprobarChoferVerificado(ch)}
                    style={{
                      backgroundColor: '#059669',
                      paddingVertical: 11,
                      borderRadius: 10,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                      ✓ Verificar Titularidad ({DIAS_PRUEBA_GRATIS} días gratis)
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          <Text style={{ fontSize: 16, fontWeight: '800', color: '#111827', marginBottom: 4 }}>
            Usuarios y Equipo de Ayudantes
          </Text>
          <Text style={{ color: '#6b7280', fontSize: 12, marginBottom: 12 }}>
            {esSuperAdmin
              ? 'Busca cualquier vecino para nombrarlo Ayudante (sin acceso a tu QR Yape):'
              : 'Listado de usuarios registrados:'}
          </Text>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#fff',
              borderRadius: 12,
              paddingHorizontal: 12,
              borderWidth: 1,
              borderColor: '#e5e7eb',
              marginBottom: 12,
            }}
          >
            <Search color="#9ca3af" size={18} />
            <TextInput
              value={busquedaUsuario}
              onChangeText={setBusquedaUsuario}
              placeholder="Buscar por nombre, tienda o placa..."
              style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 14 }}
            />
          </View>

          {/* Filtros de cobranza en 1 toque */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {(
              [
                { id: 'todos', etiqueta: 'Todos', fondo: '#111827' },
                { id: 'tiendas', etiqueta: '🛒 Tiendas', fondo: '#0284c7' },
                { id: 'choferes', etiqueta: '🛵 Choferes', fondo: '#16a34a' },
                {
                  id: 'por_vencer',
                  etiqueta: `⚠️ Vence pronto (${conteoCobranza.porVencer})`,
                  fondo: '#d97706',
                },
                {
                  id: 'vencidos',
                  etiqueta: `🔴 Vencidos (${conteoCobranza.vencidos})`,
                  fondo: '#dc2626',
                },
              ] as { id: FiltroCuentas; etiqueta: string; fondo: string }[]
            ).map((f) => {
              const activo = filtroCuentas === f.id;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => setFiltroCuentas(f.id)}
                  style={[
                    estilosPanel.filtroChip,
                    { backgroundColor: activo ? f.fondo : '#fff', borderWidth: 1, borderColor: activo ? f.fondo : '#e5e7eb' },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={{ fontWeight: '800', fontSize: 13, color: activo ? '#fff' : '#374151' }}
                  >
                    {f.etiqueta}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {cuentasVisibles.length === 0 ? (
            <Text style={{ color: '#9ca3af', textAlign: 'center', marginVertical: 20 }}>
              No hay cuentas en este filtro.
            </Text>
          ) : null}

          {cuentasVisibles.map((u) => {
            const esMod = Boolean(u.esAyudante || u.rol === 'moderador');
            const plan = estadoPlan(u);
            const procesando = cuentaProcesando === u.id;
            const perms = u.permisos || { revisarReportes: true, moderarMural: true, alertaPueblo: false };

            return (
              <View
                key={u.id}
                style={{
                  backgroundColor: '#fff',
                  borderRadius: 14,
                  padding: 14,
                  marginBottom: 10,
                  borderWidth: esMod ? 1.5 : 1,
                  borderColor: esMod ? '#059669' : '#e5e7eb',
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 150 }}>
                    <Text style={{ fontWeight: '800', fontSize: 16, color: '#111827' }}>
                      {u.nombreTienda || u.nombre || 'Usuario'}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#6b7280' }}>
                      Rol: {esMod ? '🛡️ AYUDANTE' : u.rol}
                    </Text>
                  </View>

                  {esSuperAdmin && (
                    <Pressable
                      onPress={() => toggleAyudante(u)}
                      style={{
                        backgroundColor: esMod ? '#fee2e2' : '#059669',
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 10,
                      }}
                    >
                      <Text
                        style={{
                          color: esMod ? '#dc2626' : '#fff',
                          fontWeight: '800',
                          fontSize: 12,
                        }}
                      >
                        {esMod ? 'Quitar ayudante' : 'Hacer ayudante'}
                      </Text>
                    </Pressable>
                  )}
                </View>

                {/* Cobranza rápida: estado del plan y renovación en 1 toque */}
                {esSuperAdmin && esCuentaCobrable(u) && !esMod && (
                  <View style={{ marginTop: 4 }}>
                    <View style={[estilosPanel.etiquetaPlan, { backgroundColor: plan.fondo }]}>
                      <Text style={{ color: plan.color, fontWeight: '900', fontSize: 14 }}>
                        {plan.texto}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>
                      Plan: {ETIQUETA_PLAN[u.plan || 'gratis'] || u.plan}
                      {u.rol === 'tienda' ? ` · Flash disponibles: ${u.flashGratisMes || 0}` : ''}
                      {u.rol === 'tienda' && contactosMes
                        ? ` · 💬 ${contactosMes.porTienda[u.id] || 0} contactos este mes`
                        : ''}
                      {typeof u.fechaVencimiento === 'number' && u.fechaVencimiento > 0
                        ? ` · Vence: ${new Date(u.fechaVencimiento).toLocaleDateString('es-PE')}`
                        : ''}
                    </Text>

                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#374151', marginTop: 10 }}>
                      Pagó por Yape → renovar:
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      <Pressable
                        disabled={procesando}
                        onPress={() => renovarDias(u, 7)}
                        style={[estiloBotonSancion('#d1fae5'), procesando && { opacity: 0.5 }]}
                      >
                        <Text style={{ color: '#065f46', fontWeight: '900', fontSize: 14 }}>+7 días</Text>
                      </Pressable>
                      <Pressable
                        disabled={procesando}
                        onPress={() => renovarDias(u, 30)}
                        style={[estiloBotonSancion('#059669'), procesando && { opacity: 0.5 }]}
                      >
                        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14 }}>+30 días</Text>
                      </Pressable>
                      {u.rol === 'tienda' && (
                        <Pressable
                          disabled={procesando}
                          onPress={() => sumarFlash(u)}
                          style={[estiloBotonSancion('#fef3c7'), procesando && { opacity: 0.5 }]}
                        >
                          <Text style={{ color: '#92400e', fontWeight: '900', fontSize: 14 }}>
                            +24h Flash
                          </Text>
                        </Pressable>
                      )}
                    </View>

                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#374151', marginTop: 10 }}>
                      Cambiar plan:
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                      {(['gratis', 'plata', 'oro'] as PlanAdmin[]).map((pl) => {
                        const activo = (u.plan || 'gratis') === pl;
                        return (
                          <Pressable
                            key={pl}
                            disabled={procesando || activo}
                            onPress={() => ponerPlan(u, pl)}
                            style={[
                              estiloBotonSancion(activo ? '#111827' : '#f3f4f6'),
                              { minWidth: 0 },
                              procesando && { opacity: 0.5 },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              style={{
                                color: activo ? '#fff' : '#374151',
                                fontWeight: '800',
                                fontSize: 13,
                              }}
                            >
                              {ETIQUETA_PLAN[pl]}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    {procesando ? (
                      <ActivityIndicator color="#059669" style={{ marginTop: 6 }} />
                    ) : null}
                  </View>
                )}

                {/* Confianza y sanciones: sello verificado (tiendas/choferes) y bloqueos */}
                {!esMod && (
                  <View style={{ marginTop: 10, gap: 6 }}>
                    <Text style={{ fontSize: 12, color: '#6b7280' }}>
                      {esCuentaVerificada(u) ? '🛡️ Verificado en la zona' : '⚠️ Sin verificar'}
                      {estaBloqueado(u) ? ` · 🚫 Sancionado ${textoBloqueo(u)}` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {esSuperAdmin && (u.rol === 'tienda' || u.rol === 'chofer') && (
                        <Pressable
                          onPress={() => alternarVerificacion(u)}
                          style={estiloBotonSancion(esCuentaVerificada(u) ? '#f3f4f6' : '#ecfdf5')}
                        >
                          <Text
                            style={{
                              color: esCuentaVerificada(u) ? '#374151' : '#047857',
                              fontWeight: '800',
                              fontSize: 12,
                            }}
                          >
                            {esCuentaVerificada(u) ? 'Quitar sello' : '🛡️ Verificar'}
                          </Text>
                        </Pressable>
                      )}
                      {estaBloqueado(u) ? (
                        <Pressable
                          onPress={() =>
                            sancionarUsuario(u.id, u.nombreTienda || u.nombre, 'quitar')
                          }
                          style={estiloBotonSancion('#ecfdf5')}
                        >
                          <Text style={{ color: '#047857', fontWeight: '800', fontSize: 12 }}>
                            ✓ Desbloquear
                          </Text>
                        </Pressable>
                      ) : (
                        <>
                          <Pressable
                            onPress={() => sancionarUsuario(u.id, u.nombreTienda || u.nombre, '7d')}
                            style={estiloBotonSancion('#fee2e2')}
                          >
                            <Text style={{ color: '#b91c1c', fontWeight: '800', fontSize: 12 }}>
                              Suspender 7 días
                            </Text>
                          </Pressable>
                          {esSuperAdmin && (
                            <Pressable
                              onPress={() =>
                                sancionarUsuario(u.id, u.nombreTienda || u.nombre, 'permanente')
                              }
                              style={estiloBotonSancion('#dc2626')}
                            >
                              <Ban color="#fff" size={13} />
                              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                                Bloquear
                              </Text>
                            </Pressable>
                          )}
                        </>
                      )}
                    </View>
                  </View>
                )}
                {esMod && esSuperAdmin && (
                  <View
                    style={{
                      marginTop: 12,
                      paddingTop: 10,
                      borderTopWidth: 1,
                      borderColor: '#f3f4f6',
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#065f46' }}>
                      Tareas habilitadas para este ayudante:
                    </Text>
                    <Text style={{ fontSize: 11, color: '#6b7280' }}>
                      🔒 Siempre solo tuyo: pagos y planes, Flash, verificación y DNI, central de WhatsApp, Yape
                      oficial y bloqueos permanentes.
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 13, color: '#374151', flex: 1, paddingRight: 8 }}>
                        🚨 Revisar reportes (estafas primero) y sancionar hasta 7 días
                      </Text>
                      <Switch
                        value={perms.revisarReportes !== false}
                        onValueChange={() => togglePermisoAyudante(u, 'revisarReportes')}
                      />
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 13, color: '#374151', flex: 1, paddingRight: 8 }}>
                        🔥 Aprobar temas de Al Día y limpiar el Mural
                      </Text>
                      <Switch
                        value={perms.moderarMural !== false}
                        onValueChange={() => togglePermisoAyudante(u, 'moderarMural')}
                      />
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 13, color: '#374151', flex: 1, paddingRight: 8 }}>
                        ⛈️ Publicar o apagar la Alerta del Pueblo
                      </Text>
                      <Switch
                        value={perms.alertaPueblo === true}
                        onValueChange={() => togglePermisoAyudante(u, 'alertaPueblo')}
                      />
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      ) : tab === 'soporte' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
            <MessageSquare color="#0284c7" size={18} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: '#111827' }}>
              Consultas de la Guía ({mensajesSoporte.filter((m) => !m.eliminado).length})
            </Text>
          </View>
          <Text style={{ color: '#6b7280', fontSize: 12, marginBottom: 12 }}>
            Mensajes enviados por usuarios desde la sección Guía de la app.
          </Text>

          {mensajesSoporte.filter((m) => !m.eliminado).length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                paddingVertical: 30,
                backgroundColor: '#fff',
                borderRadius: 16,
              }}
            >
              <MessageSquare color="#d1d5db" size={36} />
              <Text style={{ color: '#9ca3af', marginTop: 8, fontSize: 13 }}>
                No hay consultas pendientes.
              </Text>
            </View>
          ) : (
            mensajesSoporte
              .filter((m) => !m.eliminado)
              .map((msg) => {
                const fecha = msg.fecha?.seconds
                  ? new Date(msg.fecha.seconds * 1000).toLocaleString('es-PE', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Reciente';
                return (
                  <View
                    key={msg.id}
                    style={{
                      backgroundColor: '#fff',
                      borderRadius: 14,
                      padding: 14,
                      marginBottom: 10,
                      borderWidth: 1,
                      borderColor: msg.atendido ? '#d1fae5' : '#e5e7eb',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <Text style={{ fontWeight: '800', fontSize: 14, color: '#111827' }}>
                        {msg.nombre || 'Usuario'}
                      </Text>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: msg.atendido ? '#059669' : '#d97706',
                        }}
                      >
                        {msg.atendido ? 'RESUELTO' : 'PENDIENTE'}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11, color: '#9ca3af', marginBottom: 6 }}>{fecha}</Text>
                    <Text
                      style={{ fontSize: 14, color: '#374151', lineHeight: 20, marginBottom: 10 }}
                    >
                      {msg.mensaje}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {!msg.atendido && (
                        <Pressable
                          onPress={() => marcarSoporteResuelto(msg.id)}
                          style={{
                            flex: 1,
                            backgroundColor: '#059669',
                            paddingVertical: 10,
                            borderRadius: 10,
                            alignItems: 'center',
                            flexDirection: 'row',
                            justifyContent: 'center',
                            gap: 5,
                          }}
                        >
                          <CheckCheck color="#fff" size={15} />
                          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                            Marcar resuelto
                          </Text>
                        </Pressable>
                      )}
                      <Pressable
                        onPress={() => eliminarMensajeSoporte(msg.id)}
                        style={{
                          flex: 1,
                          backgroundColor: '#fee2e2',
                          paddingVertical: 10,
                          borderRadius: 10,
                          alignItems: 'center',
                          flexDirection: 'row',
                          justifyContent: 'center',
                          gap: 5,
                        }}
                      >
                        <Trash2 color="#dc2626" size={15} />
                        <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>
                          Eliminar
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
          )}
        </ScrollView>
      ) : tab === 'pueblo' ? (
        <PanelPueblo
          autor={user?.nombre || 'Admin'}
          esSuperAdmin={esSuperAdmin}
          puedeAlerta={esSuperAdmin || permisosUser.alertaPueblo === true}
          puedeMural={esSuperAdmin || permisosUser.moderarMural !== false}
        />
      ) : tab === 'metricas' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          {/* 👥 Audiencia real: conectados, nuevos vs recurrentes, duración, ranking y qué buscan */}
          <PanelAudiencia />
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 4,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: '900', color: '#111827' }}>
              Tráfico Real de Hoy ({getFechaPeruHoy()})
            </Text>
            <Pressable
              onPress={actualizarMetricaHoyManual}
              disabled={cargandoMetricaManual}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: '#0d9488',
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 10,
              }}
            >
              <RefreshCw color="#fff" size={13} />
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>
                {cargandoMetricaManual ? 'Leyendo...' : 'Actualizar (1 lect.)'}
              </Text>
            </Pressable>
          </View>
          <Text style={{ color: '#6b7280', fontSize: 12, marginBottom: 14 }}>
            Lectura bajo demanda de 1 documento diario para ahorrar Firebase.
          </Text>

          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 14,
              marginBottom: 12,
              borderWidth: 1,
              borderColor: '#e5e7eb',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#059669' }}>
              👀 VISITAS POR SESIÓN HOY
            </Text>
            <View
              style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}
            >
              <View>
                <Text style={{ fontSize: 22, fontWeight: '900', color: '#111827' }}>
                  {Number(metricasHoy.visita_sesion_invitado || 0)}
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280' }}>Invitados</Text>
              </View>
              <View>
                <Text style={{ fontSize: 22, fontWeight: '900', color: '#059669' }}>
                  {Number(metricasHoy.visita_sesion_registrado || 0)}
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280' }}>Registrados</Text>
              </View>
              <View>
                <Text style={{ fontSize: 22, fontWeight: '900', color: '#0284c7' }}>
                  {choferesEnLineaReales.length}
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280' }}>Choferes en línea</Text>
              </View>
            </View>
          </View>

          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 14,
              marginBottom: 12,
              borderWidth: 1,
              borderColor: '#e5e7eb',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#0284c7', marginBottom: 8 }}>
              🧩 INGRESOS REALES POR ROL HOY
            </Text>
            <Text style={{ fontSize: 13, color: '#374151' }}>
              • Invitados: <Text style={{ fontWeight: '800' }}>{rolesContados.invitado}</Text> ·
              Clientes: <Text style={{ fontWeight: '800' }}>{rolesContados.cliente}</Text>
            </Text>
            <Text style={{ fontSize: 13, color: '#374151', marginTop: 4 }}>
              • Choferes: <Text style={{ fontWeight: '800' }}>{rolesContados.chofer}</Text> ·
              Tiendas/Vendedores:{' '}
              <Text style={{ fontWeight: '800' }}>{rolesContados.vendedor}</Text>
            </Text>
          </View>

          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 14,
              marginBottom: 12,
              borderWidth: 1,
              borderColor: '#e5e7eb',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#0d9488', marginBottom: 8 }}>
              🕒 CRONOGRAMA POR HORAS HOY
            </Text>
            {horasActivas.length === 0 ? (
              <Text style={{ fontSize: 12, color: '#6b7280' }}>
                Sin visitas registradas por hora aún hoy.
              </Text>
            ) : (
              horasActivas.map((h) => (
                <Text key={h.hora} style={{ fontSize: 13, color: '#374151', marginBottom: 3 }}>
                  • {h.hora}: <Text style={{ fontWeight: '800' }}>{h.cant}</Text>{' '}
                  {h.cant === 1 ? 'ingreso' : 'ingresos'}
                </Text>
              ))
            )}
          </View>

          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 14,
              borderWidth: 1,
              borderColor: '#e5e7eb',
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#111827' }}>
              ⚡ INTENCIÓN DE USO HOY
            </Text>
            <Text style={{ fontSize: 13, color: '#374151' }}>
              🛵 Clic &quot;Nueva solicitud de ruta&quot;:{' '}
              <Text style={{ fontWeight: '800' }}>
                {Number(metricasHoy.clic_pedir_moto_invitado || 0)} invitados
              </Text>{' '}
              ·{' '}
              <Text style={{ fontWeight: '800', color: '#059669' }}>
                {Number(metricasHoy.clic_pedir_moto_registrado || 0)} registrados
              </Text>
            </Text>
            <Text style={{ fontSize: 13, color: '#374151' }}>
              🏪 Clic &quot;Pedir / Reservar&quot; en Tienda:{' '}
              <Text style={{ fontWeight: '800' }}>
                {Number(metricasHoy.clic_reservar_tienda_invitado || 0)} invitados
              </Text>{' '}
              ·{' '}
              <Text style={{ fontWeight: '800', color: '#059669' }}>
                {Number(metricasHoy.clic_reservar_tienda_registrado || 0)} registrados
              </Text>
            </Text>
            <Text style={{ fontSize: 13, color: '#374151' }}>
              🔐 Clic &quot;Continuar con Google&quot;:{' '}
              <Text style={{ fontWeight: '800', color: '#0284c7' }}>
                {Number(metricasHoy.clic_login_google_invitado || 0)}
              </Text>
            </Text>
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }}>
          {/* BLOQUE 1: MI QR YAPE OFICIAL */}
          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 16,
              marginBottom: 16,
              borderWidth: 1.5,
              borderColor: '#059669',
            }}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}
            >
              <QrCode color="#059669" size={20} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#111827' }}>
                Mi QR de Yape / Plin y Guía de Pago
              </Text>
            </View>

            <Pressable
              onPress={subirImagenQr}
              style={{
                backgroundColor: '#f9fafb',
                borderWidth: 1,
                borderColor: '#d1d5db',
                borderStyle: 'dashed',
                borderRadius: 12,
                padding: 14,
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              {subiendoQr ? (
                <ActivityIndicator color="#059669" />
              ) : qrUrl ? (
                <Image
                  source={{ uri: qrUrl }}
                  style={{ width: 160, height: 160, borderRadius: 12 }}
                  resizeMode="contain"
                />
              ) : (
                <View style={{ alignItems: 'center' }}>
                  <Upload color="#059669" size={22} />
                  <Text
                    style={{ color: '#059669', fontWeight: '700', fontSize: 12, marginTop: 4 }}
                  >
                    Subir imagen de tu QR Yape / Plin
                  </Text>
                </View>
              )}
            </Pressable>

            <TextInput
              value={numeroYape}
              onChangeText={setNumeroYape}
              placeholder="Tu número de Yape / Plin (Ej: 987 654 321)"
              keyboardType="phone-pad"
              style={inputStyle}
            />
            <TextInput
              value={titularYapeAdmin}
              onChangeText={setTitularYapeAdmin}
              placeholder="Nombre del titular que sale al yapear"
              style={inputStyle}
            />
            <TextInput
              value={guiaPagoTexto}
              onChangeText={setGuiaPagoTexto}
              placeholder="Instrucciones paso a paso para el usuario..."
              multiline
              style={[inputStyle, { minHeight: 75, textAlignVertical: 'top' }]}
            />

            <Pressable
              onPress={guardarConfigPagos}
              disabled={guardandoConfig}
              style={{
                backgroundColor: '#059669',
                paddingVertical: 13,
                borderRadius: 12,
                alignItems: 'center',
                marginTop: 4,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                {guardandoConfig ? 'Guardando...' : 'Guardar QR y Guía Visual'}
              </Text>
            </Pressable>
          </View>

          {/* BLOQUE 2: VIDEO PROMO */}
          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 16,
              marginBottom: 16,
              borderWidth: 1,
              borderColor: '#c4b5fd',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <VideoIcon color="#7c3aed" size={20} />
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#111827' }}>
                  Video Promo (Solo SuperAdmin)
                </Text>
              </View>
              <Switch value={videoPromoActivo} onValueChange={setVideoPromoActivo} />
            </View>

            <Pressable
              onPress={seleccionarVideoGaleria}
              disabled={subiendoVideo}
              style={{
                backgroundColor: '#f5f3ff',
                borderWidth: 1,
                borderColor: '#c4b5fd',
                borderStyle: 'dashed',
                borderRadius: 12,
                padding: 12,
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              {subiendoVideo ? (
                <ActivityIndicator color="#7c3aed" />
              ) : (
                <Text style={{ color: '#6d28d9', fontWeight: '800', fontSize: 13 }}>
                  {videoPromoUrl ? '✓ Video cargado (Tocar para cambiar)' : '📹 Subir video desde galería'}
                </Text>
              )}
            </Pressable>

            <TextInput
              value={videoPromoUrl}
              onChangeText={setVideoPromoUrl}
              placeholder="O pega enlace directo del video (.mp4)"
              style={inputStyle}
            />

            <Pressable
              onPress={guardarVideoPromo}
              disabled={guardandoVideo}
              style={{
                backgroundColor: '#7c3aed',
                paddingVertical: 12,
                borderRadius: 12,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                {guardandoVideo ? 'Guardando...' : 'Guardar Video Promo'}
              </Text>
            </Pressable>
          </View>

          {/* BLOQUE 3: ENCUESTA SEMANAL */}
          <View
            style={{
              backgroundColor: '#fff',
              borderRadius: 16,
              padding: 16,
              borderWidth: 1,
              borderColor: '#e5e7eb',
            }}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}
            >
              <BarChart3 color="#0284c7" size={20} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#111827' }}>
                Encuesta Semanal ({obtenerSemanaActual()})
              </Text>
            </View>

            <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6 }}>
              Tipo de encuesta:
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <Pressable
                onPress={() => setTipoEncuesta('cerrada')}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  borderRadius: 10,
                  alignItems: 'center',
                  backgroundColor: tipoEncuesta === 'cerrada' ? '#0284c7' : '#f3f4f6',
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '800',
                    color: tipoEncuesta === 'cerrada' ? '#fff' : '#374151',
                  }}
                >
                  Cerrada (opciones)
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setTipoEncuesta('abierta')}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  borderRadius: 10,
                  alignItems: 'center',
                  backgroundColor: tipoEncuesta === 'abierta' ? '#0284c7' : '#f3f4f6',
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '800',
                    color: tipoEncuesta === 'abierta' ? '#fff' : '#374151',
                  }}
                >
                  Abierta (texto libre)
                </Text>
              </Pressable>
            </View>

            <TextInput
              value={preguntaEncuesta}
              onChangeText={setPreguntaEncuesta}
              placeholder="Pregunta (Ej: ¿Qué ruta nueva debemos agregar?)"
              style={inputStyle}
            />

            {tipoEncuesta === 'cerrada' && (
              <>
                <TextInput
                  value={opcion1}
                  onChangeText={setOpcion1}
                  placeholder="Opción 1"
                  style={inputStyle}
                />
                <TextInput
                  value={opcion2}
                  onChangeText={setOpcion2}
                  placeholder="Opción 2"
                  style={inputStyle}
                />
                <TextInput
                  value={opcion3}
                  onChangeText={setOpcion3}
                  placeholder="Opción 3 (opcional)"
                  style={inputStyle}
                />
              </>
            )}

            {tipoEncuesta === 'abierta' && (
              <View
                style={{
                  backgroundColor: '#f0f9ff',
                  borderRadius: 10,
                  padding: 10,
                  marginBottom: 8,
                  borderWidth: 1,
                  borderColor: '#bae6fd',
                }}
              >
                <Text style={{ fontSize: 12, color: '#0369a1', fontWeight: '600' }}>
                  El usuario responderá escribiendo libremente su opinión en un campo de texto.
                </Text>
              </View>
            )}

            <Pressable
              onPress={lanzarEncuesta}
              disabled={creandoEncuesta}
              style={{
                backgroundColor: '#0284c7',
                paddingVertical: 13,
                borderRadius: 12,
                alignItems: 'center',
                marginTop: 4,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                {creandoEncuesta ? 'Publicando...' : 'Publicar Encuesta Semanal'}
              </Text>
            </Pressable>

            {encuestasLista.map((enc) => {
              const totalParticipaciones =
                enc.tipo === 'abierta'
                  ? Object.keys(enc.respuestas || {}).length
                  : Object.keys(enc.votos || {}).length;
              return (
                <View
                  key={enc.id}
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTopWidth: 1,
                    borderColor: '#f3f4f6',
                  }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontWeight: '800', color: '#111827', flex: 1 }}>
                      {enc.pregunta}
                    </Text>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '800',
                        color: enc.activa ? '#059669' : '#9ca3af',
                      }}
                    >
                      {enc.activa ? 'ACTIVA' : 'CERRADA'} · {enc.tipo || 'cerrada'}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                    Semana: {enc.semana || '-'} · Participaciones: {totalParticipaciones}
                  </Text>
                  {enc.tipo === 'abierta' &&
                    enc.respuestas &&
                    Object.keys(enc.respuestas).length > 0 && (
                      <View style={{ marginTop: 6, gap: 4 }}>
                        {Object.entries(enc.respuestas).map(([uidResp, texto]) => (
                          <View
                            key={uidResp}
                            style={{
                              backgroundColor: '#f9fafb',
                              borderRadius: 8,
                              padding: 8,
                              borderWidth: 1,
                              borderColor: '#e5e7eb',
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#6b7280' }}>
                              {uidResp.slice(0, 6)}
                            </Text>
                            <Text style={{ fontSize: 13, color: '#111827', marginTop: 2 }}>
                              {texto as string}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  {enc.activa && (
                    <Pressable onPress={() => cerrarEncuesta(enc.id)} style={{ marginTop: 6 }}>
                      <Text style={{ color: '#dc2626', fontSize: 12, fontWeight: '700' }}>
                        Cerrar esta encuesta
                      </Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* Modal: chat completo de un reporte */}
      <Modal
        visible={!!chatReportado}
        transparent
        animationType="slide"
        onRequestClose={() => setChatReportado(null)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 18,
              maxHeight: '85%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '900', color: '#111827', flex: 1 }}>
                {chatReportado?.titulo}
              </Text>
              <Pressable
                onPress={() => setChatReportado(null)}
                hitSlop={8}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>
            {chatReportado?.cargando ? (
              <ActivityIndicator color="#059669" style={{ marginVertical: 30 }} />
            ) : (
              <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 20 }}>
                {chatReportado?.mensajes.length === 0 ? (
                  <Text style={{ color: '#9ca3af', textAlign: 'center', marginVertical: 20 }}>
                    Este chat no tiene mensajes.
                  </Text>
                ) : (
                  chatReportado?.mensajes.map((m) => (
                    <View
                      key={m.id}
                      style={{ backgroundColor: '#f9fafb', borderRadius: 10, padding: 10 }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827' }}>
                        {m.quien}
                      </Text>
                      {m.fecha ? (
                        <Text style={{ fontSize: 11, color: '#9ca3af' }}>{m.fecha}</Text>
                      ) : null}
                      <Text style={{ fontSize: 15, color: '#374151', marginTop: 4, lineHeight: 21 }}>
                        {m.texto}
                      </Text>
                    </View>
                  ))
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Modal ampliar imagen */}
      <Modal
        visible={!!modalImagen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalImagen(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: 'rgba(0,0,0,0.85)',
            padding: 20,
          }}
        >
          <Pressable
            onPress={() => setModalImagen(null)}
            style={{
              position: 'absolute',
              top: 50,
              right: 20,
              zIndex: 10,
              backgroundColor: '#fff',
              padding: 8,
              borderRadius: 20,
            }}
          >
            <X color="#111827" size={24} />
          </Pressable>
          {modalImagen && (
            <Image
              source={{ uri: modalImagen }}
              style={{ width: '100%', height: '80%', borderRadius: 16 }}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </View>
  );
}

const inputStyle = {
  backgroundColor: '#f9fafb',
  borderWidth: 1,
  borderColor: '#d1d5db',
  borderRadius: 10,
  padding: 11,
  marginBottom: 8,
  fontSize: 14,
  color: '#111827',
} as any;

// Estilos del Panel Admin pensados para celulares Android angostos
const estilosPanel = StyleSheet.create({
  pulsoCard: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 118,
  },
  pulsoTitulo: { fontSize: 12, fontWeight: '800', color: '#374151' },
  pulsoNumero: { fontSize: 24, fontWeight: '900', color: '#111827', marginTop: 2 },
  pulsoSub: { fontSize: 11, color: '#6b7280', fontWeight: '600' },
  embudoCaja: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  embudoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  embudoPaso: { flex: 1.6, fontSize: 12, color: '#374151', fontWeight: '700' },
  embudoNum: { flex: 1, fontSize: 13, color: '#111827', fontWeight: '800', textAlign: 'center' },
  miniBarras: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 24, marginTop: 6 },
  miniBarra: { width: 8, borderRadius: 2, backgroundColor: '#3b82f6' },
  pulsoBotonMini: {
    marginTop: 6,
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingHorizontal: 8,
    minHeight: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pulsoBotonMiniTxt: { color: '#ffffff', fontSize: 12, fontWeight: '800' },
  filtroChip: {
    flexGrow: 1,
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  etiquetaPlan: {
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 8,
  },
});
