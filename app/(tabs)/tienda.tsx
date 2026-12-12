import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  Modal,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { subirImagenStorage } from '@/lib/storage';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import {
  Zap,
  Store,
  X,
  Package,
  Heart,
  Edit3,
  Trash2,
  MessageCircle,
  Plus,
  Camera,
  Crown,
  MapPin,
  ClipboardList,
  QrCode,
  Search,
} from '@/components/iconos';
import { useRouter } from 'expo-router';
import { db, auth } from '@/lib/firebase';
import { registrarMetrica, type RolMetrica } from '@/lib/metricas';
import { useAuthStore } from '@/store/useAuthStore';
import { useSoundAlerta } from '@/hooks/useSoundAlerta';
import type { Usuario } from '@/types';
import {
  CATEGORIAS_PRODUCTO,
  CATEGORIA_POR_DEFECTO,
  actualizarProducto,
  compartirEnlaceTienda,
  estaAgotado,
  normalizarCategoria,
  normalizarTexto,
  publicarProducto,
  textoPrecio,
  textoStock,
} from '@/lib/productos';
import { pedirMotivoYReportar } from '@/lib/reportes';
import { marcarPasoEmbudo } from '@/lib/embudo';
import { LIMITE_PENDIENTES, estaBloqueado, textoBloqueo } from '@/lib/confianza';
import { useCuentasVerificadas } from '@/hooks/useCuentasVerificadas';
import { useDatosVerificados } from '@/hooks/useCuentasVerificadas';
import {
  abrirWhatsApp,
  celularDePerfil,
  mensajeWhatsappTienda,
  registrarContacto,
  tiendaTieneWhatsappDirecto,
} from '@/lib/contacto';
import { SelloMini } from '@/components/SelloConfianza';
import { BotonComoNoCaer } from '@/components/TarjetaSeguridad';
import { imagenLigera } from '@/lib/conexion';
import { useWhatsappNegocio, whatsappNegocio } from '@/lib/contactoPrivado';
import { marcarSeccion } from '@/lib/audiencia';

interface Producto {
  id: string;
  tiendaUid: string;
  tiendaNombre: string;
  tiendaPlan?: string;
  nombre: string;
  descripcion: string;
  precio?: number | null;
  /** null = la tienda no controla stock; 0 = Agotado */
  stock?: number | null;
  flash: boolean;
  flashExpiraEn?: number;
  categoria: string;
  imagenUrl?: string;
  createdAt: any;
}

interface MiPedidoCliente {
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
  nota?: string;
  estado: 'pendiente' | 'confirmada' | 'rechazada' | 'entregada' | 'cancelada';
  createdAt?: any;
}

// Filtro: "Todas" + categorías reales de producto (lib/productos.ts)
const CATEGORIAS: string[] = ['Todas', ...CATEGORIAS_PRODUCTO];

const tienePrecio = (p: Producto) => p.precio != null && Number(p.precio) > 0;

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
      { text: 'Sí, eliminar', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

function getLimitePorPlan(plan?: string): number {
  if (plan === 'premium') return 999;
  if (plan === 'oro') return 40;
  if (plan === 'platino') return 25;
  return 12;
}

function getPesoPlan(plan?: string): number {
  if (plan === 'premium') return 4;
  if (plan === 'oro') return 3;
  if (plan === 'platino') return 2;
  return 1;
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
      const objectUrl = URL.createObjectURL(file);
      resolve(objectUrl);
    };
    input.click();
  });
}

export default function TiendaScreen() {
  const user = useAuthStore((s) => s.user) as Usuario | null;
  const { reproducir } = useSoundAlerta();
  const router = useRouter();

  const [perfil, setPerfil] = useState<any>(null);
  const [configPagos, setConfigPagos] = useState<any>(null);
  const [tiendasInfo, setTiendasInfo] = useState<Record<string, any>>({});
  const uid = user?.uid || auth.currentUser?.uid;
  // 📊 Qué buscan: entrada a Tienda (1 vez por celular y por día)
  useEffect(() => {
    marcarSeccion('tienda');
  }, []);

  useEffect(() => {
    if (!uid) return;
    const unsub = onSnapshot(doc(db, 'usuarios', uid), (snap) => {
      setPerfil(snap.data() || null);
    });
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'configuracion', 'pagos'), (docSnap) => {
      if (docSnap.exists()) setConfigPagos(docSnap.data());
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const qTiendas = query(collection(db, 'usuarios'), where('rol', '==', 'tienda'));
    const unsub = onSnapshot(qTiendas, (snap) => {
      const mapa: Record<string, any> = {};
      snap.forEach((d) => {
        mapa[d.id] = d.data();
      });
      setTiendasInfo(mapa);
    });
    return () => unsub();
  }, []);

  const rolActual = (perfil?.rol || user?.rol) as string | undefined;
  const esTienda = rolActual === 'tienda';
  const esInvitado = !uid;
  const rolMetrica: RolMetrica = esInvitado
    ? 'invitado'
    : esTienda
      ? 'vendedor'
      : rolActual === 'chofer'
        ? 'chofer'
        : 'cliente';

  const planActual = (perfil?.plan || 'plata') as string;
  const limiteProductos = Number(perfil?.limiteProductos || getLimitePorPlan(planActual));
  const membresiaVencida =
    esTienda && (!perfil?.fechaVencimiento || perfil.fechaVencimiento < Date.now());

  const [productos, setProductos] = useState<Producto[]>([]);
  const [misPedidosCliente, setMisPedidosCliente] = useState<MiPedidoCliente[]>([]);
  const [modalMisPedidos, setModalMisPedidos] = useState(false);
  // Mensajes sin leer de cada tienda (chats_tienda.noLeidosCliente), por tiendaUid
  const [noLeidosPorTienda, setNoLeidosPorTienda] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [categoriaSel, setCategoriaSel] = useState<string>('Todas');
  // 🛡️ Tiendas verificadas en persona por TamboRuta (una consulta compartida)
  const tiendasVerificadas = useCuentasVerificadas('tienda');
  // 💬 Datos de tiendas verificadas (plan y celular) para el botón de WhatsApp directo
  const datosTiendas = useDatosVerificados('tienda');
  const whatsappDeTienda = (tiendaUid?: string) => {
    const t = tiendaUid ? datosTiendas.get(tiendaUid) : null;
    return t && tiendaTieneWhatsappDirecto(t) ? t : null;
  };
  const escribirPorWhatsapp = async (prod: Producto) => {
    const t = whatsappDeTienda(prod.tiendaUid);
    if (!t || !prod.tiendaUid) return;
    const numero =
      (prod.tiendaUid === tiendaDelModal ? numeroPrecargado : null) ||
      celularDePerfil(t) ||
      (await whatsappNegocio(prod.tiendaUid));
    if (!numero) {
      mostrarAlerta('WhatsApp no disponible', 'Esta tienda aún no activó su WhatsApp. Escríbele por el chat de TamboRuta.');
      return;
    }
    registrarContacto('whatsapp_tienda', prod.tiendaUid);
    abrirWhatsApp(numero, mensajeWhatsappTienda(prod.tiendaNombre || t.nombreTienda || 'tienda', prod));
  };
  const [soloVerificadas, setSoloVerificadas] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const flashScrollRef = useRef<any>(null);
  const flashIndexRef = useRef(0);

  const [modalReserva, setModalReserva] = useState<Producto | null>(null);
  // 🔒 El número vive en privado (usuarios/{uid}/privado/negocio): se precarga al abrir el pedido
  const tiendaDelModal = modalReserva && whatsappDeTienda(modalReserva.tiendaUid) ? modalReserva.tiendaUid : null;
  const numeroPrecargado = useWhatsappNegocio(tiendaDelModal);
  const [cantidadReserva, setCantidadReserva] = useState('1');
  const [dniReserva, setDniReserva] = useState('');
  const [caserioReserva, setCaserioReserva] = useState('');
  const [notaReserva, setNotaReserva] = useState('');
  const [procesandoReserva, setProcesandoReserva] = useState(false);

  const [tiendaCatalogo, setTiendaCatalogo] = useState<{ uid: string; nombre: string } | null>(null);

  const [modalNuevoProd, setModalNuevoProd] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoPrecio, setNuevoPrecio] = useState('');
  const [nuevoStock, setNuevoStock] = useState('10');
  const [nuevaCategoria, setNuevaCategoria] = useState<string>(CATEGORIA_POR_DEFECTO);
  const [nuevaDescripcion, setNuevaDescripcion] = useState('');
  const [nuevaImagenUrl, setNuevaImagenUrl] = useState('');
  const [subiendoFoto, setSubiendoFoto] = useState(false);

  const [modalFlash, setModalFlash] = useState(false);
  const [productoFlashSel, setProductoFlashSel] = useState<Producto | null>(null);
  const [titularFlash, setTitularFlash] = useState('');
  const [opFlash, setOpFlash] = useState('');
  const [voucherFlashUri, setVoucherFlashUri] = useState<string | null>(null);
  const [enviandoFlash, setEnviandoFlash] = useState(false);

  const [modalEditar, setModalEditar] = useState<Producto | null>(null);
  const [editNombre, setEditNombre] = useState('');
  const [editPrecio, setEditPrecio] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editDescripcion, setEditDescripcion] = useState('');
  const [editCategoria, setEditCategoria] = useState<string>(CATEGORIA_POR_DEFECTO);

  useEffect(() => {
    if (!uid || esTienda) {
      setNoLeidosPorTienda({});
      return;
    }
    const qChats = query(collection(db, 'chats_tienda'), where('clienteUid', '==', uid));
    const unsub = onSnapshot(
      qChats,
      (snap) => {
        const mapa: Record<string, number> = {};
        snap.forEach((d) => {
          const data = d.data() as any;
          const n = Number(data.noLeidosCliente || 0);
          if (data.tiendaUid && n > 0) mapa[data.tiendaUid] = (mapa[data.tiendaUid] ?? 0) + n;
        });
        setNoLeidosPorTienda(mapa);
      },
      () => setNoLeidosPorTienda({})
    );
    return () => unsub();
  }, [uid, esTienda]);

  const totalNoLeidosCliente = Object.values(noLeidosPorTienda).reduce((a, b) => a + b, 0);

  useEffect(() => {
    if (!uid || esTienda) {
      setMisPedidosCliente([]);
      return;
    }
    const qPedidos = query(collection(db, 'reservas'), where('clienteUid', '==', uid));
    const unsub = onSnapshot(qPedidos, (snap) => {
      const lista: MiPedidoCliente[] = [];
      snap.forEach((d) => lista.push({ id: d.id, ...(d.data() as any) }));
      lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setMisPedidosCliente(lista);
    });
    return () => unsub();
  }, [uid, esTienda]);

  useEffect(() => {
    const q = query(collection(db, 'productos'), where('activo', '!=', false));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const ahora = Date.now();
        const lista: Producto[] = [];
        snap.forEach((d) => {
          const data = d.data() as any;
          if (data.nombre) {
            let esFlash = Boolean(data.flash);
            if (esFlash && data.flashExpiraEn && ahora > data.flashExpiraEn) {
              esFlash = false;
            }
            lista.push({ id: d.id, ...data, flash: esFlash });
          }
        });
        lista.sort((a, b) => {
          const diffRango = getPesoPlan(b.tiendaPlan) - getPesoPlan(a.tiendaPlan);
          if (diffRango !== 0) return diffRango;
          return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
        });
        setProductos(lista);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return unsub;
  }, []);

  const busquedaNormalizada = normalizarTexto(busqueda);
  const productosFiltrados = productos
    .filter((p) => {
    if (soloVerificadas && !tiendasVerificadas.has(p.tiendaUid)) return false;
    if (categoriaSel !== 'Todas' && normalizarCategoria(p.categoria) !== categoriaSel) return false;
    if (!busquedaNormalizada) return true;
    return (
      normalizarTexto(p.nombre).includes(busquedaNormalizada) ||
      normalizarTexto(p.tiendaNombre).includes(busquedaNormalizada)
    );
  })
    // A igual plan, primero las tiendas verificadas (el orden de llegada ya viene por plan y fecha)
    .sort((a, b) => {
      const pa = getPesoPlan(a.tiendaPlan);
      const pb = getPesoPlan(b.tiendaPlan);
      if (pa !== pb) return pb - pa;
      const va = tiendasVerificadas.has(a.tiendaUid) ? 1 : 0;
      const vb = tiendasVerificadas.has(b.tiendaUid) ? 1 : 0;
      return vb - va;
    });

  const flash = productosFiltrados.filter((p) => p.flash);
  const normales = productosFiltrados.filter((p) => !p.flash);

  useEffect(() => {
    flashIndexRef.current = 0;
    if (flash.length <= 1) return;

    const interval = setInterval(() => {
      flashIndexRef.current = (flashIndexRef.current + 1) % flash.length;
      flashScrollRef.current?.scrollTo({
        x: flashIndexRef.current * 177,
        animated: true,
      });
    }, 3200);

    return () => clearInterval(interval);
  }, [flash.length, categoriaSel]);

  const misProductos = productos.filter((p) => p.tiendaUid === uid);
  const misProductosCount = misProductos.length;
  const flashActivosCount = productos.filter((p) => p.flash).length;
  const cuposFlashGratis = Number(
    perfil?.flashGratisMes ?? (planActual === 'premium' ? 2 : planActual === 'oro' ? 1 : 0)
  );

  const abrirModalPublicarProducto = () => {
    if (membresiaVencida) {
      mostrarAlerta(
        'Membresía pausada',
        'Tus productos siguen guardados, pero debes renovar tu plan en Perfil para agregar nuevos.'
      );
      return;
    }
    if (misProductosCount >= limiteProductos) {
      mostrarAlerta(
        'Límite de tu rango alcanzado',
        `Tu plan ${planActual.toUpperCase()} permite hasta ${limiteProductos} productos activos. Mejora tu rango en Perfil para publicar más.`
      );
      return;
    }
    setModalNuevoProd(true);
  };

  const abrirModalFlash = () => {
    if (membresiaVencida) {
      mostrarAlerta('Membresía pausada', 'Renueva tu membresía en Perfil para usar el Modo Flash.');
      return;
    }
    if (misProductos.length === 0) {
      mostrarAlerta(
        'Sin productos',
        'Primero publica al menos un producto en tu catálogo para poder destacarlo en Modo Flash.'
      );
      return;
    }
    if (flashActivosCount >= 8) {
      mostrarAlerta('Cupos Flash llenos', 'Ya hay 8 ofertas Flash activas hoy en la app.');
      return;
    }
    setProductoFlashSel(misProductos[0]);
    setTitularFlash('');
    setOpFlash('');
    setVoucherFlashUri(null);
    setModalFlash(true);
  };

  const elegirVoucherFlash = async () => {
    try {
      if (Platform.OS === 'web') {
        const uriWeb = await seleccionarArchivoWeb();
        if (uriWeb) setVoucherFlashUri(uriWeb);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.4,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setVoucherFlashUri(result.assets[0].uri);
      }
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo cargar la captura del Yape.');
    }
  };

  const enviarSolicitudFlash = async () => {
    if (!uid || !productoFlashSel || enviandoFlash) return;

    const usaCupoGratis = cuposFlashGratis > 0;

    if (!usaCupoGratis) {
      if (!titularFlash.trim() || opFlash.trim().length < 3 || !voucherFlashUri) {
        mostrarAlerta(
          'Faltan datos del pago',
          'Yapea S/ 3.00 a la cuenta mostrada arriba, escribe tu nombre, los últimos dígitos y sube la captura.'
        );
        return;
      }
    }

    setEnviandoFlash(true);
    try {
      if (usaCupoGratis) {
        // Una sola operación atómica: activa el Flash y descuenta 1 cupo.
        // firestore.rules exige que ambas escrituras vayan juntas.
        const batch = writeBatch(db);
        batch.update(doc(db, 'productos', productoFlashSel.id), {
          flash: true,
          flashExpiraEn: Date.now() + 24 * 60 * 60 * 1000,
        });
        batch.update(doc(db, 'usuarios', uid), {
          flashGratisMes: Math.max(0, cuposFlashGratis - 1),
        });
        await batch.commit();
        setModalFlash(false);
        mostrarAlerta(
          '⚡ ¡Modo Flash Activado!',
          `Tu producto "${productoFlashSel.nombre}" ya está brillando arriba por 24 horas usando tu beneficio ${planActual.toUpperCase()}.`
        );
      } else {
        const voucherUrl = await subirImagenStorage(
          voucherFlashUri!,
          `vouchers_flash/${uid}/${Date.now()}.jpg`
        );
        await addDoc(collection(db, 'mural'), {
          tipo: 'flash',
          estado: 'pendiente',
          autorUid: uid,
          autorNombre: perfil?.nombreTienda || perfil?.nombre || 'Tienda',
          productoId: productoFlashSel.id,
          titulo: `⚡ OFERTA FLASH: ${productoFlashSel.nombre} ${
            tienePrecio(productoFlashSel) ? `- S/ ${productoFlashSel.precio}` : ''
          }`,
          imagenUrl: productoFlashSel.imagenUrl || null,
          voucherUrl,
          titularYape: titularFlash.trim(),
          codigoOperacion: opFlash.trim(),
          monto: 3,
          createdAt: serverTimestamp(),
        });
        setModalFlash(false);
        mostrarAlerta(
          'Solicitud Flash Enviada',
          'Tu voucher de S/ 3.00 fue enviado al Administrador. Apenas lo apruebe aparecerá en el carrusel Flash por 24h.'
        );
      }
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo procesar el Modo Flash.');
    } finally {
      setEnviandoFlash(false);
    }
  };

  const elegirFotoProducto = async () => {
    try {
      let uriSeleccionada: string | null = null;

      if (Platform.OS === 'web') {
        uriSeleccionada = await seleccionarArchivoWeb();
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [4, 3],
          quality: 0.45,
        });
        if (!result.canceled && result.assets[0]?.uri) {
          uriSeleccionada = result.assets[0].uri;
        }
      }

      if (!uriSeleccionada) return;

      setSubiendoFoto(true);
      const url = await subirImagenStorage(
        uriSeleccionada,
        `productos/${uid ?? 'tienda'}/${Date.now()}.jpg`
      );
      setNuevaImagenUrl(url);
    } catch (e: any) {
      mostrarAlerta('Error', e?.message || 'No se pudo subir la imagen del producto.');
    } finally {
      setSubiendoFoto(false);
    }
  };

  const guardarNuevoProducto = async () => {
    if (!uid || procesandoReserva) return;
    if (!nuevoNombre.trim()) {
      mostrarAlerta('Falta el nombre', 'Escribe el nombre del producto.');
      return;
    }

    setProcesandoReserva(true);
    try {
      // Función única compartida con Reservas (lib/productos.ts)
      await publicarProducto(uid, perfil ?? { nombre: user?.nombre }, {
        nombre: nuevoNombre,
        descripcion: nuevaDescripcion,
        precioTexto: nuevoPrecio,
        stockTexto: nuevoStock,
        categoria: nuevaCategoria,
        imagenUrl: nuevaImagenUrl || null,
      });

      setModalNuevoProd(false);
      setNuevoNombre('');
      setNuevoPrecio('');
      setNuevoStock('10');
      setNuevaDescripcion('');
      setNuevaImagenUrl('');
      mostrarAlerta('Publicado', 'Tu producto ya aparece en el catálogo de Tienda.');
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo guardar el producto.');
    } finally {
      setProcesandoReserva(false);
    }
  };

  const enviarReservaAntifraude = async () => {
    if (!uid) {
      setModalReserva(null);
      marcarPasoEmbudo('muro');
      router.push('/(auth)/login' as any);
      return;
    }
    if (!modalReserva || procesandoReserva) return;

    // Escudo anti-bromas: cuentas suspendidas y máximo de pedidos sin respuesta
    if (estaBloqueado(perfil)) {
      mostrarAlerta('Cuenta suspendida', `No puedes hacer pedidos ${textoBloqueo(perfil)}.`);
      return;
    }
    const pendientes = misPedidosCliente.filter((p) => p.estado === 'pendiente').length;
    if (pendientes >= LIMITE_PENDIENTES) {
      mostrarAlerta(
        'Espera respuesta de tus pedidos',
        `Ya tienes ${pendientes} pedidos esperando que la tienda los confirme. Cuando te respondan (o los canceles) podrás hacer otro.`
      );
      return;
    }

    const cant = Number(cantidadReserva);
    if (!cant || cant <= 0) {
      mostrarAlerta('Cantidad inválida', 'Ingresa una cantidad válida.');
      return;
    }
    if (cant > 100) {
      mostrarAlerta('Cantidad muy alta', 'Puedes pedir hasta 100 unidades por pedido.');
      return;
    }
    if (estaAgotado(modalReserva.stock)) {
      mostrarAlerta('Agotado', 'Este producto está agotado. Escríbele a la tienda por el chat.');
      return;
    }
    if (typeof modalReserva.stock === 'number' && cant > modalReserva.stock) {
      mostrarAlerta(
        'No alcanza el stock',
        `La tienda tiene ${modalReserva.stock} disponible(s). Pide esa cantidad o consulta por el chat.`
      );
      return;
    }
    // DNI opcional: si lo escribe, debe tener 8 dígitos
    const dniLimpio = dniReserva.replace(/\D/g, '');
    if (dniLimpio && dniLimpio.length !== 8) {
      mostrarAlerta('DNI incompleto', 'El DNI tiene 8 dígitos. Puedes dejarlo vacío si prefieres.');
      return;
    }
    if (!caserioReserva.trim()) {
      mostrarAlerta('Caserío obligatorio', 'Escribe tu sector o caserío (Ej: San Martín CP3).');
      return;
    }

    setProcesandoReserva(true);
    try {
      marcarPasoEmbudo('accion');
      await addDoc(collection(db, 'reservas'), {
        productoId: modalReserva.id,
        productoNombre: modalReserva.nombre,
        precioUnitario: modalReserva.precio || 0,
        tiendaUid: modalReserva.tiendaUid,
        clienteUid: uid,
        clienteNombre: perfil?.nombre || user?.nombre || 'Cliente',
        ...(dniLimpio ? { dniCliente: enmascararDni(dniLimpio) } : {}),
        caserioCliente: caserioReserva.trim(),
        cantidad: cant,
        nota: notaReserva.trim(),
        estado: 'pendiente',
        createdAt: serverTimestamp(),
      });
      reproducir('exito');
      mostrarAlerta(
        'Pedido registrado',
        'Tu pedido llegó a la lista digital de la tienda. Revisa "Mis Pedidos" o el chat para ver si te lo confirman.'
      );
      setModalReserva(null);
      setCantidadReserva('1');
      setDniReserva('');
      setCaserioReserva('');
      setNotaReserva('');
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo procesar la reserva.');
    } finally {
      setProcesandoReserva(false);
    }
  };

  const abrirEdicion = (prod: Producto) => {
    setModalEditar(prod);
    setEditNombre(prod.nombre);
    setEditPrecio(prod.precio != null ? String(prod.precio) : '');
    setEditStock(typeof prod.stock === 'number' ? String(prod.stock) : '');
    setEditDescripcion(prod.descripcion || '');
    setEditCategoria(normalizarCategoria(prod.categoria));
  };

  const guardarEdicion = async () => {
    if (!modalEditar || procesandoReserva) return;
    setProcesandoReserva(true);
    try {
      await actualizarProducto(modalEditar.id, {
        nombre: editNombre,
        descripcion: editDescripcion,
        precioTexto: editPrecio,
        stockTexto: editStock,
        categoria: editCategoria,
      });
      mostrarAlerta('Actualizado', 'Tu producto ha sido modificado.');
      setModalEditar(null);
    } catch {
      mostrarAlerta('Error', 'No se pudo actualizar el producto.');
    } finally {
      setProcesandoReserva(false);
    }
  };

  const eliminarProducto = (prodId: string) => {
    confirmarAccion(
      'Eliminar producto',
      '¿Estás seguro de borrar este producto de la tienda?',
      async () => {
        try {
          await deleteDoc(doc(db, 'productos', prodId));
          mostrarAlerta('Eliminado', 'El producto fue retirado.');
        } catch {
          mostrarAlerta('Error', 'No se pudo eliminar.');
        }
      }
    );
  };

  const contactarVendedorPorIds = async (
    tiendaUid: string,
    productoId: string,
    productoNombre: string
  ) => {
    if (!uid) {
      setModalMisPedidos(false);
      marcarPasoEmbudo('muro');
      router.push('/(auth)/login' as any);
      return;
    }
    if (uid === tiendaUid) return;
    const infoLocal = tiendasInfo[tiendaUid];
    const nombreTienda = infoLocal?.nombreTienda || infoLocal?.nombre || 'Tienda Local';

    try {
      const qExist = query(
        collection(db, 'chats_tienda'),
        where('tiendaUid', '==', tiendaUid),
        where('clienteUid', '==', uid)
      );
      const snap = await getDocs(qExist);
      if (!snap.empty) {
        setModalMisPedidos(false);
        router.push(`/chat/tienda/${snap.docs[0].id}` as any);
        return;
      }

      const chatRef = await addDoc(collection(db, 'chats_tienda'), {
        productoId,
        productoNombre,
        tiendaUid,
        tiendaNombre: nombreTienda,
        clienteUid: uid,
        clienteNombre: perfil?.nombre || user?.nombre || 'Cliente',
        estado: 'activo',
        createdAt: serverTimestamp(),
      });
      setModalMisPedidos(false);
      router.push(`/chat/tienda/${chatRef.id}` as any);
    } catch {
      mostrarAlerta('Error', 'No se pudo abrir el chat con la tienda.');
    }
  };

  const contactarVendedor = async (prod: Producto) => {
    await contactarVendedorPorIds(prod.tiendaUid, prod.id, prod.nombre);
  };

  const manejarClicPedirProducto = (prod: Producto, localAbierto: boolean) => {
    registrarMetrica('clic_reservar_tienda', esInvitado, false, rolMetrica);
    // Sin cuenta: si la tienda tiene WhatsApp directo, abre el pedido igual (puede escribir sin registrarse)
    if (!uid && !whatsappDeTienda(prod.tiendaUid)) {
      marcarPasoEmbudo('muro');
      router.push('/(auth)/login' as any);
      return;
    }
    if (!localAbierto) {
      mostrarAlerta(
        'Local Cerrado',
        'Esta tienda está cerrada en este momento. Puedes dejarles un mensaje en el chat.'
      );
      return;
    }
    setModalReserva(prod);
  };

  const renderPrecio = (p: Producto) => {
    if (tienePrecio(p)) {
      return <Text style={styles.cardPrecio}>{textoPrecio(p.precio)}</Text>;
    }
    return <Text style={styles.cardConsultar}>Consultar</Text>;
  };

  const getInsigniaTienda = (plan?: string) => {
    if (plan === 'premium') return '💎 ';
    if (plan === 'oro') return '🥇 ';
    if (plan === 'platino') return '💠 ';
    return '';
  };

  const renderCard = ({ item }: { item: Producto }) => {
    const esMio = Boolean(uid) && item.tiendaUid === uid;
    const infoLocal = tiendasInfo[item.tiendaUid];
    const localAbierto = infoLocal?.tiendaAbierta !== false;
    const referenciaLocal = infoLocal?.referenciaTienda;

    return (
      <View
        style={[
          styles.gridCard,
          !localAbierto && { opacity: 0.72, backgroundColor: '#f3f4f6' },
        ]}
      >
        {item.imagenUrl ? (
          <Image source={{ uri: imagenLigera(item.imagenUrl, 400) }} style={styles.cardImg} resizeMode="cover" />
        ) : (
          <View style={styles.cardImgPlaceholder}>
            <Package color="#9ca3af" size={28} />
          </View>
        )}

        <View
          style={{
            alignSelf: 'flex-start',
            backgroundColor: localAbierto ? '#d1fae5' : '#fee2e2',
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 6,
            marginBottom: 4,
          }}
        >
          <Text
            style={{
              fontSize: 9,
              fontWeight: '800',
              color: localAbierto ? '#065f46' : '#991b1b',
            }}
          >
            {localAbierto ? '🟢 ABIERTO' : '🔴 CERRADO'}
          </Text>
        </View>

        <Text style={styles.cardNombre} numberOfLines={2}>
          {item.nombre}
        </Text>
        <Pressable
          onPress={() => setTiendaCatalogo({ uid: item.tiendaUid, nombre: item.tiendaNombre })}
        >
          <Text style={styles.cardTienda} numberOfLines={1}>
            {getInsigniaTienda(item.tiendaPlan)}
            {item.tiendaNombre}
          </Text>
        </Pressable>
        <SelloMini verificado={tiendasVerificadas.has(item.tiendaUid)} />

        {referenciaLocal ? (
          <Text style={{ fontSize: 10, color: '#6b7280', marginTop: 2 }} numberOfLines={1}>
            📍 {referenciaLocal}
          </Text>
        ) : null}

        <View style={styles.cardPrecioRow}>
          {renderPrecio(item)}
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

        {esMio ? (
          <View style={styles.cardActions}>
            <Pressable onPress={() => abrirEdicion(item)} style={styles.btnEdit}>
              <Edit3 color="#0284c7" size={15} />
            </Pressable>
            <Pressable onPress={() => eliminarProducto(item.id)} style={styles.btnDelete}>
              <Trash2 color="#dc2626" size={15} />
            </Pressable>
          </View>
        ) : (
          <View style={styles.cardActions}>
            <Pressable
              onPress={() => manejarClicPedirProducto(item, localAbierto)}
              disabled={estaAgotado(item.stock)}
              style={[
                styles.btnReservar,
                (!localAbierto || estaAgotado(item.stock)) && { backgroundColor: '#9ca3af' },
              ]}
            >
              <Text style={styles.btnReservarTxt}>
                {estaAgotado(item.stock) ? 'Agotado' : localAbierto ? 'Pedir / Reservar' : 'Cerrado'}
              </Text>
            </Pressable>
            <Pressable onPress={() => contactarVendedor(item)} style={styles.btnChat}>
              <MessageCircle color="#0284c7" size={16} />
            </Pressable>
          </View>
        )}

        {!esMio && (
          <Pressable
            onPress={() =>
              pedirMotivoYReportar({
                tipo: 'producto',
                referenciaId: item.id,
                acusadoUid: item.tiendaUid,
                acusadoNombre: item.tiendaNombre,
                resumen: item.nombre,
                reportanteUid: uid,
                reportanteNombre: perfil?.nombre || user?.nombre,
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
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#f9fafb' }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: Platform.OS === 'web' ? 16 : 56,
          paddingBottom: 10,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 28, fontWeight: '800', color: '#111827' }}>Tienda</Text>
          <Text style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>
            Pollerías, bodegas y comercios de Tambogrande
          </Text>
        </View>

        {esTienda ? (
          <Pressable
            onPress={() => router.push('/(vendedor)/reservas' as any)}
            style={{
              backgroundColor: '#111827',
              paddingHorizontal: 12,
              paddingVertical: 9,
              borderRadius: 12,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ClipboardList color="#fff" size={16} />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Mis Pedidos</Text>
          </Pressable>
        ) : Boolean(uid) ? (
          <Pressable
            onPress={() => setModalMisPedidos(true)}
            style={{
              backgroundColor: '#059669',
              paddingHorizontal: 12,
              paddingVertical: 9,
              borderRadius: 12,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ClipboardList color="#fff" size={16} />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
              Mis Pedidos ({misPedidosCliente.length})
            </Text>
            {totalNoLeidosCliente > 0 ? (
              <View style={styles.badgeNoLeidos}>
                <Text style={styles.badgeNoLeidosTxt}>💬 {totalNoLeidosCliente}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
      </View>

      {esTienda && (
        <View style={{ paddingHorizontal: 20, marginBottom: 10 }}>
          {membresiaVencida ? (
            <View
              style={{
                backgroundColor: '#fef2f2',
                borderWidth: 1,
                borderColor: '#f87171',
                borderRadius: 16,
                padding: 14,
              }}
            >
              <Text style={{ color: '#b91c1c', fontWeight: '800', fontSize: 15, marginBottom: 4 }}>
                Tienda en Modo Pausado
              </Text>
              <Text style={{ color: '#7f1d1d', fontSize: 13, marginBottom: 10 }}>
                Tus {misProductosCount} productos están seguros. Renueva tu plan desde S/ 3.00 en
                Perfil para volver a recibir pedidos.
              </Text>
              <Pressable
                onPress={() => router.push('/(tabs)/perfil' as any)}
                style={{
                  backgroundColor: '#dc2626',
                  paddingVertical: 11,
                  borderRadius: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                  Ir a Perfil para renovar
                </Text>
              </Pressable>
            </View>
          ) : (
            <>
            <View
              style={{
                backgroundColor: '#fff',
                borderRadius: 16,
                padding: 12,
                borderWidth: 1,
                borderColor: '#d1fae5',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Crown color="#d97706" size={15} />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#111827' }}>
                    {planActual.toUpperCase()}
                  </Text>
                </View>
                <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700', marginTop: 2 }}>
                  Catálogo: {misProductosCount}/{limiteProductos >= 999 ? '∞' : limiteProductos}
                </Text>
              </View>

              <Pressable
                onPress={abrirModalPublicarProducto}
                style={{
                  backgroundColor: '#059669',
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Plus color="#fff" size={16} />
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Publicar</Text>
              </Pressable>

              <Pressable
                onPress={abrirModalFlash}
                style={{
                  backgroundColor: '#f59e0b',
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Zap color="#111827" size={16} fill="#111827" />
                <Text style={{ color: '#111827', fontWeight: '900', fontSize: 12 }}>Flash</Text>
              </Pressable>
            </View>
            {uid ? (
              <Pressable
                onPress={() =>
                  compartirEnlaceTienda(uid, perfil?.nombreTienda || perfil?.nombre || 'Mi tienda')
                    .then((r) => {
                      if (r === 'copiado') {
                        mostrarAlerta('Enlace copiado', 'Pégalo donde quieras para que vean tu catálogo.');
                      }
                    })
                    .catch(() => mostrarAlerta('Error', 'No se pudo compartir el enlace.'))
                }
                style={{
                  marginTop: 8,
                  backgroundColor: '#059669',
                  paddingVertical: 10,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                  🔗 Compartir enlace de mi tienda
                </Text>
              </Pressable>
            ) : null}
            </>
          )}
        </View>
      )}

      <View
        style={{
          backgroundColor: '#fff',
          paddingVertical: 10,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: '#e5e7eb',
          marginBottom: 8,
          flexShrink: 0,
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, alignItems: 'center' }}
        >
          <Pressable
            onPress={() => setSoloVerificadas((v) => !v)}
            style={{
              backgroundColor: soloVerificadas ? '#065f46' : '#ecfdf5',
              paddingHorizontal: 14,
              paddingVertical: 9,
              borderRadius: 20,
              marginRight: 8,
              borderWidth: 1.5,
              borderColor: soloVerificadas ? '#065f46' : '#6ee7b7',
            }}
            accessibilityLabel="Mostrar solo tiendas verificadas"
          >
            <Text style={{ fontWeight: '900', fontSize: 13, color: soloVerificadas ? '#fff' : '#065f46' }}>
              🛡️ Solo verificadas
            </Text>
          </Pressable>
          {CATEGORIAS.map((cat) => {
            const activo = categoriaSel === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategoriaSel(cat)}
                style={{
                  backgroundColor: activo ? '#059669' : '#f3f4f6',
                  paddingHorizontal: 16,
                  paddingVertical: 9,
                  borderRadius: 20,
                  marginRight: 8,
                  borderWidth: 1,
                  borderColor: activo ? '#059669' : '#e5e7eb',
                }}
              >
                <Text
                  style={{
                    fontWeight: '800',
                    fontSize: 13,
                    color: activo ? '#fff' : '#374151',
                  }}
                >
                  {cat}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View
          style={{
            marginHorizontal: 20,
            marginTop: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: '#f3f4f6',
            borderRadius: 12,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderColor: '#e5e7eb',
          }}
        >
          <Search color="#6b7280" size={16} />
          <TextInput
            value={busqueda}
            onChangeText={setBusqueda}
            placeholder="Buscar producto o tienda (ej: pollo, gas, arroz)"
            placeholderTextColor="#9ca3af"
            style={{ flex: 1, paddingVertical: 8, fontSize: 13, color: '#111827' }}
            returnKeyType="search"
          />
          {busqueda ? (
            <Pressable onPress={() => setBusqueda('')} hitSlop={8}>
              <X color="#6b7280" size={16} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <FlatList
        data={normales}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={{ justifyContent: 'space-between' }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 110 }}
        ListHeaderComponent={
          <View>
            {flash.length > 0 && (
              <View style={{ marginBottom: 20 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 12,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Zap color="#f59e0b" size={22} fill="#f59e0b" />
                    <Text style={{ fontSize: 18, fontWeight: '800', color: '#111827' }}>
                      Ofertas Flash (24h)
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#d97706' }}>
                    {flash.length} activa{flash.length > 1 ? 's' : ''} · Rotando ↻
                  </Text>
                </View>

                <ScrollView
                  ref={flashScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={177}
                  decelerationRate="fast"
                >
                  {flash.map((p) => {
                    const esMio = Boolean(uid) && p.tiendaUid === uid;
                    const infoLocal = tiendasInfo[p.tiendaUid];
                    const localAbierto = infoLocal?.tiendaAbierta !== false;

                    return (
                      <View
                        key={p.id}
                        style={{
                          width: 165,
                          backgroundColor: '#fff',
                          borderRadius: 18,
                          padding: 14,
                          marginRight: 12,
                          borderWidth: 2,
                          borderColor: '#fbbf24',
                        }}
                      >
                        {p.imagenUrl ? (
                          <Image
                            source={{ uri: imagenLigera(p.imagenUrl, 360) }}
                            style={{ width: '100%', height: 80, borderRadius: 12, marginBottom: 8 }}
                            resizeMode="cover"
                          />
                        ) : (
                          <View
                            style={{
                              width: '100%',
                              height: 80,
                              borderRadius: 12,
                              backgroundColor: '#fef3c7',
                              justifyContent: 'center',
                              alignItems: 'center',
                              marginBottom: 8,
                            }}
                          >
                            <Package color="#f59e0b" size={28} />
                          </View>
                        )}
                        <Text
                          style={{ fontWeight: '700', color: '#111827', fontSize: 14 }}
                          numberOfLines={1}
                        >
                          {p.nombre}
                        </Text>
                        <Text
                          style={{ fontSize: 11, color: '#0284c7', fontWeight: '600' }}
                          numberOfLines={1}
                        >
                          {p.tiendaNombre}
                        </Text>
                        {tienePrecio(p) ? (
                          <Text
                            style={{
                              fontSize: 18,
                              fontWeight: '800',
                              color: '#059669',
                              marginTop: 4,
                            }}
                          >
                            S/ {p.precio}
                          </Text>
                        ) : (
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: '700',
                              color: '#d97706',
                              marginTop: 4,
                            }}
                          >
                            Consultar
                          </Text>
                        )}

                        {esMio ? (
                          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                            <Pressable
                              onPress={() => abrirEdicion(p)}
                              style={{
                                flex: 1,
                                backgroundColor: '#e0f2fe',
                                paddingVertical: 6,
                                borderRadius: 8,
                                alignItems: 'center',
                              }}
                            >
                              <Edit3 color="#0284c7" size={14} />
                            </Pressable>
                            <Pressable
                              onPress={() => eliminarProducto(p.id)}
                              style={{
                                flex: 1,
                                backgroundColor: '#fee2e2',
                                paddingVertical: 6,
                                borderRadius: 8,
                                alignItems: 'center',
                              }}
                            >
                              <Trash2 color="#dc2626" size={14} />
                            </Pressable>
                          </View>
                        ) : (
                          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                            <Pressable
                              onPress={() => manejarClicPedirProducto(p, localAbierto)}
                              style={{
                                flex: 1,
                                backgroundColor: localAbierto ? '#fbbf24' : '#9ca3af',
                                paddingVertical: 8,
                                borderRadius: 10,
                                alignItems: 'center',
                              }}
                            >
                              <Text style={{ fontWeight: '800', color: '#1f2937', fontSize: 12 }}>
                                {localAbierto ? 'Pedir' : 'Cerrado'}
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => contactarVendedor(p)}
                              style={{
                                backgroundColor: '#e0f2fe',
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                borderRadius: 10,
                                alignItems: 'center',
                              }}
                            >
                              <MessageCircle color="#0284c7" size={16} />
                            </Pressable>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                marginBottom: 12,
                marginTop: 4,
              }}
            >
              <Heart color="#059669" size={20} />
              <Text style={{ fontSize: 18, fontWeight: '800', color: '#111827' }}>
                Catálogo General {categoriaSel !== 'Todas' ? `· ${categoriaSel}` : ''}
              </Text>
            </View>
            <View style={styles.franjaSegura}>
              <Text style={styles.franjaSeguraTxt}>
                🛡️ Compra seguro: paga al recibir y no adelantes dinero, sobre todo a cuentas 👤 Vecino.
              </Text>
              <BotonComoNoCaer texto="Ver consejos" compacto />
            </View>
            {soloVerificadas && normales.length === 0 && flash.length === 0 ? (
              <Text style={{ color: '#6b7280', fontSize: 13, marginTop: 8 }}>
                Todavía no hay tiendas verificadas con productos en esta sección.
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color="#059669" style={{ marginTop: 40 }} />
          ) : (
            <View style={{ alignItems: 'center', marginTop: 40 }}>
              <Store color="#d1d5db" size={40} />
              <Text style={{ color: '#9ca3af', marginTop: 12 }}>
                {busqueda.trim()
                  ? `No encontramos "${busqueda.trim()}". Prueba con otra palabra.`
                  : 'No hay productos en esta categoría.'}
              </Text>
            </View>
          )
        }
        renderItem={renderCard}
      />

      {/* Modal Mis Pedidos del Cliente */}
      <Modal
        visible={modalMisPedidos}
        transparent
        animationType="slide"
        onRequestClose={() => setModalMisPedidos(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 22,
              paddingBottom: 36,
              maxHeight: '82%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 14,
              }}
            >
              <View>
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                  Mis Pedidos en Tienda
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280' }}>
                  Revisa si aceptaron o rechazaron tu pedido
                </Text>
              </View>
              <Pressable onPress={() => setModalMisPedidos(false)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <FlatList
              data={misPedidosCliente}
              keyExtractor={(item) => item.id}
              ListEmptyComponent={
                <View style={{ alignItems: 'center', paddingVertical: 30 }}>
                  <Package color="#d1d5db" size={38} />
                  <Text style={{ color: '#9ca3af', marginTop: 10 }}>
                    Aún no has realizado pedidos en la tienda.
                  </Text>
                </View>
              }
              renderItem={({ item }) => {
                const infoLocal = tiendasInfo[item.tiendaUid];
                const nombreLocal = infoLocal?.nombreTienda || infoLocal?.nombre || 'Tienda Local';
                const total =
                  item.precioUnitario && item.precioUnitario > 0
                    ? `S/ ${(item.precioUnitario * Number(item.cantidad || 1)).toFixed(2)}`
                    : 'A coordinar';

                return (
                  <View
                    style={{
                      backgroundColor: '#f9fafb',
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
                      <Text style={{ fontWeight: '800', color: '#111827', fontSize: 15, flex: 1 }}>
                        {item.cantidad}x {item.productoNombre}
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color:
                            item.estado === 'confirmada' || item.estado === 'entregada'
                              ? '#059669'
                              : item.estado === 'rechazada' || item.estado === 'cancelada'
                                ? '#dc2626'
                                : '#d97706',
                        }}
                      >
                        {item.estado === 'entregada'
                          ? '📦 Entregado'
                          : item.estado === 'confirmada'
                            ? '✓ Confirmado'
                            : item.estado === 'rechazada'
                              ? '✕ Rechazado'
                              : item.estado === 'cancelada'
                                ? '✕ Cancelado'
                                : '⏳ Pendiente'}
                      </Text>
                    </View>

                    <Text style={{ fontSize: 12, color: '#0284c7', fontWeight: '700', marginTop: 2 }}>
                      {nombreLocal} · {total}
                    </Text>

                    {item.caserioCliente ? (
                      <Text style={{ fontSize: 11, color: '#4b5563', marginTop: 2 }}>
                        📍 Entrega: {item.caserioCliente}
                      </Text>
                    ) : null}

                    <Pressable
                      onPress={() =>
                        contactarVendedorPorIds(item.tiendaUid, item.productoId, item.productoNombre)
                      }
                      style={{
                        marginTop: 10,
                        backgroundColor: noLeidosPorTienda[item.tiendaUid] ? '#dc2626' : '#e0f2fe',
                        paddingVertical: 8,
                        borderRadius: 10,
                        flexDirection: 'row',
                        justifyContent: 'center',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <MessageCircle
                        color={noLeidosPorTienda[item.tiendaUid] ? '#fff' : '#0284c7'}
                        size={15}
                      />
                      <Text
                        style={{
                          color: noLeidosPorTienda[item.tiendaUid] ? '#fff' : '#0284c7',
                          fontWeight: '800',
                          fontSize: 12,
                        }}
                      >
                        {noLeidosPorTienda[item.tiendaUid]
                          ? `💬 ${noLeidosPorTienda[item.tiendaUid]} mensaje(s) nuevo(s) de la tienda`
                          : 'Abrir chat con la tienda'}
                      </Text>
                    </Pressable>
                  </View>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      {/* Modal Solicitar Modo Flash 24h con QR Yape y Voucher */}
      <Modal
        visible={modalFlash}
        transparent
        animationType="slide"
        onRequestClose={() => setModalFlash(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}
        >
          <ScrollView
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              maxHeight: '92%',
            }}
            contentContainerStyle={{ padding: 24, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Zap color="#f59e0b" size={22} fill="#f59e0b" />
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                  Activar Modo Flash (24h)
                </Text>
              </View>
              <Pressable onPress={() => setModalFlash(false)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <Text style={{ fontSize: 13, color: '#4b5563', marginBottom: 12 }}>
              Tu oferta aparecerá en el carrusel brillante arriba de toda la Tienda por 24 horas
              exactas para liquidar stock rápido.
            </Text>

            <Text style={styles.label}>Elige el producto a destacar:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {misProductos.map((prod) => {
                const seleccionado = productoFlashSel?.id === prod.id;
                return (
                  <Pressable
                    key={prod.id}
                    onPress={() => setProductoFlashSel(prod)}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: 12,
                      marginRight: 8,
                      borderWidth: 1.5,
                      borderColor: seleccionado ? '#f59e0b' : '#e5e7eb',
                      backgroundColor: seleccionado ? '#fef3c7' : '#f9fafb',
                    }}
                  >
                    <Text style={{ fontWeight: '800', color: '#111827', fontSize: 13 }}>
                      {prod.nombre}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700' }}>
                      {tienePrecio(prod) ? `S/ ${prod.precio}` : 'Consultar'}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {cuposFlashGratis > 0 ? (
              <View
                style={{
                  backgroundColor: '#ecfdf5',
                  padding: 14,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: '#a7f3d0',
                  marginBottom: 14,
                }}
              >
                <Text style={{ fontWeight: '800', color: '#065f46', fontSize: 14 }}>
                  🎁 Tienes {cuposFlashGratis} anuncio(s) Flash gratis este mes
                </Text>
                <Text style={{ fontSize: 12, color: '#047857', marginTop: 4 }}>
                  Por tu rango {planActual.toUpperCase()}, este anuncio se activa al instante sin
                  costo adicional.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.pasoBoxYape}>
                  <Text style={{ fontSize: 12, fontWeight: '900', color: '#6b21a8', marginBottom: 8 }}>
                    PASO 1: Yapea S/ 3.00 a esta cuenta oficial
                  </Text>

                  {configPagos?.qrUrl ? (
                    <Image
                      source={{ uri: configPagos.qrUrl }}
                      style={{
                        width: 155,
                        height: 155,
                        borderRadius: 12,
                        alignSelf: 'center',
                        backgroundColor: '#fff',
                      }}
                      resizeMode="contain"
                    />
                  ) : (
                    <View
                      style={{
                        padding: 14,
                        backgroundColor: '#fff',
                        borderRadius: 10,
                        alignItems: 'center',
                      }}
                    >
                      <QrCode color="#6b21a8" size={28} />
                      <Text style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>
                        QR Oficial TamboRuta
                      </Text>
                    </View>
                  )}

                  <View style={{ alignItems: 'center', marginTop: 8 }}>
                    <Text style={{ fontSize: 15, fontWeight: '900', color: '#111827' }}>
                      📱 Yape: {configPagos?.numeroYape || 'Configurando...'}
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#4b5563', marginTop: 2 }}>
                      👤 Titular: {configPagos?.titularYape || 'Administrador TamboRuta'}
                    </Text>
                  </View>
                </View>

                <Text style={{ fontSize: 13, fontWeight: '800', color: '#111827', marginBottom: 6 }}>
                  PASO 2: Confirma tu pago aquí abajo
                </Text>

                <TextInput
                  value={titularFlash}
                  onChangeText={setTitularFlash}
                  placeholder="Tu nombre (Titular que envió el Yape)"
                  style={styles.input}
                />
                <TextInput
                  value={opFlash}
                  onChangeText={setOpFlash}
                  placeholder="Últimos 3 dígitos de operación (Ej: 519)"
                  keyboardType="numeric"
                  style={styles.input}
                />

                <Pressable
                  onPress={elegirVoucherFlash}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    backgroundColor: '#ecfdf5',
                    borderWidth: 1,
                    borderColor: '#a7f3d0',
                    borderRadius: 12,
                    paddingVertical: 12,
                    marginBottom: 10,
                  }}
                >
                  <Camera color="#059669" size={18} />
                  <Text style={{ color: '#059669', fontWeight: '700', fontSize: 13 }}>
                    {voucherFlashUri ? '✓ Voucher adjuntado (Cambiar)' : 'Subir captura del Yape'}
                  </Text>
                </Pressable>

                {voucherFlashUri ? (
                  <Image
                    source={{ uri: voucherFlashUri }}
                    style={{ width: '100%', height: 110, borderRadius: 10, marginBottom: 10 }}
                    resizeMode="cover"
                  />
                ) : null}
              </>
            )}

            <Pressable
              onPress={enviarSolicitudFlash}
              disabled={enviandoFlash}
              style={{
                backgroundColor: '#f59e0b',
                paddingVertical: 16,
                borderRadius: 16,
                alignItems: 'center',
                marginTop: 6,
              }}
            >
              <Text style={{ color: '#111827', fontWeight: '900', fontSize: 15 }}>
                {enviandoFlash
                  ? 'Enviando...'
                  : cuposFlashGratis > 0
                    ? '⚡ Activar Modo Flash Gratis Ahora'
                    : '⚡ Enviar Voucher para Activar Flash'}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Publicar Nuevo Producto */}
      <Modal
        visible={modalNuevoProd}
        transparent
        animationType="slide"
        onRequestClose={() => setModalNuevoProd(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}
        >
          <ScrollView
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              maxHeight: '92%',
            }}
            contentContainerStyle={{ padding: 24, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                Nuevo Producto
              </Text>
              <Pressable onPress={() => setModalNuevoProd(false)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <Text style={styles.label}>Nombre del producto</Text>
            <TextInput
              value={nuevoNombre}
              onChangeText={setNuevoNombre}
              placeholder="Ej: 1/2 Pollo a la Brasa / Cemento Pacasmayo"
              style={styles.input}
            />

            <Text style={styles.label}>Categoría</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              {CATEGORIAS_PRODUCTO.map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => setNuevaCategoria(cat)}
                  style={{
                    backgroundColor: nuevaCategoria === cat ? '#059669' : '#f3f4f6',
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 12,
                    marginRight: 8,
                  }}
                >
                  <Text
                    style={{
                      fontWeight: '700',
                      fontSize: 13,
                      color: nuevaCategoria === cat ? '#fff' : '#374151',
                    }}
                  >
                    {cat}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Precio (S/) - opcional</Text>
                <TextInput
                  value={nuevoPrecio}
                  onChangeText={setNuevoPrecio}
                  keyboardType="decimal-pad"
                  placeholder="Ej: 3,50 · Vacío = Consultar"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Stock (0 = Agotado)</Text>
                <TextInput
                  value={nuevoStock}
                  onChangeText={setNuevoStock}
                  keyboardType="numeric"
                  placeholder="Vacío = no controlo"
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.label}>Foto del producto (opcional)</Text>
            <Pressable
              onPress={elegirFotoProducto}
              style={{
                backgroundColor: '#f9fafb',
                borderWidth: 1,
                borderColor: '#d1d5db',
                borderStyle: 'dashed',
                borderRadius: 12,
                padding: 14,
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              {subiendoFoto ? (
                <ActivityIndicator color="#059669" />
              ) : nuevaImagenUrl ? (
                <Image
                  source={{ uri: nuevaImagenUrl }}
                  style={{ width: '100%', height: 120, borderRadius: 10 }}
                  resizeMode="cover"
                />
              ) : (
                <View style={{ alignItems: 'center' }}>
                  <Camera color="#059669" size={22} />
                  <Text style={{ color: '#059669', fontWeight: '700', fontSize: 12, marginTop: 4 }}>
                    Subir foto de galería
                  </Text>
                </View>
              )}
            </Pressable>

            <Text style={styles.label}>Descripción (opcional)</Text>
            <TextInput
              value={nuevaDescripcion}
              onChangeText={setNuevaDescripcion}
              placeholder="Detalles, porción, marca o promoción..."
              multiline
              style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]}
            />

            <Pressable
              onPress={guardarNuevoProducto}
              disabled={procesandoReserva || subiendoFoto}
              style={{
                backgroundColor: '#059669',
                paddingVertical: 16,
                borderRadius: 16,
                alignItems: 'center',
                marginTop: 14,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                {procesandoReserva ? 'Publicando...' : 'Publicar producto'}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Reserva Antifraude */}
      <Modal
        visible={!!modalReserva}
        transparent
        animationType="slide"
        onRequestClose={() => setModalReserva(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}
        >
          <ScrollView
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              maxHeight: '90%',
            }}
            contentContainerStyle={{ padding: 24, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                Hacer Pedido / Reserva
              </Text>
              <Pressable onPress={() => setModalReserva(null)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <Text style={{ color: '#374151', fontSize: 15, marginBottom: 2, fontWeight: '700' }}>
              {modalReserva?.nombre}
            </Text>
            {modalReserva && tienePrecio(modalReserva) ? (
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#059669', marginBottom: 10 }}>
                S/ {modalReserva.precio}
              </Text>
            ) : (
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#d97706', marginBottom: 10 }}>
                Consultar precio en chat
              </Text>
            )}

            {/* 💬 Tiendas verificadas con plan Plata u Oro: consulta directa en 1 toque */}
            {modalReserva && whatsappDeTienda(modalReserva.tiendaUid) ? (
              <Pressable
                onPress={() => modalReserva && escribirPorWhatsapp(modalReserva)}
                style={styles.btnWhatsappTienda}
                accessibilityLabel="Preguntar por WhatsApp a la tienda"
              >
                <Text style={styles.btnWhatsappTiendaTxt}>💬 Preguntar por WhatsApp</Text>
                <Text style={styles.btnWhatsappTiendaSub}>
                  🛡️ Tienda verificada · {uid ? 'o reserva aquí abajo' : 'sin crear cuenta'}
                </Text>
              </Pressable>
            ) : null}

            <View
              style={{
                backgroundColor: '#fef3c7',
                padding: 10,
                borderRadius: 10,
                marginBottom: 12,
                borderWidth: 1,
                borderColor: '#fde68a',
              }}
            >
              <Text style={{ fontSize: 12, color: '#92400e', fontWeight: '700' }}>
                📍 Escribe tu caserío o sector para coordinar la entrega. El DNI es opcional (la
                tienda solo verá los últimos 4 dígitos).
              </Text>
            </View>

            <Text style={styles.label}>Cantidad</Text>
            <TextInput
              value={cantidadReserva}
              onChangeText={setCantidadReserva}
              placeholder="1"
              keyboardType="numeric"
              style={styles.input}
            />

            <Text style={styles.label}>Tu DNI (opcional)</Text>
            <TextInput
              value={dniReserva}
              onChangeText={setDniReserva}
              placeholder="Ej: 74839201"
              keyboardType="numeric"
              maxLength={8}
              style={styles.input}
            />

            <Text style={styles.label}>Tu Sector / Caserío *</Text>
            <TextInput
              value={caserioReserva}
              onChangeText={setCaserioReserva}
              placeholder="Ej: San Martín CP3"
              style={styles.input}
            />

            <Text style={styles.label}>Nota adicional (opcional)</Text>
            <TextInput
              value={notaReserva}
              onChangeText={setNotaReserva}
              placeholder="Ej: Con cremas / Para enviar con mototaxi..."
              multiline
              style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]}
            />

            <Pressable
              onPress={enviarReservaAntifraude}
              disabled={procesandoReserva}
              style={{
                backgroundColor: '#059669',
                paddingVertical: 16,
                borderRadius: 16,
                alignItems: 'center',
                marginTop: 12,
                opacity: procesandoReserva ? 0.7 : 1,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                {procesandoReserva ? 'Enviando...' : 'Enviar pedido'}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Catálogo de Tienda */}
      <Modal
        visible={!!tiendaCatalogo}
        transparent
        animationType="slide"
        onRequestClose={() => setTiendaCatalogo(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 24,
              paddingBottom: 40,
              maxHeight: '80%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                {tiendaCatalogo?.nombre || ''}
              </Text>
              <Pressable onPress={() => setTiendaCatalogo(null)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            {tiendaCatalogo && tiendasInfo[tiendaCatalogo.uid]?.referenciaTienda ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  backgroundColor: '#f3f4f6',
                  padding: 8,
                  borderRadius: 10,
                  marginBottom: 12,
                }}
              >
                <MapPin color="#059669" size={15} />
                <Text style={{ fontSize: 12, color: '#374151', fontWeight: '700' }}>
                  {tiendasInfo[tiendaCatalogo.uid].referenciaTienda}
                </Text>
              </View>
            ) : null}

            <FlatList
              data={productos.filter((p) => p.tiendaUid === tiendaCatalogo?.uid)}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    padding: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: '#f3f4f6',
                  }}
                >
                  {item.imagenUrl ? (
                    <Image
                      source={{ uri: imagenLigera(item.imagenUrl, 300) }}
                      style={{ width: 60, height: 60, borderRadius: 10 }}
                    />
                  ) : (
                    <View
                      style={{
                        width: 60,
                        height: 60,
                        borderRadius: 10,
                        backgroundColor: '#f3f4f6',
                        justifyContent: 'center',
                        alignItems: 'center',
                      }}
                    >
                      <Package color="#9ca3af" size={22} />
                    </View>
                  )}
                  <View style={{ marginLeft: 12, flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: '#111827' }}>{item.nombre}</Text>
                    <Text style={{ color: '#059669', fontWeight: '700' }}>
                      {textoPrecio(item.precio)}
                      {textoStock(item.stock) ? ` · ${textoStock(item.stock)}` : ''}
                    </Text>
                  </View>
                </View>
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Modal Editar Producto */}
      <Modal
        visible={!!modalEditar}
        transparent
        animationType="slide"
        onRequestClose={() => setModalEditar(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View
            style={{
              backgroundColor: '#fff',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 24,
              paddingBottom: 40,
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
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                Editar Producto
              </Text>
              <Pressable onPress={() => setModalEditar(null)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <Text style={styles.label}>Nombre</Text>
            <TextInput value={editNombre} onChangeText={setEditNombre} style={styles.input} />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Precio (S/) - opcional</Text>
                <TextInput
                  value={editPrecio}
                  onChangeText={setEditPrecio}
                  keyboardType="decimal-pad"
                  placeholder="Ej: 3,50 · Vacío = Consultar"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Stock (0 = Agotado)</Text>
                <TextInput
                  value={editStock}
                  onChangeText={setEditStock}
                  keyboardType="numeric"
                  placeholder="Vacío = no controlo"
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.label}>Categoría</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              {CATEGORIAS_PRODUCTO.map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => setEditCategoria(cat)}
                  style={{
                    backgroundColor: editCategoria === cat ? '#0284c7' : '#f3f4f6',
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 12,
                    marginRight: 8,
                  }}
                >
                  <Text
                    style={{
                      fontWeight: '700',
                      fontSize: 13,
                      color: editCategoria === cat ? '#fff' : '#374151',
                    }}
                  >
                    {cat}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.label}>Descripción</Text>
            <TextInput
              value={editDescripcion}
              onChangeText={setEditDescripcion}
              multiline
              style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]}
            />

            <Pressable
              onPress={guardarEdicion}
              disabled={procesandoReserva}
              style={{
                backgroundColor: '#0284c7',
                paddingVertical: 16,
                borderRadius: 16,
                alignItems: 'center',
                marginTop: 16,
                opacity: procesandoReserva ? 0.7 : 1,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                {procesandoReserva ? 'Guardando...' : 'Guardar cambios'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  badgeNoLeidos: {
    backgroundColor: '#dc2626',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeNoLeidosTxt: { color: '#fff', fontWeight: '900', fontSize: 11 },
  pasoBoxYape: {
    backgroundColor: '#faf5ff',
    borderWidth: 1.5,
    borderColor: '#d8b4fe',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  gridCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: '#f3f4f6',
    elevation: 1,
  },
  cardImg: {
    width: '100%',
    height: 90,
    borderRadius: 12,
    marginBottom: 8,
  },
  cardImgPlaceholder: {
    width: '100%',
    height: 90,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardNombre: {
    fontWeight: '700',
    color: '#111827',
    fontSize: 14,
    minHeight: 36,
  },
  cardTienda: {
    color: '#0284c7',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '600',
  },
  cardPrecioRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  cardPrecio: {
    fontSize: 17,
    fontWeight: '800',
    color: '#059669',
  },
  cardConsultar: {
    fontSize: 14,
    fontWeight: '700',
    color: '#d97706',
  },
  cardStock: {
    color: '#9ca3af',
    fontSize: 11,
  },
  cardActions: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
  },
  btnWhatsappTienda: {
    backgroundColor: '#16a34a',
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: 'center',
    marginBottom: 12,
  },
  btnWhatsappTiendaTxt: { color: '#fff', fontWeight: '900', fontSize: 16 },
  btnWhatsappTiendaSub: { color: '#dcfce7', fontWeight: '700', fontSize: 11, marginTop: 2 },
  franjaSegura: {
    marginTop: 8,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  franjaSeguraTxt: { fontSize: 12, color: '#065f46', fontWeight: '700', lineHeight: 17 },
  btnReservar: {
    flex: 1,
    backgroundColor: '#059669',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnReservarTxt: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
  },
  btnChat: {
    backgroundColor: '#e0f2fe',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnEdit: {
    flex: 1,
    backgroundColor: '#e0f2fe',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDelete: {
    flex: 1,
    backgroundColor: '#fee2e2',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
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
    marginBottom: 8,
  },
});