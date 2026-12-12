import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Alert,
  ScrollView,
  StyleSheet,
  Modal,
  TextInput,
  Image,
  Switch,
  Platform,
  Linking,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { deleteObject, getStorage, ref } from "firebase/storage";
import * as ImagePicker from "expo-image-picker";
import {
  Settings,
  Crown,
  Zap,
  CreditCard,
  Users,
  Camera,
  FileText,
  MapPin,
  Store,
  QrCode,
  Car,
  ShieldCheck,
  CheckCircle,
  AlertTriangle,
  MessageSquare,
  Ban,
  CheckCheck,
  Trash2,
  Phone,
  Send,
  RefreshCw,
  X,
  BarChart3,
} from '@/components/iconos';
import { useRouter } from "expo-router";
import { auth, db } from "@/lib/firebase";
import { subirImagenStorage } from "@/lib/storage";
import { useAuthStore } from "@/store/useAuthStore";
import { scheduleNotification } from "@/lib/notificaciones";
import { esCorreoSuperAdmin } from "@/lib/admin";
import {
  DIAS_PRUEBA_GRATIS,
  activarPruebaGratis,
  extenderMembresia,
} from "@/lib/membresias";
import {
  guardarVerificacionChofer,
  marcarVerificacionRevisada,
  migrarDatosPrivadosLegacy,
} from "@/lib/verificaciones";
import { useVerificacionesPendientes } from "@/hooks/useVerificacionesPendientes";
import { esCuentaVerificada, estaBloqueado, textoBloqueo } from "@/lib/confianza";
import { SelloConfianza } from "@/components/SelloConfianza";
import { BotonComoNoCaer } from "@/components/TarjetaSeguridad";
import AjusteModoLiviano from "@/components/AjusteModoLiviano";
import FilaServiciosPueblo from "@/components/ServiciosPueblo";
import MiCelularPrivado from "@/components/MiCelularPrivado";
interface ChoferAliadoPerfil {
  id: string;
  nombre: string;
  telefono: string;
}

const PLANES_MEMBRESIA = [
  {
    id: "plata_sem",
    plan: "plata",
    nombre: "🥈 Plata Semanal",
    precio: 3,
    dias: 7,
    beneficioChofer: "Acceso estándar a rutas, lector de voz y carreras compartidas (7 días).",
    beneficioTienda: "Hasta 12 productos, botón Abierto/Cerrado y tiques digitales (7 días).",
  },
  {
    id: "plata_mes",
    plan: "plata",
    nombre: "🥈 Plata Mensual",
    precio: 10,
    dias: 30,
    beneficioChofer: "Acceso estándar a rutas, lector de voz y carreras compartidas (30 días).",
    beneficioTienda: "Hasta 12 productos, botón Abierto/Cerrado y bandeja de pedidos ordenados.",
  },
  {
    id: "platino",
    plan: "platino",
    nombre: "💠 Platino Mensual",
    precio: 15,
    dias: 30,
    beneficioChofer: "Insignia Verificado + recibes rutas 15 segundos antes que Plata.",
    beneficioTienda: "Hasta 25 productos + Sello Tienda Verificada + referencia destacada.",
  },
  {
    id: "oro",
    plan: "oro",
    nombre: "🥇 Oro Mensual",
    precio: 20,
    dias: 30,
    beneficioChofer: "Ventaja de 30 segundos antes en rutas a Tambogrande + tarjeta dorada.",
    beneficioTienda: "Hasta 40 productos + prioridad en su categoría + 1 Flash 24h gratis.",
  },
  {
    id: "premium",
    plan: "premium",
    nombre: "💎 Premium Mensual",
    precio: 30,
    dias: 30,
    beneficioChofer: "Acceso al instante (0s espera) + #1 fijo en ofertas + alerta VIP.",
    beneficioTienda: "Productos ilimitados + Top 3 fijo arriba + 2 Flash 24h gratis al mes.",
  },
];

function getFechaPeruHoy(): string {
  const ahora = new Date();
  const utcMs = ahora.getTime() + ahora.getTimezoneOffset() * 60000;
  const peru = new Date(utcMs - 5 * 3600000);
  const yyyy = peru.getFullYear();
  const mm = String(peru.getMonth() + 1).padStart(2, "0");
  const dd = String(peru.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function normalizarTelefonoPe(tel: string): string {
  const soloDigitos = (tel || "").replace(/\D/g, "");
  if (!soloDigitos) return "";
  if (soloDigitos.startsWith("51") && soloDigitos.length >= 11) return soloDigitos;
  if (soloDigitos.length === 9) return `51${soloDigitos}`;
  return soloDigitos;
}

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === "web") {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

function seleccionarArchivoWeb(): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve(null);
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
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

export default function PerfilScreen() {
  const router = useRouter();
  const storeUser = useAuthStore((s: any) => s.user);
  const firebaseUser = useAuthStore((s: any) => s.firebaseUser);
  const logout = useAuthStore((s: any) => s.logout);

  const uid = storeUser?.uid || auth.currentUser?.uid || firebaseUser?.uid;
  const emailActual = (
    auth.currentUser?.email ||
    firebaseUser?.email ||
    (storeUser as any)?.email ||
    ""
  )
    .trim()
    .toLowerCase();

  const [perfil, setPerfil] = useState<any>(null);
  const [adminVisible, setAdminVisible] = useState(false);
  const [tabAdmin, setTabAdmin] = useState<
    "despacho" | "membresias" | "flash" | "alertas" | "usuarios" | "soporte" | "metricas" | "qr"
  >("despacho");
  const [configPagos, setConfigPagos] = useState<any>(null);

  // Despacho puente temporal
  const [despachoHabilitado, setDespachoHabilitado] = useState(true);
  const [solicitudesAbiertas, setSolicitudesAbiertas] = useState<any[]>([]);
  const [choferesAliados, setChoferesAliados] = useState<ChoferAliadoPerfil[]>([]);
  const [choferSelId, setChoferSelId] = useState("");
  const [nuevoChoferNombre, setNuevoChoferNombre] = useState("");
  const [nuevoChoferTel, setNuevoChoferTel] = useState("");

  // Métricas reales diarias
  const [metricasHoy, setMetricasHoy] = useState<any>({});
  const [cargandoMetrica, setCargandoMetrica] = useState(false);

  const [adminNumeroYape, setAdminNumeroYape] = useState("");
  const [adminTitularYape, setAdminTitularYape] = useState("");
  const [adminQrUri, setAdminQrUri] = useState<string | null>(null);
  const [guardandoQr, setGuardandoQr] = useState(false);

  const [modalPostularChofer, setModalPostularChofer] = useState(false);
  const [dniChofer, setDniChofer] = useState("");
  const [placaChofer, setPlacaChofer] = useState("");
  const [modeloChofer, setModeloChofer] = useState("");
  const [colorChofer, setColorChofer] = useState("");
  const [fotoDniUri, setFotoDniUri] = useState<string | null>(null);
  const [fotoPlacaUri, setFotoPlacaUri] = useState<string | null>(null);
  const [aceptaDeclaracionChofer, setAceptaDeclaracionChofer] = useState(false);
  const [enviandoPostulacion, setEnviandoPostulacion] = useState(false);

  const [modalAbrirTienda, setModalAbrirTienda] = useState(false);
  const [nombreNegocioNuevo, setNombreNegocioNuevo] = useState("");
  const [rubroNegocioNuevo, setRubroNegocioNuevo] = useState("Bodegas");
  const [referenciaNegocioNueva, setReferenciaNegocioNueva] = useState("");

  const [referenciaEdit, setReferenciaEdit] = useState("");
  const [guardandoRef, setGuardandoRef] = useState(false);

  const [solicitudesMembresia, setSolicitudesMembresia] = useState<any[]>([]);
  const [pagosAprobadosMes, setPagosAprobadosMes] = useState<any[]>([]);
  const [solicitudesFlash, setSolicitudesFlash] = useState<any[]>([]);
  const [alertasReportes, setAlertasReportes] = useState<any[]>([]);
  const [mensajesSoporte, setMensajesSoporte] = useState<any[]>([]);
  const [todosUsuarios, setTodosUsuarios] = useState<any[]>([]);
  const prevMemCount = useRef(0);
  const prevFlashCount = useRef(0);

  const [planSeleccionado, setPlanSeleccionado] = useState<any>(null);
  const [titularYape, setTitularYape] = useState("");
  const [codigoOperacion, setCodigoOperacion] = useState("");
  const [voucherUri, setVoucherUri] = useState<string | null>(null);
  const [enviandoPago, setEnviandoPago] = useState(false);

  const esSuperAdmin = Boolean(
    storeUser?.esSuperAdmin === true ||
      perfil?.rol === "super_admin" ||
      perfil?.rol === "superadmin" ||
      perfil?.esSuperAdmin === true ||
      esCorreoSuperAdmin(emailActual, auth.currentUser?.emailVerified ?? firebaseUser?.emailVerified)
  );

  const esAyudante = Boolean(perfil?.esAyudante === true);
  const tieneAccesoPanel = esSuperAdmin || esAyudante;

  const diasRestantes = perfil?.fechaVencimiento
    ? Math.max(0, Math.ceil((perfil.fechaVencimiento - Date.now()) / (1000 * 60 * 60 * 24)))
    : 0;

  useEffect(() => {
    AsyncStorage.getItem("tamboruta_despacho_temporal_activo").then((val) => {
      if (val === "false") setDespachoHabilitado(false);
    });
    AsyncStorage.getItem("tamboruta_choferes_aliados").then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setChoferesAliados(parsed);
          if (parsed[0]?.id) setChoferSelId(parsed[0].id);
        }
      } catch {}
    });
  }, []);

  const toggleDespachoTemporal = async (val: boolean) => {
    setDespachoHabilitado(val);
    await AsyncStorage.setItem("tamboruta_despacho_temporal_activo", String(val)).catch(() => {});
  };

  const agregarChoferAliado = async () => {
    const nombreLimpio = nuevoChoferNombre.trim();
    const telLimpio = normalizarTelefonoPe(nuevoChoferTel);
    if (!nombreLimpio || telLimpio.length < 9) {
      mostrarAlerta("Datos incompletos", "Ingresa nombre y celular del chofer aliado.");
      return;
    }
    const lista = [
      ...choferesAliados,
      { id: String(Date.now()), nombre: nombreLimpio, telefono: telLimpio },
    ];
    setChoferesAliados(lista);
    setChoferSelId(lista[lista.length - 1].id);
    setNuevoChoferNombre("");
    setNuevoChoferTel("");
    await AsyncStorage.setItem("tamboruta_choferes_aliados", JSON.stringify(lista)).catch(() => {});
  };

  const quitarChoferAliado = async (id: string) => {
    const lista = choferesAliados.filter((c) => c.id !== id);
    setChoferesAliados(lista);
    if (choferSelId === id) setChoferSelId(lista[0]?.id || "");
    await AsyncStorage.setItem("tamboruta_choferes_aliados", JSON.stringify(lista)).catch(() => {});
  };

  const getChoferDespacho = (sol: any): ChoferAliadoPerfil | null => {
    if (choferSelId) {
      const f = choferesAliados.find((c) => c.id === choferSelId);
      if (f) return f;
    }
    if (choferesAliados.length > 0) return choferesAliados[0];
    if (sol?.choferTelefono) {
      return {
        id: "sol",
        nombre: sol.choferNombre || "Chofer",
        telefono: normalizarTelefonoPe(sol.choferTelefono),
      };
    }
    return null;
  };

  const despacharWhatsApp = (sol: any) => {
    const ch = getChoferDespacho(sol);
    if (!ch?.telefono) {
      mostrarAlerta("Sin chofer aliado", "Agrega primero el nombre y celular de un chofer aliado.");
      return;
    }
    const monto = sol.precio ?? sol.precioOferta ?? 0;
    const msg = `Hola ${ch.nombre}, carrera Tamboruta: recoger en ${sol.caserio || "CP3"} (${
      sol.referencia || "sin referencia"
    }) hacia ${sol.destino}. Pasajero: ${sol.clienteNombre || "Cliente"}${
      sol.clienteTelefono ? ` (${sol.clienteTelefono})` : ""
    } · Tarifa: S/ ${monto}. ¿Vas?`;
    Linking.openURL(`https://wa.me/${ch.telefono}?text=${encodeURIComponent(msg)}`).catch(() =>
      mostrarAlerta("Error", "No se pudo abrir WhatsApp.")
    );
  };

  const llamarChofer = (sol: any) => {
    const ch = getChoferDespacho(sol);
    if (!ch?.telefono) {
      mostrarAlerta("Sin chofer aliado", "Agrega primero el nombre y celular de un chofer aliado.");
      return;
    }
    Linking.openURL(`tel:+${ch.telefono}`).catch(() =>
      mostrarAlerta("Error", "No se pudo iniciar la llamada.")
    );
  };

  const actualizarMetricaManual = async () => {
    setCargandoMetrica(true);
    try {
      const hoyId = getFechaPeruHoy();
      const snap = await getDoc(doc(db, "metricas_diarias", hoyId));
      setMetricasHoy(snap.exists() ? snap.data() : {});
    } catch {
      mostrarAlerta("Aviso", "No se pudo actualizar la métrica.");
    } finally {
      setCargandoMetrica(false);
    }
  };

  useEffect(() => {
    if (!uid) return;
    const unsub = onSnapshot(doc(db, "usuarios", uid), (snap) => {
      const data = snap.data() || null;
      setPerfil(data);
      if (data?.referenciaTienda !== undefined) {
        setReferenciaEdit(data.referenciaTienda);
      }
    });
    return () => unsub();
  }, [uid, emailActual]);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "configuracion", "pagos"), (docSnap) => {
      if (docSnap.exists()) {
        const d = docSnap.data();
        setConfigPagos(d);
        if (d.numeroYape) setAdminNumeroYape(d.numeroYape);
        if (d.titularYape) setAdminTitularYape(d.titularYape);
        if (d.qrUrl) setAdminQrUri(d.qrUrl);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!tieneAccesoPanel) return;
    const unsubSol = onSnapshot(
      query(collection(db, "solicitudes"), where("estado", "==", "abierta")),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setSolicitudesAbiertas(lista);
      }
    );
    getDoc(doc(db, "metricas_diarias", getFechaPeruHoy()))
      .then((d) => setMetricasHoy(d.exists() ? d.data() : {}))
      .catch(() => {});
    return () => unsubSol();
  }, [tieneAccesoPanel]);

  // 🔒 Cobros (pagos y Flash): solo el Super Admin
  useEffect(() => {
    if (!esSuperAdmin) return;
    const unsub = onSnapshot(
      query(collection(db, "solicitudes_membresia"), where("estado", "==", "pendiente")),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (lista.length > prevMemCount.current) {
          scheduleNotification("💳 Nueva Membresía", "Revisa el voucher y titular enviado.");
        }
        prevMemCount.current = lista.length;
        setSolicitudesMembresia(lista);
      }
    );
    return () => unsub();
  }, [esSuperAdmin]);

  useEffect(() => {
    if (!esSuperAdmin) return;
    const mesActual = getFechaPeruHoy().slice(0, 7);
    const unsub = onSnapshot(
      query(collection(db, "solicitudes_membresia"), where("estado", "==", "aprobada")),
      (snap) => {
        const lista = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((item: any) => !item.mesContable || item.mesContable === mesActual);
        setPagosAprobadosMes(lista);
      }
    );
    return () => unsub();
  }, [esSuperAdmin]);

  useEffect(() => {
    if (!esSuperAdmin) return;
    const unsub = onSnapshot(
      query(collection(db, "mural"), where("tipo", "==", "flash"), where("estado", "==", "pendiente")),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (lista.length > prevFlashCount.current) {
          scheduleNotification("⚡ Solicitud Flash", "Nuevo anuncio esperando aprobación.");
        }
        prevFlashCount.current = lista.length;
        setSolicitudesFlash(lista);
      }
    );
    return () => unsub();
  }, [esSuperAdmin]);

  useEffect(() => {
    if (!tieneAccesoPanel) return;
    const unsub = onSnapshot(collection(db, "reportes"), (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      lista.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setAlertasReportes(lista);
    });
    return () => unsub();
  }, [tieneAccesoPanel]);

  useEffect(() => {
    if (!tieneAccesoPanel) return;
    const qSop = query(collection(db, "soporte_supervisor"), orderBy("fecha", "desc"));
    const unsub = onSnapshot(qSop, (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      setMensajesSoporte(lista);
    });
    return () => unsub();
  }, [tieneAccesoPanel]);

  useEffect(() => {
    if (!tieneAccesoPanel) return;
    const unsub = onSnapshot(collection(db, "usuarios"), (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setTodosUsuarios(lista);
    });
    return () => unsub();
  }, [tieneAccesoPanel]);

  const usuariosTrabajadores = todosUsuarios.filter(
    (u: any) => u.rol === "chofer" || u.rol === "tienda"
  );
  const choferesPendientes = todosUsuarios.filter(
    (u: any) => u.rol === "chofer" && u.estadoVerificacion === "pendiente"
  );
  // DNI y fotos vienen de verificaciones/{uid}; si es una cuenta antigua, del documento público
  // DNI y fotos: solo el Super Admin (firestore.rules)
  const verificacionesPendientes = useVerificacionesPendientes(esSuperAdmin);
  const choferesPendientesConDatos = choferesPendientes.map((ch: any) => {
    const v = verificacionesPendientes[ch.id];
    return {
      ...ch,
      dniNumero: v?.dniNumero ?? ch.dniNumero ?? "—",
      fotoDniUrl: v?.fotoDniUrl ?? ch.fotoDniUrl,
      fotoPlacaUrl: v?.fotoPlacaUrl ?? ch.fotoPlacaUrl,
    };
  });
  const choferesEnLineaReales = todosUsuarios.filter(
    (u: any) => u.rol === "chofer" && u.enLinea === true
  );
  const alertasPendientes = alertasReportes.filter((r) => r.estado !== "resuelto");
  const soportePendiente = mensajesSoporte.filter((m) => !m.atendido && !m.eliminado);

  const rolesContados = {
    invitado: Number(metricasHoy["roles.invitado"] ?? metricasHoy.roles?.invitado ?? 0),
    cliente: Number(metricasHoy["roles.cliente"] ?? metricasHoy.roles?.cliente ?? 0),
    chofer: Number(metricasHoy["roles.chofer"] ?? metricasHoy.roles?.chofer ?? 0),
    vendedor: Number(metricasHoy["roles.vendedor"] ?? metricasHoy.roles?.vendedor ?? 0),
  };

  const horasActivas = Array.from({ length: 24 }, (_, h) => {
    const key = String(h).padStart(2, "0");
    const cant = Number(metricasHoy[`horas.${key}`] ?? metricasHoy.horas?.[key] ?? 0);
    return { hora: `${key}:00`, cant };
  }).filter((item) => item.cant > 0);

  const resolverReporteAdmin = async (repId: string) => {
    await updateDoc(doc(db, "reportes", repId), {
      estado: "resuelto",
      resueltoPor: perfil?.nombre || storeUser?.nombre || "Admin",
      resueltoEn: serverTimestamp(),
    }).catch(() => {});
  };

  const suspenderUsuario24hAdmin = async (rep: any) => {
    if (!rep?.acusadoUid || rep.acusadoUid === "desconocido") return;
    try {
      await updateDoc(doc(db, "usuarios", rep.acusadoUid), {
        bloqueadoHasta: Date.now() + 24 * 60 * 60 * 1000,
      });
      await updateDoc(doc(db, "reportes", rep.id), {
        estado: "resuelto",
        accionTomada: "bloqueo_24h",
        resueltoPor: perfil?.nombre || storeUser?.nombre || "Admin",
        resueltoEn: serverTimestamp(),
      });
      mostrarAlerta(
        "Usuario suspendido 24h",
        `Se aplicó suspensión de 24 horas a ${rep.acusadoNombre || "el usuario"}.`
      );
    } catch {
      mostrarAlerta("Error", "No se pudo suspender al usuario.");
    }
  };

  const marcarSoporteResueltoAdmin = async (msgId: string) => {
    await updateDoc(doc(db, "soporte_supervisor", msgId), {
      atendido: true,
      resueltoEn: serverTimestamp(),
    }).catch(() => {});
  };

  const eliminarSoporteAdmin = async (msgId: string) => {
    await updateDoc(doc(db, "soporte_supervisor", msgId), {
      eliminado: true,
    }).catch(() => {});
  };

  const elegirImagen = async (
    setter: (uri: string) => void,
    aspect: [number, number] = [4, 3]
  ) => {
    try {
      if (Platform.OS === "web") {
        const uriWeb = await seleccionarArchivoWeb();
        if (uriWeb) setter(uriWeb);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect,
        quality: 0.5,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setter(result.assets[0].uri);
      }
    } catch {
      mostrarAlerta("Error", "No se pudo abrir la galería.");
    }
  };

  const enviarPostulacionChofer = async () => {
    if (!uid || enviandoPostulacion) return;
    if (dniChofer.trim().length !== 8) {
      mostrarAlerta(
        "DNI inválido",
        "Ingresa tu número de DNI de 8 dígitos para confirmar titularidad."
      );
      return;
    }
    if (!placaChofer.trim() || !modeloChofer.trim()) {
      mostrarAlerta("Faltan datos", "Escribe la placa y el modelo de tu vehículo.");
      return;
    }
    if (!fotoDniUri || !fotoPlacaUri) {
      mostrarAlerta(
        "Verificación requerida",
        "Sube la foto de tu DNI y la foto de tu vehículo con placa visible para confirmar titularidad y seguridad del viaje."
      );
      return;
    }
    if (!aceptaDeclaracionChofer) {
      mostrarAlerta(
        "Declaración requerida",
        "Confirma que eres titular/conductor autorizado y aceptas operar de forma independiente."
      );
      return;
    }

    setEnviandoPostulacion(true);
    try {
      const [urlDni, urlPlaca] = await Promise.all([
        subirImagenStorage(fotoDniUri, `verificacion_chofer/${uid}/dni_${Date.now()}.jpg`),
        subirImagenStorage(fotoPlacaUri, `verificacion_chofer/${uid}/placa_${Date.now()}.jpg`),
      ]);

      // 1) Datos PRIVADOS (DNI y fotos) solo en verificaciones/{uid}
      await guardarVerificacionChofer(uid, {
        dniNumero: dniChofer.trim(),
        fotoDniUrl: urlDni,
        fotoPlacaUrl: urlPlaca,
        declaracionAceptada: true,
      });
      // 2) Datos PÚBLICOS en usuarios/{uid}. Los días gratis se activan al ser verificado.
      await updateDoc(doc(db, "usuarios", uid), {
        rol: "chofer",
        estadoVerificacion: "pendiente",
        estadoMembresia: "pendiente",
        placa: placaChofer.trim().toUpperCase(),
        vehiculoModelo: modeloChofer.trim(),
        vehiculoColor: colorChofer.trim() || "Estándar",
        dniNumero: deleteField(),
        fotoDniUrl: deleteField(),
        fotoPlacaUrl: deleteField(),
      });

      setModalPostularChofer(false);
      mostrarAlerta(
        "Verificación Enviada",
        `Validaremos que eres el titular de la unidad para activar tu sello de Chofer Verificado y tus ${DIAS_PRUEBA_GRATIS} días gratis (si aún no usaste tu prueba).`
      );
    } catch (e: any) {
      mostrarAlerta("Error", e?.message || "No se pudo enviar tu verificación.");
    } finally {
      setEnviandoPostulacion(false);
    }
  };

  const activarNuevaTienda = async () => {
    if (!uid || enviandoPostulacion) return;
    if (!nombreNegocioNuevo.trim()) {
      mostrarAlerta("Falta el nombre", "Escribe el nombre de tu tienda o negocio.");
      return;
    }
    setEnviandoPostulacion(true);
    try {
      const resultado = await activarPruebaGratis(uid, {
        rol: "tienda",
        nombreTienda: nombreNegocioNuevo.trim(),
        categoriaTienda: rubroNegocioNuevo,
        referenciaTienda: referenciaNegocioNueva.trim(),
        tiendaAbierta: true,
        estadoMembresia: "activa",
      });

      setModalAbrirTienda(false);
      mostrarAlerta(
        "¡Tienda Activada!",
        resultado.otorgada
          ? `Ya tienes ${DIAS_PRUEBA_GRATIS} días gratis para subir tus productos y recibir pedidos.`
          : "Tu tienda quedó activa. Ya usaste tu prueba gratis antes, así que tu fecha de vencimiento no cambió."
      );
    } catch (e: any) {
      mostrarAlerta("Error", e?.message || "No se pudo activar tu tienda.");
    } finally {
      setEnviandoPostulacion(false);
    }
  };

  const aprobarChoferVerificado = async (chofer: any) => {
    try {
      // Cuentas antiguas: saca DNI/fotos de usuarios/{uid} antes de aprobar
      await migrarDatosPrivadosLegacy(chofer.id, chofer);
      const resultado = await activarPruebaGratis(chofer.id, {
        estadoVerificacion: "verificado",
        estadoMembresia: "activa",
      });
      await marcarVerificacionRevisada(chofer.id, "verificado", uid || "admin");
      mostrarAlerta(
        "Titularidad Verificada",
        resultado.otorgada
          ? `${chofer.nombre} ya tiene el sello Verificado y ${DIAS_PRUEBA_GRATIS} días gratis.`
          : `${chofer.nombre} ya tiene el sello Verificado. Ya había usado su prueba gratis, así que su vencimiento no cambió.`
      );
    } catch {
      mostrarAlerta("Error", "No se pudo verificar.");
    }
  };

  const toggleRolAyudante = async (u: any) => {
    if (!esSuperAdmin) return;
    const nuevoEstado = !u.esAyudante;
    await updateDoc(doc(db, "usuarios", u.id), { esAyudante: nuevoEstado }).catch(() => {});
    mostrarAlerta(
      nuevoEstado ? "Ayudante Designado" : "Permiso Retirado",
      nuevoEstado
        ? `${u.nombre} ahora puede ayudarte a revisar pagos y choferes (sin acceso a tu QR Yape).`
        : `Se retiró el acceso de ayudante a ${u.nombre}.`
    );
  };

  const guardarConfiguracionQrAdmin = async () => {
    if (!esSuperAdmin) return;
    if (!adminNumeroYape.trim() || !adminTitularYape.trim() || !adminQrUri) {
      mostrarAlerta("Faltan datos", "Sube tu imagen QR, escribe tu número Yape y tu nombre completo.");
      return;
    }
    setGuardandoQr(true);
    try {
      let qrUrlFinal = adminQrUri;
      if (!adminQrUri.startsWith("http")) {
        qrUrlFinal = await subirImagenStorage(adminQrUri, `configuracion/qr_yape_oficial.jpg`);
      }

      await setDoc(
        doc(db, "configuracion", "pagos"),
        {
          qrUrl: qrUrlFinal,
          numeroYape: adminNumeroYape.trim(),
          titularYape: adminTitularYape.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      mostrarAlerta("QR Yape Guardado", "Ahora todos los usuarios verán tu QR y tus datos al pagar.");
    } catch (e: any) {
      mostrarAlerta("Error", e?.message || "No se pudo guardar el QR.");
    } finally {
      setGuardandoQr(false);
    }
  };

  const toggleTiendaAbierta = async (nuevoEstado: boolean) => {
    if (!uid) return;
    try {
      await updateDoc(doc(db, "usuarios", uid), { tiendaAbierta: nuevoEstado });
    } catch {
      mostrarAlerta("Error", "No se pudo cambiar el estado del local.");
    }
  };

  const guardarReferenciaTienda = async () => {
    if (!uid) return;
    setGuardandoRef(true);
    try {
      await updateDoc(doc(db, "usuarios", uid), {
        referenciaTienda: referenciaEdit.trim(),
      });
      mostrarAlerta("Guardado", "Punto de referencia actualizado para clientes y choferes.");
    } catch {
      mostrarAlerta("Error", "No se pudo guardar la referencia.");
    } finally {
      setGuardandoRef(false);
    }
  };

  const enviarComprobanteMembresia = async () => {
    if (!uid || !planSeleccionado) return;
    if (!titularYape.trim() || codigoOperacion.trim().length < 3 || !voucherUri) {
      mostrarAlerta(
        "Faltan datos",
        "Escribe el nombre del titular, los últimos dígitos y adjunta la foto."
      );
      return;
    }
    setEnviandoPago(true);
    try {
      const voucherUrl = await subirImagenStorage(
        voucherUri,
        `vouchers_membresia/${uid}/${Date.now()}.jpg`
      );
      await addDoc(collection(db, "solicitudes_membresia"), {
        uid,
        nombre: perfil?.nombreTienda || perfil?.nombre || "Usuario",
        rol: perfil?.rol || "chofer",
        planId: planSeleccionado.id,
        plan: planSeleccionado.plan,
        planNombre: planSeleccionado.nombre,
        monto: planSeleccionado.precio,
        dias: planSeleccionado.dias,
        titularYape: titularYape.trim(),
        codigoOperacion: codigoOperacion.trim(),
        voucherUrl,
        mesContable: getFechaPeruHoy().slice(0, 7),
        estado: "pendiente",
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "usuarios", uid), {
        pagoPendiente: true,
        planSolicitado: planSeleccionado.nombre,
      }).catch(() => {});
      setPlanSeleccionado(null);
      setTitularYape("");
      setCodigoOperacion("");
      setVoucherUri(null);
      mostrarAlerta("Comprobante enviado", "El administrador revisará tu pago y activará tu plan.");
    } catch (e: any) {
      mostrarAlerta("Error", e?.message || "No se pudo enviar el comprobante.");
    } finally {
      setEnviandoPago(false);
    }
  };

  const eliminarArchivoStorage = async (url?: string) => {
    if (!url || !url.startsWith("http")) return;
    try {
      await deleteObject(ref(getStorage(), url));
    } catch {}
  };

  const aprobarSolicitudMembresia = async (sol: any) => {
    try {
      const diasSumar = Number(sol.dias || 30);
      const planNuevo = sol.plan || "plata";
      // Suma sobre la fecha vigente sin pisar días ya pagados (lib/membresias)
      await extenderMembresia(sol.uid, planNuevo, diasSumar);
      await eliminarArchivoStorage(sol.voucherUrl);
      await updateDoc(doc(db, "solicitudes_membresia", sol.id), {
        estado: "aprobada",
        voucherUrl: "eliminado_storage",
        fechaAprobacionTexto: new Date().toLocaleDateString("es-PE"),
        aprobadoPor: uid,
        aprobadoEn: serverTimestamp(),
      });
      mostrarAlerta("Activada", `Se activó ${sol.planNombre} (+${diasSumar} días).`);
    } catch (e: any) {
      mostrarAlerta("Error", e?.message || "No se pudo aprobar.");
    }
  };

  const rechazarSolicitudMembresia = async (sol: any) => {
    await eliminarArchivoStorage(sol.voucherUrl);
    await updateDoc(doc(db, "solicitudes_membresia", sol.id), {
      estado: "rechazada",
      voucherUrl: "eliminado_storage",
    }).catch(() => {});
  };

  const aprobarPublicacionFlash = async (item: any) => {
    try {
      const expira = Date.now() + 24 * 60 * 60 * 1000;
      await updateDoc(doc(db, "mural", item.id), {
        estado: "activa",
        voucherUrl: "eliminado_storage",
        aprobadoEn: serverTimestamp(),
        expiraEn: expira,
      });
      if (item.productoId) {
        await updateDoc(doc(db, "productos", item.productoId), {
          flash: true,
          flashExpiraEn: expira,
        }).catch(() => {});
      }
      await eliminarArchivoStorage(item.voucherUrl);
      mostrarAlerta("Publicado", "El anuncio Flash ya está visible por 24 horas en Tienda.");
    } catch (e: any) {
      mostrarAlerta("Error", e?.message || "No se pudo aprobar el anuncio.");
    }
  };

  const rechazarPublicacionFlash = async (item: any) => {
    await eliminarArchivoStorage(item.voucherUrl);
    await updateDoc(doc(db, "mural", item.id), {
      estado: "rechazada",
      voucherUrl: "eliminado_storage",
    }).catch(() => {});
  };

  const activarManualAdmin = async (usuario: any, plan: string, dias: number) => {
    try {
      await extenderMembresia(usuario.id, plan, dias);
      mostrarAlerta("Actualizado", `Plan ${plan.toUpperCase()} (+${dias} días) asignado.`);
    } catch (error: any) {
      mostrarAlerta("Error", error?.message || "No se pudo activar.");
    }
  };

  const cerrarSesion = async () => {
    await logout();
    router.replace("/(auth)/login");
  };

  const totalAlertasAdmin =
    solicitudesMembresia.length +
    solicitudesFlash.length +
    choferesPendientes.length +
    alertasPendientes.length +
    soportePendiente.length;
  const tiendaAbierta = perfil?.tiendaAbierta !== false;
  const esUsuarioNormal =
    !esSuperAdmin && (perfil?.rol === "cliente" || perfil?.rol === "pasajero" || !perfil?.rol);

  return (
    <View style={styles.container}>
      {tieneAccesoPanel && (
        <Pressable style={styles.adminFab} onPress={() => setAdminVisible(true)}>
          <Settings color="#fff" size={22} />
          {totalAlertasAdmin > 0 && (
            <View style={styles.fabBadge}>
              <Text style={styles.fabBadgeText}>{totalAlertasAdmin}</Text>
            </View>
          )}
        </Pressable>
      )}

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Cuenta sancionada por el Admin (firestore.rules también lo hace cumplir) */}
        {estaBloqueado(perfil) && (
          <View
            style={{
              backgroundColor: "#fef2f2",
              borderWidth: 1.5,
              borderColor: "#f87171",
              borderRadius: 16,
              padding: 14,
              marginBottom: 12,
            }}
          >
            <Text style={{ color: "#991b1b", fontWeight: "900", fontSize: 15 }}>
              🚫 Tu cuenta está suspendida {textoBloqueo(perfil)}
            </Text>
            <Text style={{ color: "#7f1d1d", fontSize: 13, marginTop: 4 }}>
              No puedes pedir, reservar, publicar ni escribir en chats de tienda. Si crees que es un
              error, escribe a Soporte desde la Guía de Rutas.
            </Text>
          </View>
        )}

        <View style={styles.userCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(perfil?.nombre || storeUser?.nombre || emailActual || "U")[0].toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.userName}>
              {perfil?.nombre || storeUser?.nombre || emailActual || "Usuario"}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {esSuperAdmin
                    ? "Super Admin 👑"
                    : esAyudante
                      ? "Ayudante / Moderador 🛡️"
                      : perfil?.rol === "chofer"
                        ? perfil?.estadoVerificacion === "pendiente"
                          ? "Chofer (Validando titularidad)"
                          : esCuentaVerificada(perfil)
                            ? "Chofer Verificado ✓"
                            : "Chofer"
                        : perfil?.rol === "tienda"
                          ? "Tienda"
                          : "Usuario / Pasajero"}
                </Text>
              </View>
              {(perfil?.rol === "chofer" || perfil?.rol === "tienda") && (
                <View style={[styles.badge, { backgroundColor: "#fef3c7" }]}>
                  <Text style={[styles.badgeText, { color: "#92400e" }]}>
                    {perfil?.plan === "premium"
                      ? "💎 Premium"
                      : perfil?.plan === "oro"
                        ? "🥇 Oro"
                        : perfil?.plan === "platino"
                          ? "💠 Platino"
                          : "🥈 Plata"}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* Sello que ven los clientes en tu tienda o tus viajes */}
        {(perfil?.rol === "tienda" || perfil?.rol === "chofer") && (
          <View style={{ marginBottom: 12 }}>
            <SelloConfianza perfil={perfil} />
            {!esCuentaVerificada(perfil) ? (
              <Text style={{ fontSize: 12, color: "#6b7280", marginTop: 6 }}>
                Para obtener el sello 🛡️ Verificado, pide la revisión al equipo de TamboRuta desde
                Soporte.
              </Text>
            ) : null}
          </View>
        )}

        {/* 🛡️ Para todos: cómo no caer en estafas + reportar */}
        <View style={{ marginBottom: 12 }}>
          <BotonComoNoCaer />
        </View>

        {uid ? (
          <View style={{ marginBottom: 12 }}>
            <MiCelularPrivado uid={uid} rol={perfil?.rol} />
          </View>
        ) : null}

        <View style={{ marginBottom: 12 }}>
          <FilaServiciosPueblo />
        </View>

        <View style={{ marginBottom: 12 }}>
          <AjusteModoLiviano />
        </View>

        {esUsuarioNormal && (
          <View style={styles.infoCard}>
            <Text style={styles.sectionTitle}>¿Quieres trabajar o vender en TamboRuta?</Text>
            <Text style={{ fontSize: 12, color: "#6b7280", marginBottom: 12 }}>
              Activa tu perfil comercial y empieza con 30 días gratis de prueba tecnológica:
            </Text>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                onPress={() => setModalPostularChofer(true)}
                style={{
                  flex: 1,
                  backgroundColor: "#059669",
                  padding: 14,
                  borderRadius: 14,
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Car color="#fff" size={24} />
                <Text style={{ color: "#fff", fontWeight: "800", fontSize: 13 }}>Ser Chofer</Text>
                <Text style={{ color: "#d1fae5", fontSize: 10, textAlign: "center" }}>
                  Verificación de titularidad
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setModalAbrirTienda(true)}
                style={{
                  flex: 1,
                  backgroundColor: "#111827",
                  padding: 14,
                  borderRadius: 14,
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Store color="#fff" size={24} />
                <Text style={{ color: "#fff", fontWeight: "800", fontSize: 13 }}>Abrir Tienda</Text>
                <Text style={{ color: "#9ca3af", fontSize: 10, textAlign: "center" }}>
                  Pollería, bodega, etc.
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {perfil?.rol === "chofer" && (
          <View style={styles.infoCard}>
            <Text style={styles.sectionTitle}>Datos del Vehículo Verificado</Text>
            <Text style={styles.infoText}>Tipo: {perfil.tipoVehiculo || "Mototaxi"}</Text>
            <Text style={styles.infoText}>Placa: {perfil.placa || "-"}</Text>
            <Text style={styles.infoText}>Modelo: {perfil.vehiculoModelo || "-"}</Text>
            <Text style={styles.infoText}>Color: {perfil.vehiculoColor || "-"}</Text>
            <Text style={styles.membershipText}>
              Membresía ({perfil.plan ? perfil.plan.toUpperCase() : "PLATA"}): {diasRestantes} días restantes
            </Text>
          </View>
        )}

        {perfil?.rol === "tienda" && (
          <View style={styles.infoCard}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 }}>
              <Store color="#059669" size={18} />
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Control de mi Negocio</Text>
            </View>

            <View
              style={[
                styles.statusBox,
                {
                  backgroundColor: tiendaAbierta ? "#ecfdf5" : "#fef2f2",
                  borderColor: tiendaAbierta ? "#a7f3d0" : "#fecaca",
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "800",
                    color: tiendaAbierta ? "#065f46" : "#991b1b",
                  }}
                >
                  {tiendaAbierta ? "🟢 Local ABIERTO (Recibiendo pedidos)" : "🔴 Local CERRADO"}
                </Text>
                <Text style={{ fontSize: 11, color: "#4b5563", marginTop: 2 }}>
                  {tiendaAbierta
                    ? "Tus productos están activos en el catálogo."
                    : "Tus productos salen en gris para evitar pedidos en falso."}
                </Text>
              </View>
              <Switch
                value={tiendaAbierta}
                onValueChange={toggleTiendaAbierta}
                trackColor={{ false: "#fca5a5", true: "#6ee7b7" }}
                thumbColor={tiendaAbierta ? "#059669" : "#dc2626"}
              />
            </View>

            <Text style={styles.infoText}>Negocio: {perfil.nombreTienda || "-"}</Text>
            <Text style={styles.infoText}>Rubro: {perfil.categoriaTienda || "-"}</Text>

            <View style={{ marginTop: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 4 }}>
                <MapPin color="#059669" size={14} />
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#374151" }}>
                  Punto de referencia (Para clientes y choferes):
                </Text>
              </View>
              <TextInput
                value={referenciaEdit}
                onChangeText={setReferenciaEdit}
                placeholder="Ej: Frente al paradero de CP3 o a media cuadra del mercado"
                style={[styles.input, { marginBottom: 6 }]}
              />
              <Pressable
                onPress={guardarReferenciaTienda}
                disabled={guardandoRef}
                style={[styles.planBtn, { marginTop: 0, backgroundColor: "#111827" }]}
              >
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>
                  {guardandoRef ? "Guardando..." : "Guardar Punto de Referencia"}
                </Text>
              </Pressable>
            </View>

            <Text style={[styles.membershipText, { marginTop: 12 }]}>
              Membresía ({perfil.plan ? perfil.plan.toUpperCase() : "PLATA"}): {diasRestantes} días restantes
            </Text>
          </View>
        )}

        {(perfil?.rol === "chofer" || perfil?.rol === "tienda") && (
          <View style={styles.infoCard}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
              <Crown color="#d97706" size={18} />
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                Planes y Rangos (30 días gratis)
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: "#6b7280", marginBottom: 12 }}>
              Suscripción opcional por uso tecnológico de la app. Al vencer, tu cuenta entra en Modo Pausado sin perder tus datos.
            </Text>
            {PLANES_MEMBRESIA.map((item) => (
              <View key={item.id} style={styles.planCard}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ fontSize: 15, fontWeight: "800", color: "#111827" }}>{item.nombre}</Text>
                  <Text style={{ fontSize: 16, fontWeight: "800", color: "#059669" }}>
                    S/ {item.precio}.00
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: "#374151", marginTop: 4 }}>
                  {perfil?.rol === "chofer" ? item.beneficioChofer : item.beneficioTienda}
                </Text>
                <Pressable onPress={() => setPlanSeleccionado(item)} style={styles.planBtn}>
                  <Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>
                    Elegir {item.nombre} ({item.dias} días)
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <Pressable style={styles.logoutBtn} onPress={cerrarSesion}>
          <Text style={styles.logoutText}>Cerrar Sesión</Text>
        </Pressable>
      </ScrollView>

      {/* Modal Verificación de Titularidad y Seguridad del Viaje */}
      <Modal
        visible={modalPostularChofer}
        transparent
        animationType="slide"
        onRequestClose={() => setModalPostularChofer(false)}
      >
        <View style={styles.overlay}>
          <ScrollView style={styles.payModalCard} contentContainerStyle={{ paddingBottom: 24 }}>
            <Text style={{ fontSize: 19, fontWeight: "900", color: "#111827" }}>
              Verificación de Titularidad
            </Text>
            <Text style={{ fontSize: 12, color: "#4b5563", marginTop: 4, marginBottom: 12, lineHeight: 17 }}>
              Para seguridad de los pasajeros de Tambogrande y CP3, confirmamos que eres el titular del documento y de la unidad. Tu DNI es estrictamente confidencial y nunca se publica.
            </Text>

            <TextInput
              value={dniChofer}
              onChangeText={setDniChofer}
              placeholder="Nro de DNI del titular (8 dígitos) *"
              keyboardType="numeric"
              maxLength={8}
              style={styles.input}
            />
            <TextInput
              value={placaChofer}
              onChangeText={setPlacaChofer}
              placeholder="Placa del vehículo (Ej: 1234-AB) *"
              autoCapitalize="characters"
              style={styles.input}
            />
            <TextInput
              value={modeloChofer}
              onChangeText={setModeloChofer}
              placeholder="Marca / Modelo (Ej: Bajaj Torito) *"
              style={styles.input}
            />
            <TextInput
              value={colorChofer}
              onChangeText={setColorChofer}
              placeholder="Color del vehículo (Ej: Azul / Rojo)"
              style={styles.input}
            />

            <Pressable
              onPress={() => elegirImagen(setFotoDniUri, [4, 3])}
              style={styles.uploadVoucherBtn}
            >
              <ShieldCheck color="#059669" size={18} />
              <Text style={{ color: "#059669", fontWeight: "800", fontSize: 12 }}>
                {fotoDniUri ? "✓ Foto de DNI adjuntada (Cambiar)" : "1. Foto de DNI para validar titularidad *"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => elegirImagen(setFotoPlacaUri, [4, 3])}
              style={styles.uploadVoucherBtn}
            >
              <Camera color="#059669" size={18} />
              <Text style={{ color: "#059669", fontWeight: "800", fontSize: 12 }}>
                {fotoPlacaUri
                  ? "✓ Foto del vehículo con placa lista (Cambiar)"
                  : "2. Foto del vehículo con placa visible *"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setAceptaDeclaracionChofer((v) => !v)}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 10 }}
            >
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  borderWidth: 2,
                  borderColor: aceptaDeclaracionChofer ? "#059669" : "#d1d5db",
                  backgroundColor: aceptaDeclaracionChofer ? "#059669" : "#fff",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                {aceptaDeclaracionChofer && <CheckCircle color="#fff" size={14} />}
              </View>
              <Text style={{ flex: 1, fontSize: 11, color: "#374151" }}>
                Declaro ser conductor independiente y autorizo la validación de mis documentos únicamente para seguridad del viaje.
              </Text>
            </Pressable>

            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <Pressable
                onPress={() => setModalPostularChofer(false)}
                style={[styles.modalActionBtn, { backgroundColor: "#f3f4f6" }]}
              >
                <Text style={{ fontWeight: "700", color: "#4b5563" }}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={enviarPostulacionChofer}
                disabled={enviandoPostulacion}
                style={[styles.modalActionBtn, { backgroundColor: "#059669" }]}
              >
                <Text style={{ fontWeight: "800", color: "#fff" }}>
                  {enviandoPostulacion ? "Subiendo..." : "Enviar verificación"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Abrir Tienda */}
      <Modal
        visible={modalAbrirTienda}
        transparent
        animationType="slide"
        onRequestClose={() => setModalAbrirTienda(false)}
      >
        <View style={styles.overlay}>
          <ScrollView style={styles.payModalCard} contentContainerStyle={{ paddingBottom: 24 }}>
            <Text style={{ fontSize: 19, fontWeight: "900", color: "#111827" }}>
              Abrir mi Tienda (30 días gratis)
            </Text>
            <Text style={{ fontSize: 12, color: "#6b7280", marginTop: 2, marginBottom: 12 }}>
              Publica tus productos y recibe pedidos ordenados con DNI y caserío.
            </Text>

            <TextInput
              value={nombreNegocioNuevo}
              onChangeText={setNombreNegocioNuevo}
              placeholder="Nombre de tu negocio (Ej: Pollería El Sabor) *"
              style={styles.input}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#374151", marginBottom: 6 }}>
              Rubro del negocio:
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              {["Pollerías", "Bodegas", "Ferreterías", "Carnicerías", "Farmacias"].map((r) => (
                <Pressable
                  key={r}
                  onPress={() => setRubroNegocioNuevo(r)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 10,
                    marginRight: 6,
                    backgroundColor: rubroNegocioNuevo === r ? "#059669" : "#f3f4f6",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      color: rubroNegocioNuevo === r ? "#fff" : "#374151",
                    }}
                  >
                    {r}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <TextInput
              value={referenciaNegocioNueva}
              onChangeText={setReferenciaNegocioNueva}
              placeholder="Punto de referencia (Ej: Frente al paradero CP3)"
              style={styles.input}
            />

            <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
              <Pressable
                onPress={() => setModalAbrirTienda(false)}
                style={[styles.modalActionBtn, { backgroundColor: "#f3f4f6" }]}
              >
                <Text style={{ fontWeight: "700", color: "#4b5563" }}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={activarNuevaTienda}
                disabled={enviandoPostulacion}
                style={[styles.modalActionBtn, { backgroundColor: "#059669" }]}
              >
                <Text style={{ fontWeight: "800", color: "#fff" }}>
                  {enviandoPostulacion ? "Activando..." : "Activar Tienda Gratis"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Enviar Pago Yape */}
      <Modal
        visible={!!planSeleccionado}
        transparent
        animationType="fade"
        onRequestClose={() => setPlanSeleccionado(null)}
      >
        <View style={styles.overlay}>
          <ScrollView
            style={styles.payModalCard}
            contentContainerStyle={{ paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={{ fontSize: 19, fontWeight: "900", color: "#111827" }}>
              Activar {planSeleccionado?.nombre}
            </Text>
            <Text style={{ fontSize: 14, color: "#059669", fontWeight: "800", marginTop: 2, marginBottom: 12 }}>
              Monto total: S/ {planSeleccionado?.precio}.00 ({planSeleccionado?.dias} días)
            </Text>

            <View style={styles.pasoBoxYape}>
              <Text style={{ fontSize: 12, fontWeight: "900", color: "#6b21a8", marginBottom: 8 }}>
                PASO 1: Yapea S/ {planSeleccionado?.precio}.00 a esta cuenta oficial
              </Text>

              {configPagos?.qrUrl ? (
                <Image
                  source={{ uri: configPagos.qrUrl }}
                  style={{ width: 165, height: 165, borderRadius: 12, alignSelf: "center", backgroundColor: "#fff" }}
                  resizeMode="contain"
                />
              ) : (
                <View style={{ padding: 16, backgroundColor: "#fff", borderRadius: 10, alignItems: "center" }}>
                  <QrCode color="#6b21a8" size={32} />
                  <Text style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>
                    QR Oficial TamboRuta
                  </Text>
                </View>
              )}

              <View style={{ alignItems: "center", marginTop: 10 }}>
                <Text style={{ fontSize: 16, fontWeight: "900", color: "#111827" }}>
                  📱 Yape: {configPagos?.numeroYape || "Configurando número..."}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: "700", color: "#4b5563", marginTop: 2 }}>
                  👤 Titular: {configPagos?.titularYape || "Administrador TamboRuta"}
                </Text>
              </View>
            </View>

            <Text style={{ fontSize: 13, fontWeight: "800", color: "#111827", marginBottom: 6 }}>
              PASO 2: Confirma tu pago aquí abajo
            </Text>

            <View style={styles.avisoYapeBox}>
              <Text style={{ fontSize: 11, color: "#92400e", fontWeight: "700" }}>
                ⚠️ Escribe tu Nombre en el mensaje de Yape y adjunta la captura de tu comprobante:
              </Text>
            </View>

            <TextInput
              value={titularYape}
              onChangeText={setTitularYape}
              placeholder="Tu nombre (Titular que envió el Yape)"
              style={styles.input}
            />
            <TextInput
              value={codigoOperacion}
              onChangeText={setCodigoOperacion}
              placeholder="Últimos 3 dígitos de operación (Ej: 482)"
              keyboardType="numeric"
              style={styles.input}
            />

            <Pressable
              onPress={() => elegirImagen(setVoucherUri, [4, 3])}
              style={styles.uploadVoucherBtn}
            >
              <Camera color="#059669" size={18} />
              <Text style={{ color: "#059669", fontWeight: "700", fontSize: 13 }}>
                {voucherUri ? "✓ Captura de voucher lista (Cambiar)" : "Subir captura de tu voucher"}
              </Text>
            </Pressable>

            {voucherUri && (
              <Image
                source={{ uri: voucherUri }}
                style={{ width: "100%", height: 115, borderRadius: 10, marginBottom: 10 }}
                resizeMode="cover"
              />
            )}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <Pressable
                onPress={() => setPlanSeleccionado(null)}
                style={[styles.modalActionBtn, { backgroundColor: "#f3f4f6" }]}
              >
                <Text style={{ fontWeight: "700", color: "#4b5563" }}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={enviarComprobanteMembresia}
                disabled={enviandoPago}
                style={[styles.modalActionBtn, { backgroundColor: "#059669" }]}
              >
                <Text style={{ fontWeight: "700", color: "#fff" }}>
                  {enviandoPago ? "Verificando IA..." : "Enviar comprobante"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Panel Super Admin / Ayudantes */}
      <Modal visible={adminVisible} animationType="slide">
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {esSuperAdmin ? "Panel Super Admin 👑" : "Panel Moderador 🛡️"}
            </Text>
            <Pressable onPress={() => setAdminVisible(false)}>
              <Text style={styles.closeText}>Cerrar</Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.adminTabsRow}
            contentContainerStyle={{ gap: 6, paddingRight: 16 }}
          >
            <Pressable
              onPress={() => setTabAdmin("despacho")}
              style={[styles.adminTab, tabAdmin === "despacho" && { backgroundColor: "#16a34a" }]}
            >
              <Phone color={tabAdmin === "despacho" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "despacho" && styles.adminTabTextActive]}>
                Despacho ({solicitudesAbiertas.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTabAdmin("membresias")}
              style={[styles.adminTab, tabAdmin === "membresias" && styles.adminTabActive]}
            >
              <CreditCard color={tabAdmin === "membresias" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "membresias" && styles.adminTabTextActive]}>
                Pagos ({solicitudesMembresia.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTabAdmin("flash")}
              style={[styles.adminTab, tabAdmin === "flash" && styles.adminTabActive]}
            >
              <Zap color={tabAdmin === "flash" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "flash" && styles.adminTabTextActive]}>
                Flash ({solicitudesFlash.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTabAdmin("alertas")}
              style={[styles.adminTab, tabAdmin === "alertas" && { backgroundColor: "#dc2626" }]}
            >
              <AlertTriangle color={tabAdmin === "alertas" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "alertas" && styles.adminTabTextActive]}>
                Alertas ({alertasPendientes.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTabAdmin("usuarios")}
              style={[styles.adminTab, tabAdmin === "usuarios" && styles.adminTabActive]}
            >
              <Users color={tabAdmin === "usuarios" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "usuarios" && styles.adminTabTextActive]}>
                Cuentas ({usuariosTrabajadores.length + choferesPendientes.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTabAdmin("soporte")}
              style={[styles.adminTab, tabAdmin === "soporte" && { backgroundColor: "#0284c7" }]}
            >
              <MessageSquare color={tabAdmin === "soporte" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "soporte" && styles.adminTabTextActive]}>
                Soporte ({soportePendiente.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTabAdmin("metricas")}
              style={[styles.adminTab, tabAdmin === "metricas" && { backgroundColor: "#0d9488" }]}
            >
              <BarChart3 color={tabAdmin === "metricas" ? "#fff" : "#374151"} size={13} />
              <Text style={[styles.adminTabText, tabAdmin === "metricas" && styles.adminTabTextActive]}>
                Métricas
              </Text>
            </Pressable>

            {esSuperAdmin && (
              <Pressable
                onPress={() => setTabAdmin("qr")}
                style={[styles.adminTab, tabAdmin === "qr" && styles.adminTabActive]}
              >
                <QrCode color={tabAdmin === "qr" ? "#fff" : "#374151"} size={13} />
                <Text style={[styles.adminTabText, tabAdmin === "qr" && styles.adminTabTextActive]}>
                  Mi QR
                </Text>
              </Pressable>
            )}
          </ScrollView>

          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
            {tabAdmin === "despacho" && (
              <>
                <View style={styles.adminCard}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.adminName}>Despacho Puente WhatsApp / Llamada</Text>
                      <Text style={styles.adminSub}>
                        {despachoHabilitado
                          ? "Activo para el arranque en CP3. Apágalo cuando la app camine sola."
                          : "Pausado. Ya no se usa el puente manual."}
                      </Text>
                    </View>
                    <Switch value={despachoHabilitado} onValueChange={toggleDespachoTemporal} />
                  </View>
                </View>

                {despachoHabilitado && (
                  <>
                    <View style={styles.adminCard}>
                      <Text style={[styles.adminName, { marginBottom: 8 }]}>
                        Choferes aliados de CP3
                      </Text>
                      <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
                        <TextInput
                          value={nuevoChoferNombre}
                          onChangeText={setNuevoChoferNombre}
                          placeholder="Nombre (Ej: Primo Juan)"
                          style={[styles.input, { flex: 1, marginBottom: 0 }]}
                        />
                        <TextInput
                          value={nuevoChoferTel}
                          onChangeText={setNuevoChoferTel}
                          placeholder="Celular (9XXXXXXXX)"
                          keyboardType="phone-pad"
                          style={[styles.input, { flex: 1, marginBottom: 0 }]}
                        />
                      </View>
                      <Pressable
                        onPress={agregarChoferAliado}
                        style={[styles.activateBtn, { marginBottom: 10 }]}
                      >
                        <Text style={styles.activateBtnText}>+ Guardar chofer aliado</Text>
                      </Pressable>

                      {choferesAliados.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                          {choferesAliados.map((ch) => {
                            const sel = ch.id === choferSelId;
                            return (
                              <View
                                key={ch.id}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                  backgroundColor: sel ? "#ecfdf5" : "#f9fafb",
                                  borderWidth: 1,
                                  borderColor: sel ? "#059669" : "#d1d5db",
                                  borderRadius: 10,
                                  paddingHorizontal: 10,
                                  paddingVertical: 6,
                                  marginRight: 8,
                                }}
                              >
                                <Pressable onPress={() => setChoferSelId(ch.id)}>
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: "800",
                                      color: sel ? "#065f46" : "#374151",
                                    }}
                                  >
                                    {sel ? "● " : ""}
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

                    <Text style={{ fontSize: 15, fontWeight: "800", color: "#111827", marginBottom: 10 }}>
                      Solicitudes abiertas ({solicitudesAbiertas.length})
                    </Text>

                    {solicitudesAbiertas.length === 0 ? (
                      <Text style={styles.emptyAdmin}>No hay solicitudes abiertas ahora.</Text>
                    ) : (
                      solicitudesAbiertas.map((sol) => {
                        const monto = sol.precio ?? sol.precioOferta ?? 0;
                        return (
                          <View key={sol.id} style={styles.adminCard}>
                            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                              <Text style={styles.adminName}>
                                {sol.caserio || "CP3"} → {sol.destino}
                              </Text>
                              <Text style={{ fontSize: 17, fontWeight: "900", color: "#059669" }}>
                                S/ {monto}
                              </Text>
                            </View>
                            <Text style={styles.adminSub}>
                              Cliente: {sol.clienteNombre || "Pasajero"}
                              {sol.clienteTelefono ? ` · Cel: ${sol.clienteTelefono}` : ""}
                            </Text>
                            {sol.referencia ? (
                              <Text style={styles.adminSub}>Ref: {sol.referencia}</Text>
                            ) : null}

                            <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                              <Pressable
                                onPress={() => despacharWhatsApp(sol)}
                                style={[
                                  styles.activateBtn,
                                  {
                                    flex: 1,
                                    backgroundColor: "#16a34a",
                                    flexDirection: "row",
                                    justifyContent: "center",
                                    gap: 5,
                                  },
                                ]}
                              >
                                <Send color="#fff" size={14} />
                                <Text style={styles.activateBtnText}>WhatsApp Chofer</Text>
                              </Pressable>
                              <Pressable
                                onPress={() => llamarChofer(sol)}
                                style={[
                                  styles.activateBtn,
                                  {
                                    flex: 1,
                                    backgroundColor: "#0284c7",
                                    flexDirection: "row",
                                    justifyContent: "center",
                                    gap: 5,
                                  },
                                ]}
                              >
                                <Phone color="#fff" size={14} />
                                <Text style={styles.activateBtnText}>Llamar Chofer</Text>
                              </Pressable>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </>
                )}
              </>
            )}

            {tabAdmin === "metricas" && (
              <>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <Text style={{ fontSize: 16, fontWeight: "900", color: "#111827" }}>
                    Tráfico Real Hoy ({getFechaPeruHoy()})
                  </Text>
                  <Pressable
                    onPress={actualizarMetricaManual}
                    disabled={cargandoMetrica}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      backgroundColor: "#0d9488",
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 10,
                    }}
                  >
                    <RefreshCw color="#fff" size={13} />
                    <Text style={{ color: "#fff", fontWeight: "800", fontSize: 11 }}>
                      {cargandoMetrica ? "Leyendo..." : "Actualizar (1 lect.)"}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.adminCard}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: "#059669" }}>
                    👀 VISITAS POR SESIÓN HOY
                  </Text>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10 }}>
                    <View>
                      <Text style={{ fontSize: 22, fontWeight: "900", color: "#111827" }}>
                        {Number(metricasHoy.visita_sesion_invitado || 0)}
                      </Text>
                      <Text style={{ fontSize: 12, color: "#6b7280" }}>Invitados</Text>
                    </View>
                    <View>
                      <Text style={{ fontSize: 22, fontWeight: "900", color: "#059669" }}>
                        {Number(metricasHoy.visita_sesion_registrado || 0)}
                      </Text>
                      <Text style={{ fontSize: 12, color: "#6b7280" }}>Registrados</Text>
                    </View>
                    <View>
                      <Text style={{ fontSize: 22, fontWeight: "900", color: "#0284c7" }}>
                        {choferesEnLineaReales.length}
                      </Text>
                      <Text style={{ fontSize: 12, color: "#6b7280" }}>Choferes en línea</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.adminCard}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: "#0284c7", marginBottom: 6 }}>
                    🧩 INGRESOS REALES POR ROL HOY
                  </Text>
                  <Text style={styles.adminSub}>
                    • Invitados: <Text style={{ fontWeight: "800" }}>{rolesContados.invitado}</Text> · Clientes:{" "}
                    <Text style={{ fontWeight: "800" }}>{rolesContados.cliente}</Text>
                  </Text>
                  <Text style={styles.adminSub}>
                    • Choferes: <Text style={{ fontWeight: "800" }}>{rolesContados.chofer}</Text> · Tiendas/Vendedores:{" "}
                    <Text style={{ fontWeight: "800" }}>{rolesContados.vendedor}</Text>
                  </Text>
                </View>

                <View style={styles.adminCard}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: "#0d9488", marginBottom: 6 }}>
                    🕒 CRONOGRAMA POR HORAS HOY
                  </Text>
                  {horasActivas.length === 0 ? (
                    <Text style={styles.adminSub}>Sin visitas registradas por hora aún hoy.</Text>
                  ) : (
                    horasActivas.map((h) => (
                      <Text key={h.hora} style={styles.adminSub}>
                        • {h.hora}: <Text style={{ fontWeight: "800" }}>{h.cant}</Text>{" "}
                        {h.cant === 1 ? "ingreso" : "ingresos"}
                      </Text>
                    ))
                  )}
                </View>
              </>
            )}

            {tabAdmin === "alertas" && (
              <>
                <Text style={{ fontSize: 15, fontWeight: "900", color: "#111827", marginBottom: 4 }}>
                  Alertas de Cancelaciones (más de 3) y Reportes ({alertasReportes.length})
                </Text>
                <Text style={{ fontSize: 12, color: "#6b7280", marginBottom: 12 }}>
                  Aquí llegan automáticamente cuando un usuario supera 3 cancelaciones o envía un reporte.
                </Text>

                {alertasReportes.length === 0 ? (
                  <Text style={styles.emptyAdmin}>No hay alertas ni reportes registrados.</Text>
                ) : (
                  alertasReportes.map((rep) => {
                    const esReincidencia = rep.tipo === "cancelaciones_reiteradas";
                    const estaResuelto = rep.estado === "resuelto";
                    return (
                      <View
                        key={rep.id}
                        style={[
                          styles.adminCard,
                          {
                            borderColor: estaResuelto
                              ? "#e5e7eb"
                              : esReincidencia
                                ? "#dc2626"
                                : "#f59e0b",
                            borderWidth: 1.5,
                            opacity: estaResuelto ? 0.72 : 1,
                          },
                        ]}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "900",
                              color: esReincidencia ? "#dc2626" : "#b45309",
                            }}
                          >
                            {esReincidencia
                              ? `⚠️ REINCIDENCIA (${rep.cancelacionesAcumuladas || "más de 3"} CANCELACIONES)`
                              : "🚨 REPORTE DE VIAJE"}
                          </Text>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "800",
                              color: estaResuelto ? "#059669" : "#dc2626",
                            }}
                          >
                            {estaResuelto ? "RESUELTO" : "PENDIENTE"}
                          </Text>
                        </View>

                        <Text style={[styles.adminName, { marginTop: 4 }]}>
                          Usuario: {rep.acusadoNombre || rep.reportanteNombre || "Usuario"}
                        </Text>
                        <Text style={styles.adminSub}>{rep.motivo}</Text>

                        {!estaResuelto && (
                          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                            <Pressable
                              onPress={() => resolverReporteAdmin(rep.id)}
                              style={[styles.activateBtn, { flex: 1 }]}
                            >
                              <Text style={styles.activateBtnText}>✓ Marcar resuelto</Text>
                            </Pressable>
                            {rep.acusadoUid && rep.acusadoUid !== "desconocido" && (
                              <Pressable
                                onPress={() => suspenderUsuario24hAdmin(rep)}
                                style={[
                                  styles.rejectBtn,
                                  {
                                    flex: 1,
                                    flexDirection: "row",
                                    justifyContent: "center",
                                    alignItems: "center",
                                    gap: 4,
                                  },
                                ]}
                              >
                                <Ban color="#dc2626" size={14} />
                                <Text style={styles.rejectBtnText}>Suspender 24h</Text>
                              </Pressable>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
              </>
            )}

            {tabAdmin === "soporte" && (
              <>
                <Text style={{ fontSize: 15, fontWeight: "900", color: "#111827", marginBottom: 4 }}>
                  Consultas de la Guía ({mensajesSoporte.filter((m) => !m.eliminado).length})
                </Text>
                <Text style={{ fontSize: 12, color: "#6b7280", marginBottom: 12 }}>
                  Mensajes enviados por usuarios desde la sección Guía de la app.
                </Text>

                {mensajesSoporte.filter((m) => !m.eliminado).length === 0 ? (
                  <Text style={styles.emptyAdmin}>No hay consultas de soporte.</Text>
                ) : (
                  mensajesSoporte
                    .filter((m) => !m.eliminado)
                    .map((msg) => (
                      <View key={msg.id} style={styles.adminCard}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Text style={styles.adminName}>{msg.nombre || "Usuario"}</Text>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "800",
                              color: msg.atendido ? "#059669" : "#d97706",
                            }}
                          >
                            {msg.atendido ? "RESUELTO" : "PENDIENTE"}
                          </Text>
                        </View>
                        <Text style={styles.adminSub}>{msg.mensaje}</Text>
                        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                          {!msg.atendido && (
                            <Pressable
                              onPress={() => marcarSoporteResueltoAdmin(msg.id)}
                              style={[
                                styles.activateBtn,
                                {
                                  flex: 1,
                                  flexDirection: "row",
                                  justifyContent: "center",
                                  alignItems: "center",
                                  gap: 4,
                                },
                              ]}
                            >
                              <CheckCheck color="#fff" size={14} />
                              <Text style={styles.activateBtnText}>Marcar resuelto</Text>
                            </Pressable>
                          )}
                          <Pressable
                            onPress={() => eliminarSoporteAdmin(msg.id)}
                            style={[
                              styles.rejectBtn,
                              {
                                flex: 1,
                                flexDirection: "row",
                                justifyContent: "center",
                                alignItems: "center",
                                gap: 4,
                              },
                            ]}
                          >
                            <Trash2 color="#dc2626" size={14} />
                            <Text style={styles.rejectBtnText}>Eliminar</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))
                )}
              </>
            )}

            {tabAdmin === "qr" && esSuperAdmin && (
              <View style={styles.adminCard}>
                <Text style={{ fontSize: 17, fontWeight: "800", color: "#111827", marginBottom: 4 }}>
                  Configurar mi QR Yape Oficial
                </Text>
                <Text style={{ fontSize: 12, color: "#6b7280", marginBottom: 14 }}>
                  Solo tú como Super Admin ves esta pestaña. Esta imagen y datos saldrán a todos al pagar.
                </Text>

                <Pressable
                  onPress={() => elegirImagen(setAdminQrUri, [1, 1])}
                  style={styles.qrUploadArea}
                >
                  {adminQrUri ? (
                    <Image
                      source={{ uri: adminQrUri }}
                      style={{ width: 170, height: 170, borderRadius: 12 }}
                      resizeMode="contain"
                    />
                  ) : (
                    <View style={{ alignItems: "center", paddingVertical: 20 }}>
                      <QrCode color="#059669" size={40} />
                      <Text style={{ color: "#059669", fontWeight: "800", marginTop: 8 }}>
                        Toca para subir la foto de tu QR Yape
                      </Text>
                    </View>
                  )}
                </Pressable>

                <Text style={{ fontSize: 12, fontWeight: "700", color: "#374151", marginBottom: 4 }}>
                  Número de celular Yape:
                </Text>
                <TextInput
                  value={adminNumeroYape}
                  onChangeText={setAdminNumeroYape}
                  placeholder="Ej: 987 654 321"
                  keyboardType="phone-pad"
                  style={styles.input}
                />

                <Text style={{ fontSize: 12, fontWeight: "700", color: "#374151", marginBottom: 4 }}>
                  Nombre completo del titular (Como sale en Yape):
                </Text>
                <TextInput
                  value={adminTitularYape}
                  onChangeText={setAdminTitularYape}
                  placeholder="Ej: Administrador TamboRuta"
                  style={styles.input}
                />

                <Pressable
                  onPress={guardarConfiguracionQrAdmin}
                  disabled={guardandoQr}
                  style={[styles.activateBtn, { marginTop: 8, paddingVertical: 14 }]}
                >
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>
                    {guardandoQr ? "Guardando QR..." : "Guardar Mi QR Yape Oficial"}
                  </Text>
                </Pressable>
              </View>
            )}

            {tabAdmin === "membresias" && (
              <>
                {solicitudesMembresia.length === 0 ? (
                  <Text style={styles.emptyAdmin}>No hay solicitudes pendientes.</Text>
                ) : (
                  solicitudesMembresia.map((sol) => (
                    <View key={sol.id} style={styles.adminCard}>
                      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <Text style={styles.adminName}>
                          {sol.nombre} ({sol.rol})
                        </Text>
                        <Text style={{ fontWeight: "800", color: "#059669", fontSize: 15 }}>
                          S/ {sol.monto}.00
                        </Text>
                      </View>
                      <Text style={styles.adminSub}>
                        Plan: {sol.planNombre} (+{sol.dias} días)
                      </Text>
                      <Text style={styles.adminSub}>
                        Yape: <Text style={{ fontWeight: "800" }}>{sol.titularYape}</Text> · Op: #
                        {sol.codigoOperacion}
                      </Text>

                      {sol.iaAnalisis ? (
                        <View style={styles.iaBox}>
                          <Text style={{ fontSize: 11, fontWeight: "800", color: "#047857" }}>
                            🤖 Lectura IA ({sol.iaAnalisis.confianza}):
                          </Text>
                          <Text style={{ fontSize: 11, color: "#065f46" }}>
                            {sol.iaAnalisis.resumenTexto ||
                              `Titular: ${sol.iaAnalisis.titularDetectado} · Op #${sol.iaAnalisis.operacionDetectada}`}
                          </Text>
                        </View>
                      ) : null}

                      {sol.voucherUrl && sol.voucherUrl.startsWith("http") ? (
                        <Image
                          source={{ uri: sol.voucherUrl }}
                          style={{ width: "100%", height: 180, borderRadius: 10, marginVertical: 8 }}
                          resizeMode="contain"
                        />
                      ) : null}

                      <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                        <Pressable
                          style={[styles.activateBtn, { flex: 2 }]}
                          onPress={() => aprobarSolicitudMembresia(sol)}
                        >
                          <Text style={styles.activateBtnText}>Aprobar y borrar foto</Text>
                        </Pressable>
                        <Pressable
                          style={[styles.rejectBtn, { flex: 1 }]}
                          onPress={() => rechazarSolicitudMembresia(sol)}
                        >
                          <Text style={styles.rejectBtnText}>Rechazar</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}

                <View style={{ marginTop: 22 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 }}>
                    <FileText color="#111827" size={18} />
                    <Text style={{ fontSize: 16, fontWeight: "800", color: "#111827" }}>
                      Pagos verificados este mes ({pagosAprobadosMes.length})
                    </Text>
                  </View>
                  {pagosAprobadosMes.length === 0 ? (
                    <Text style={{ fontSize: 13, color: "#6b7280" }}>
                      Aún no hay pagos aprobados en este mes.
                    </Text>
                  ) : (
                    pagosAprobadosMes.map((pago) => {
                      const uActual = usuariosTrabajadores.find((u) => u.id === pago.uid);
                      const diasQuedan = uActual?.fechaVencimiento
                        ? Math.max(
                            0,
                            Math.ceil((uActual.fechaVencimiento - Date.now()) / (1000 * 60 * 60 * 24))
                          )
                        : 0;
                      return (
                        <View key={pago.id} style={styles.auditRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: "800", color: "#111827" }}>
                              {pago.nombre} · Yape: {pago.titularYape}
                            </Text>
                            <Text style={{ fontSize: 12, color: "#4b5563" }}>
                              Op #{pago.codigoOperacion} · S/ {pago.monto}.00 · {pago.planNombre}
                            </Text>
                            <Text style={{ fontSize: 11, color: "#059669", fontWeight: "700" }}>
                              Le quedan {diasQuedan} días · Voucher eliminado ✓
                            </Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </>
            )}

            {tabAdmin === "flash" && (
              <>
                {solicitudesFlash.length === 0 ? (
                  <Text style={styles.emptyAdmin}>No hay anuncios Flash pendientes.</Text>
                ) : (
                  solicitudesFlash.map((item) => (
                    <View key={item.id} style={styles.adminCard}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Zap color="#d97706" size={16} />
                        <Text style={styles.adminName}>
                          {item.autorNombre || "Comercio"} · Anuncio Flash 24h
                        </Text>
                      </View>
                      <Text style={[styles.adminSub, { fontWeight: "700", color: "#111827" }]}>
                        {item.titulo || item.texto}
                      </Text>
                      {item.titularYape ? (
                        <Text style={styles.adminSub}>
                          Yape: <Text style={{ fontWeight: "800" }}>{item.titularYape}</Text> · Op: #
                          {item.codigoOperacion} · S/ {item.monto || 3}.00
                        </Text>
                      ) : null}
                      {item.voucherUrl && item.voucherUrl.startsWith("http") ? (
                        <Image
                          source={{ uri: item.voucherUrl }}
                          style={{ width: "100%", height: 150, borderRadius: 10, marginVertical: 6 }}
                          resizeMode="contain"
                        />
                      ) : item.imagenUrl ? (
                        <Image
                          source={{ uri: item.imagenUrl }}
                          style={{ width: "100%", height: 140, borderRadius: 10, marginVertical: 6 }}
                          resizeMode="cover"
                        />
                      ) : null}
                      <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                        <Pressable
                          style={[styles.activateBtn, { flex: 2, backgroundColor: "#d97706" }]}
                          onPress={() => aprobarPublicacionFlash(item)}
                        >
                          <Text style={styles.activateBtnText}>Aprobar Flash (24h)</Text>
                        </Pressable>
                        <Pressable
                          style={[styles.rejectBtn, { flex: 1 }]}
                          onPress={() => rechazarPublicacionFlash(item)}
                        >
                          <Text style={styles.rejectBtnText}>Rechazar</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}
              </>
            )}

            {tabAdmin === "usuarios" && (
              <>
                {choferesPendientes.length > 0 && (
                  <View style={{ marginBottom: 16 }}>
                    <Text style={{ fontSize: 15, fontWeight: "900", color: "#b45309", marginBottom: 8 }}>
                      🛡️ Choferes esperando validación de titularidad ({choferesPendientes.length})
                    </Text>
                    {choferesPendientesConDatos.map((ch) => (
                      <View
                        key={ch.id}
                        style={[styles.adminCard, { borderColor: "#f59e0b", borderWidth: 1.5 }]}
                      >
                        <Text style={styles.adminName}>{ch.nombre}</Text>
                        <Text style={styles.adminSub}>
                          DNI: {ch.dniNumero} · Placa: {ch.placa} ({ch.vehiculoModelo})
                        </Text>
                        <View style={{ flexDirection: "row", gap: 8, marginVertical: 8 }}>
                          {ch.fotoDniUrl ? (
                            <Image
                              source={{ uri: ch.fotoDniUrl }}
                              style={{ flex: 1, height: 110, borderRadius: 8 }}
                              resizeMode="cover"
                            />
                          ) : null}
                          {ch.fotoPlacaUrl ? (
                            <Image
                              source={{ uri: ch.fotoPlacaUrl }}
                              style={{ flex: 1, height: 110, borderRadius: 8 }}
                              resizeMode="cover"
                            />
                          ) : null}
                        </View>
                        <Pressable
                          style={styles.activateBtn}
                          onPress={() => aprobarChoferVerificado(ch)}
                        >
                          <Text style={styles.activateBtnText}>
                            ✓ Verificar Titularidad ({DIAS_PRUEBA_GRATIS} días gratis)
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}

                {usuariosTrabajadores.map((u) => {
                  const vencido = !u.fechaVencimiento || u.fechaVencimiento < Date.now();
                  const diasU = u.fechaVencimiento
                    ? Math.max(0, Math.ceil((u.fechaVencimiento - Date.now()) / (1000 * 60 * 60 * 24)))
                    : 0;
                  return (
                    <View key={u.id} style={styles.adminCard}>
                      <Text style={styles.adminName}>
                        {u.nombreTienda || u.nombre || "Sin nombre"} ({u.rol})
                      </Text>
                      <Text style={styles.adminSub}>
                        Estado: {vencido ? "Pausada" : `Activa (${diasU}d)`} · Rango:{" "}
                        {u.plan ? u.plan.toUpperCase() : "PLATA"}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                        <Pressable
                          style={styles.miniPlanBtn}
                          onPress={() => activarManualAdmin(u, "plata", 7)}
                        >
                          <Text style={styles.miniPlanText}>Plata 7d</Text>
                        </Pressable>
                        <Pressable
                          style={styles.miniPlanBtn}
                          onPress={() => activarManualAdmin(u, "plata", 30)}
                        >
                          <Text style={styles.miniPlanText}>Plata 30d</Text>
                        </Pressable>
                        <Pressable
                          style={styles.miniPlanBtn}
                          onPress={() => activarManualAdmin(u, "platino", 30)}
                        >
                          <Text style={styles.miniPlanText}>Platino</Text>
                        </Pressable>
                        <Pressable
                          style={styles.miniPlanBtn}
                          onPress={() => activarManualAdmin(u, "oro", 30)}
                        >
                          <Text style={styles.miniPlanText}>Oro</Text>
                        </Pressable>
                        <Pressable
                          style={[styles.miniPlanBtn, { backgroundColor: "#111827" }]}
                          onPress={() => activarManualAdmin(u, "premium", 30)}
                        >
                          <Text style={styles.miniPlanText}>Premium</Text>
                        </Pressable>
                        {esSuperAdmin && (
                          <Pressable
                            style={[
                              styles.miniPlanBtn,
                              { backgroundColor: u.esAyudante ? "#dc2626" : "#0284c7" },
                            ]}
                            onPress={() => toggleRolAyudante(u)}
                          >
                            <Text style={styles.miniPlanText}>
                              {u.esAyudante ? "Quitar Ayudante" : "Hacer Ayudante"}
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                })}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f9fafb" },
  scrollContent: {
    padding: 20,
    paddingTop: Platform.OS === "web" ? 20 : 64,
    paddingBottom: 110,
  },
  adminFab: {
    position: "absolute",
    top: Platform.OS === "web" ? 16 : 48,
    right: 16,
    zIndex: 20,
    backgroundColor: "#111827",
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
  },
  fabBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    backgroundColor: "#ef4444",
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#fff",
  },
  fabBadgeText: { color: "#fff", fontSize: 10, fontWeight: "900" },
  userCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 20,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    elevation: 2,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#059669",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  avatarText: { color: "#fff", fontSize: 22, fontWeight: "bold" },
  userName: { fontSize: 18, fontWeight: "bold", color: "#111827" },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: "#d1fae5",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: { color: "#065f46", fontWeight: "700", fontSize: 12 },
  infoCard: {
    backgroundColor: "#fff",
    padding: 16,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
    gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: "bold", color: "#111827", marginBottom: 10 },
  infoText: { fontSize: 14, marginBottom: 5, color: "#374151" },
  membershipText: { fontSize: 14, fontWeight: "700", color: "#059669", marginTop: 6 },
  planCard: {
    backgroundColor: "#f9fafb",
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  planBtn: {
    backgroundColor: "#059669",
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 8,
  },
  logoutBtn: {
    padding: 16,
    backgroundColor: "#fee2e2",
    borderRadius: 12,
    alignItems: "center",
  },
  logoutText: { color: "#dc2626", fontWeight: "bold", fontSize: 15 },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 16,
  },
  payModalCard: { backgroundColor: "#fff", borderRadius: 22, padding: 18, maxHeight: "92%" },
  pasoBoxYape: {
    backgroundColor: "#faf5ff",
    borderWidth: 1.5,
    borderColor: "#d8b4fe",
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  avisoYapeBox: {
    backgroundColor: "#fef3c7",
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#fde68a",
  },
  input: {
    backgroundColor: "#f9fafb",
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    fontSize: 14,
  },
  uploadVoucherBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#ecfdf5",
    borderWidth: 1,
    borderColor: "#a7f3d0",
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: 10,
  },
  modalActionBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  modalContainer: {
    flex: 1,
    backgroundColor: "#f9fafb",
    paddingTop: Platform.OS === "web" ? 16 : 48,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  modalTitle: { fontSize: 18, fontWeight: "bold", color: "#111827" },
  closeText: { color: "#dc2626", fontWeight: "bold", fontSize: 15 },
  adminTabsRow: {
    maxHeight: 54,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  adminTab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#f3f4f6",
  },
  adminTabActive: { backgroundColor: "#059669" },
  adminTabText: { fontSize: 11, fontWeight: "800", color: "#374151" },
  adminTabTextActive: { color: "#fff" },
  qrUploadArea: {
    backgroundColor: "#f9fafb",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#059669",
    borderRadius: 14,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  emptyAdmin: { textAlign: "center", color: "#6b7280", marginTop: 24, fontSize: 14 },
  adminCard: {
    backgroundColor: "#fff",
    padding: 14,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  adminName: { fontSize: 15, fontWeight: "bold", color: "#111827" },
  adminSub: { fontSize: 13, color: "#4b5563", marginTop: 4 },
  iaBox: {
    backgroundColor: "#ecfdf5",
    padding: 8,
    borderRadius: 8,
    marginTop: 6,
    borderWidth: 1,
    borderColor: "#a7f3d0",
  },
  auditRow: {
    backgroundColor: "#fff",
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  activateBtn: {
    backgroundColor: "#059669",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  activateBtnText: { color: "#fff", fontWeight: "bold", fontSize: 12 },
  rejectBtn: {
    backgroundColor: "#fee2e2",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  rejectBtnText: { color: "#dc2626", fontWeight: "bold", fontSize: 12 },
  miniPlanBtn: {
    backgroundColor: "#059669",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  miniPlanText: { color: "#fff", fontSize: 11, fontWeight: "700" },
});