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
import {
  collection,
  query,
  onSnapshot,
  addDoc,
  serverTimestamp,
  doc,
  deleteDoc,
  where,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import {
  LayoutGrid,
  X,
  CheckCircle2,
  Briefcase,
  Megaphone,
  Search,
  Camera,
  ShieldAlert,
  MessageCircle,
  Send,
  Trash2,
  Users,
} from '@/components/iconos';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { auth, db } from '@/lib/firebase';
import { subirImagenStorage } from '@/lib/storage';
import { useAuthStore } from '@/store/useAuthStore';
import { esCorreoSuperAdmin, esUsuarioStaff } from '@/lib/admin';
import { useSoundAlerta } from '@/hooks/useSoundAlerta';
import { pedirMotivoYReportar } from '@/lib/reportes';
import { contieneTextoProhibido } from '@/lib/textoMural';
import { compartirPublicacion } from '@/lib/compartir';
import { imagenLigera } from '@/lib/conexion';
import { marcarPasoEmbudo } from '@/lib/embudo';
import {
  CATEGORIA_AL_DIA,
  REACCIONES,
  REGLAS_AL_DIA,
  TEMAS_AL_DIA,
  aprobarTemaAlDia,
  consultaAlDiaPorRevisar,
  consultaMisTemasAlDia,
  agregarComentarioMural,
  borrarComentarioMural,
  estaFijado,
  fijarTemaDeLaSemana,
  ordenarPorMovimiento,
  totalComentarios as contarComentarios,
  infoTema,
  leerMisReacciones,
  ordenarAlDia,
  quitarTemaDeLaSemana,
  reaccionarAlDia,
  rechazarTemaAlDia,
  type TemaAlDia,
  type TipoReaccion,
} from '@/lib/aldia';

type CategoriaMural = 'aldia' | 'chambas' | 'perdidos' | 'avisos';

const MOTIVOS_RECHAZO = [
  'Menciona a una persona',
  'Parece chisme o acusación',
  'No es de interés del pueblo',
];

const PALETA_WHATSAPP = [
  { nombre: '#0284c7', fondo: '#f0f9ff', borde: '#bae6fd' },
  { nombre: '#7c3aed', fondo: '#f5f3ff', borde: '#ddd6fe' },
  { nombre: '#d97706', fondo: '#fffbeb', borde: '#fde68a' },
  { nombre: '#db2777', fondo: '#fdf2f8', borde: '#fbcfe8' },
  { nombre: '#0d9488', fondo: '#f0fdfa', borde: '#99f6e4' },
  { nombre: '#ea580c', fondo: '#fff7ed', borde: '#fed7aa' },
  { nombre: '#4f46e5', fondo: '#eef2ff', borde: '#c7d2fe' },
];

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
      { text: 'Sí, borrar', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

function getColorPorUsuario(uidStr: string) {
  let hash = 0;
  for (let i = 0; i < uidStr.length; i++) {
    hash = uidStr.charCodeAt(i) + ((hash << 5) - hash);
  }
  const idx = Math.abs(hash) % PALETA_WHATSAPP.length;
  return PALETA_WHATSAPP[idx];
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

interface PublicacionMural {
  id: string;
  creadorUid: string;
  creadorNombre: string;
  descripcion: string;
  fotoUrl: string | null;
  categoria: CategoriaMural;
  cuposChamba?: number;
  duracionHoras?: number;
  tipo: 'comunidad';
  estado: 'abierta' | 'cerrada' | 'rechazada' | 'en_revision';
  expiraEn?: number;
  createdAt: any;
  // Solo en Al Día
  tema?: TemaAlDia;
  reacciones?: Partial<Record<TipoReaccion, number>>;
  fijado?: boolean;
  fijadoHasta?: number | null;
  motivoRechazo?: string;
  totalComentarios?: number;
}

interface ComentarioMural {
  id: string;
  autorUid: string;
  autorNombre: string;
  texto: string;
  createdAt: any;
}

export default function MuralScreen() {
  const storeUser = useAuthStore((s: any) => s.user);
  const firebaseUser = useAuthStore((s: any) => s.firebaseUser);
  const uid = String(storeUser?.uid || auth.currentUser?.uid || firebaseUser?.uid || '').trim();
  const emailActual = (
    auth.currentUser?.email ||
    firebaseUser?.email ||
    storeUser?.email ||
    ''
  )
    .trim()
    .toLowerCase();

  const { reproducir } = useSoundAlerta();
  const [perfil, setPerfil] = useState<any>(null);

  const [vista, setVista] = useState<CategoriaMural>('aldia');
  const [todasPublicaciones, setTodasPublicaciones] = useState<PublicacionMural[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalNuevo, setModalNuevo] = useState(false);
  const [categoriaNueva, setCategoriaNueva] = useState<CategoriaMural>('chambas');
  const [duracionDias, setDuracionDias] = useState<1 | 2>(1);
  const [cuposChamba, setCuposChamba] = useState('3');
  const [descNueva, setDescNueva] = useState('');
  const [fotoUri, setFotoUri] = useState<string | null>(null);
  const [subiendoFoto, setSubiendoFoto] = useState(false);

  const [pubComentarios, setPubComentarios] = useState<PublicacionMural | null>(null);
  const [comentarios, setComentarios] = useState<ComentarioMural[]>([]);
  const [nuevoComentario, setNuevoComentario] = useState('');
  const [enviandoComentario, setEnviandoComentario] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const router = useRouter();

  // 🔥 Al Día
  const params = useLocalSearchParams<{ seccion?: string; t?: string }>();
  const [temaNuevo, setTemaNuevo] = useState<TemaAlDia>('novedad');
  const [porRevisar, setPorRevisar] = useState<PublicacionMural[]>([]);
  const [misTemasAlDia, setMisTemasAlDia] = useState<PublicacionMural[]>([]);
  const [misReacciones, setMisReacciones] = useState<Record<string, TipoReaccion>>({});
  const [rechazandoId, setRechazandoId] = useState<string | null>(null);
  const [moderandoId, setModerandoId] = useState<string | null>(null);
  const reaccionandoRef = useRef<string | null>(null);
  const [ordenAlDia, setOrdenAlDia] = useState<'recientes' | 'populares'>('recientes');
  const [verReglasAlDia, setVerReglasAlDia] = useState(false);

  // Modo Mirón: leer es libre; publicar o comentar pide entrar con cuenta
  const pedirCuenta = (accion: string) => {
    mostrarAlerta('Entra con tu cuenta', `Para ${accion} necesitas entrar o crear tu cuenta.`);
    marcarPasoEmbudo('muro');
    router.push('/(auth)/login' as any);
  };

  const esModerador = Boolean(
    storeUser?.esSuperAdmin === true ||
      perfil?.esSuperAdmin === true ||
      perfil?.esAyudante === true ||
      esUsuarioStaff(perfil) ||
      esCorreoSuperAdmin(emailActual, auth.currentUser?.emailVerified ?? firebaseUser?.emailVerified)
  );

  useEffect(() => {
    if (!uid) return;
    const unsub = onSnapshot(doc(db, 'usuarios', uid), (snap) => {
      setPerfil(snap.data() || null);
    });
    return () => unsub();
  }, [uid]);

  // Desde la portada: /(tabs)/mural?seccion=aldia abre directo en Al Día
  useEffect(() => {
    const sec = String(params.seccion || '');
    if (sec === 'aldia' || sec === 'chambas' || sec === 'perdidos' || sec === 'avisos') {
      setVista(sec as CategoriaMural);
    }
  }, [params.seccion, params.t]);

  useEffect(() => {
    leerMisReacciones().then(setMisReacciones);
  }, []);

  // Staff: temas de Al Día esperando revisión
  useEffect(() => {
    if (!esModerador) {
      setPorRevisar([]);
      return;
    }
    const unsub = onSnapshot(
      consultaAlDiaPorRevisar(),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as PublicacionMural[];
        lista.sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0));
        setPorRevisar(lista);
      },
      () => setPorRevisar([])
    );
    return () => unsub();
  }, [esModerador]);

  // Mis temas de Al Día (para ver los que están en revisión o no se publicaron)
  useEffect(() => {
    if (!uid) {
      setMisTemasAlDia([]);
      return;
    }
    const unsub = onSnapshot(
      consultaMisTemasAlDia(uid),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as PublicacionMural[];
        setMisTemasAlDia(lista.filter((p) => p.estado === 'en_revision' || p.estado === 'rechazada'));
      },
      () => setMisTemasAlDia([])
    );
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    let unsub: () => void = () => {};
    let cancelado = false;

    // Solo avisos vigentes (expiraEn > ahora). Requiere el índice compuesto
    // tipo + estado + expiraEn (firestore.indexes.json). Si aún no existe, se usa la
    // consulta anterior y se filtra en el celular para no dejar el Mural vacío.
    const suscribir = (soloVigentes: boolean) => {
      const filtros = [
        where('tipo', '==', 'comunidad'),
        where('estado', '==', 'abierta'),
        ...(soloVigentes ? [where('expiraEn', '>', Date.now())] : []),
      ];
      const q = query(collection(db, 'mural'), ...filtros);
      unsub = onSnapshot(
        q,
        (snap) => {
        const ahora = Date.now();
        const vigentes: PublicacionMural[] = [];

        snap.forEach((d) => {
          const data = d.data() as any;
          const createdMs = data.createdAt?.seconds ? data.createdAt.seconds * 1000 : ahora;
          const limiteMs = data.expiraEn ? data.expiraEn : createdMs + 24 * 60 * 60 * 1000;

          if (ahora <= limiteMs) {
            vigentes.push({
              id: d.id,
              ...data,
              categoria: data.categoria || 'chambas',
            });
          }
        });

        vigentes.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setTodasPublicaciones(vigentes);
        setLoading(false);
      },
        (error: any) => {
          if (soloVigentes && !cancelado && error?.code === 'failed-precondition') {
            suscribir(false);
            return;
          }
          setLoading(false);
        }
      );
    };

    suscribir(true);
    return () => {
      cancelado = true;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!pubComentarios) {
      setComentarios([]);
      return;
    }
    const qCom = query(collection(db, 'mural', pubComentarios.id, 'comentarios'));
    const unsub = onSnapshot(qCom, (snap) => {
      const lista: ComentarioMural[] = [];
      snap.forEach((d) => lista.push({ id: d.id, ...(d.data() as any) }));
      lista.sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0));
      setComentarios(lista);
    });
    return unsub;
  }, [pubComentarios]);

  const filtradasPorSeccion = todasPublicaciones.filter((p) => p.categoria === vista);
  const publicacionesFiltradas =
    vista === CATEGORIA_AL_DIA
      ? ordenAlDia === 'populares'
        ? ordenarPorMovimiento(filtradasPorSeccion)
        : ordenarAlDia(filtradasPorSeccion)
      : filtradasPorSeccion;
  // El límite de "1 aviso activo" no incluye Al Día (esos pasan por revisión)
  const miPublicacionActiva = todasPublicaciones.find(
    (p) =>
      Boolean(uid) && String(p.creadorUid).trim() === uid && p.categoria !== CATEGORIA_AL_DIA
  );
  const miTemaEnRevision = misTemasAlDia.find((p) => p.estado === 'en_revision');
  const temasFijados = todasPublicaciones.filter((p) => estaFijado(p));
  const enAlDia = vista === CATEGORIA_AL_DIA;
  const nombreRevisor = perfil?.nombre || storeUser?.nombre || 'Staff';

  const subirFotoDesdeGaleria = async () => {
    try {
      let uriSeleccionada: string | null = null;

      if (Platform.OS === 'web') {
        uriSeleccionada = await seleccionarArchivoWeb();
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [4, 3],
          quality: 0.4,
        });
        if (!result.canceled && result.assets[0]?.uri) {
          uriSeleccionada = result.assets[0].uri;
        }
      }

      if (!uriSeleccionada) return;

      setSubiendoFoto(true);
      const url = await subirImagenStorage(
        uriSeleccionada,
        `mural/${uid || 'anon'}/${Date.now()}.jpg`
      );
      setFotoUri(url);
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo subir la imagen.');
    } finally {
      setSubiendoFoto(false);
    }
  };

  const publicarEnMural = async () => {
    if (publicando) return; // evita avisos duplicados por doble toque o internet lento
    if (!uid) {
      setModalNuevo(false);
      pedirCuenta('publicar en el Mural');
      return;
    }

    const esAlDia = categoriaNueva === CATEGORIA_AL_DIA;

    if (esAlDia && miTemaEnRevision) {
      mostrarAlerta(
        'Ya tienes un tema en revisión',
        'Espera a que el equipo revise tu tema anterior antes de enviar otro.'
      );
      return;
    }

    if (!esAlDia && miPublicacionActiva) {
      mostrarAlerta(
        'Ya tienes un aviso activo',
        'Solo puedes mantener 1 aviso activo a la vez. Marca el anterior como "Ya lo resolví" si deseas publicar otro.'
      );
      return;
    }

    if (!descNueva.trim()) {
      mostrarAlerta('Faltan datos', 'Escribe el detalle de tu aviso.');
      return;
    }

    const checkTexto = contieneTextoProhibido(descNueva);
    if (!checkTexto.valido) {
      mostrarAlerta('Aviso Bloqueado por Seguridad', checkTexto.razon);
      return;
    }

    const horas = duracionDias * 24;
    const numCupos = categoriaNueva === 'chambas' ? Math.max(1, Number(cuposChamba) || 1) : null;

    setPublicando(true);
    try {
      const nombreCreador = perfil?.nombreTienda || perfil?.nombre || storeUser?.nombre || 'Vecino';
      marcarPasoEmbudo('accion');
      const escritura = addDoc(collection(db, 'mural'), {
        tipo: 'comunidad',
        categoria: categoriaNueva,
        creadorUid: uid,
        creadorNombre: nombreCreador,
        descripcion: descNueva.trim(),
        fotoUrl: fotoUri || null,
        cuposChamba: numCupos,
        duracionHoras: horas,
        // Al Día pasa primero por revisión del staff (su tiempo cuenta desde que se aprueba)
        estado: esAlDia ? 'en_revision' : 'abierta',
        ...(esAlDia ? { tema: temaNuevo } : {}),
        expiraEn: Date.now() + horas * 60 * 60 * 1000,
        createdAt: serverTimestamp(),
      });

      // Con señal lenta no dejamos al vecino esperando: tras 8 s se cierra y Firestore
      // termina de enviarlo cuando vuelva la conexión.
      const resultado = await Promise.race([
        escritura.then(() => 'ok' as const),
        new Promise<'lento'>((resolve) => setTimeout(() => resolve('lento'), 8000)),
      ]);

      setModalNuevo(false);
      setDescNueva('');
      setFotoUri(null);
      setVista(categoriaNueva);

      if (esAlDia) {
        mostrarAlerta(
          resultado === 'ok' ? '¡Enviado! 🔥' : 'Enviando tema',
          resultado === 'ok'
            ? 'El equipo lo revisa antes de publicarlo. Cuando lo aprueben, todo el pueblo lo verá en Al Día.'
            : 'Tu señal está lenta. Tu tema se enviará a revisión apenas mejore la conexión.'
        );
        if (resultado !== 'ok') escritura.catch(() => mostrarAlerta('Error', 'No se pudo enviar tu tema.'));
      } else if (resultado === 'ok') {
        mostrarAlerta(
          'Publicado',
          `Tu aviso ya está visible en el Mural por ${duracionDias === 1 ? '24 horas (1 día)' : '48 horas (2 días)'}.`
        );
      } else {
        mostrarAlerta('Enviando aviso', 'Tu señal está lenta. Tu aviso se publicará apenas mejore la conexión.');
        escritura.catch(() => mostrarAlerta('Error', 'No se pudo publicar tu aviso.'));
      }
    } catch (e: any) {
      mostrarAlerta('Error', e?.message ?? 'No se pudo publicar.');
    } finally {
      setPublicando(false);
    }
  };

  const eliminarPublicacion = (pubId: string, esPorModeracion = false) => {
    confirmarAccion(
      esPorModeracion ? 'Eliminar aviso (Moderación)' : 'Cerrar aviso',
      esPorModeracion
        ? '¿Eliminar esta publicación del Mural por moderación?'
        : '¿Ya resolviste este aviso y deseas borrarlo del mural?',
      async () => {
        try {
          // Borra primero los comentarios (en lotes) y al final el aviso,
          // para no dejar comentarios huérfanos en Firestore.
          const comentariosSnap = await getDocs(collection(db, 'mural', pubId, 'comentarios'));
          const docsComentarios = comentariosSnap.docs;
          for (let i = 0; i < docsComentarios.length; i += 400) {
            const lote = writeBatch(db);
            docsComentarios.slice(i, i + 400).forEach((c) => lote.delete(c.ref));
            await lote.commit();
          }
          await deleteDoc(doc(db, 'mural', pubId));
          if (pubComentarios?.id === pubId) setPubComentarios(null);
        } catch {
          mostrarAlerta('Error', 'No se pudo eliminar.');
        }
      }
    );
  };

  const publicarComentario = async () => {
    if (!uid) {
      pedirCuenta('comentar');
      return;
    }
    if (!pubComentarios || enviandoComentario) return;
    const textoLimpio = nuevoComentario.trim();
    if (!textoLimpio) return;

    const check = contieneTextoProhibido(textoLimpio);
    if (!check.valido) {
      mostrarAlerta('Comentario Bloqueado', check.razon);
      return;
    }

    setEnviandoComentario(true);
    try {
      const autorNombre = perfil?.nombreTienda || perfil?.nombre || storeUser?.nombre || 'Vecino';
      setNuevoComentario('');
      // Comentario + contador 💬 en el mismo lote (las reglas lo exigen)
      await agregarComentarioMural(pubComentarios.id, {
        autorUid: uid,
        autorNombre,
        texto: textoLimpio,
      });
      reproducir('exito');
    } catch {
      mostrarAlerta('Error', 'No se pudo enviar el comentario.');
    } finally {
      setEnviandoComentario(false);
    }
  };

  const eliminarComentario = async (comentarioId: string) => {
    if (!pubComentarios) return;
    try {
      await borrarComentarioMural(pubComentarios.id, comentarioId);
    } catch {
      mostrarAlerta('Error', 'No se pudo borrar el comentario.');
    }
  };

  // 🔥 😂 😮: una por persona, tocar la misma la quita
  const reaccionar = async (item: PublicacionMural, tipo: TipoReaccion) => {
    if (!uid) {
      pedirCuenta('reaccionar');
      return;
    }
    if (reaccionandoRef.current) return;
    reaccionandoRef.current = item.id;
    const previa = misReacciones[item.id] ?? null;
    const aplicar = (valor: TipoReaccion | null) =>
      setMisReacciones((m) => {
        const n = { ...m };
        if (valor) n[item.id] = valor;
        else delete n[item.id];
        return n;
      });
    aplicar(previa === tipo ? null : tipo); // se pinta al instante
    try {
      const quedo = await reaccionarAlDia(item.id, uid, tipo);
      aplicar(quedo);
    } catch {
      aplicar(previa);
      mostrarAlerta('No se pudo reaccionar', 'Revisa tu señal e inténtalo otra vez.');
    } finally {
      reaccionandoRef.current = null;
    }
  };

  // 💬 Compartir: solo avisos publicados (el feed solo trae 'abierta'; se vuelve a comprobar)
  const compartir = async (item: PublicacionMural) => {
    if (item.estado !== 'abierta') return;
    const r = await compartirPublicacion(item);
    if (r === 'error') mostrarAlerta('No se pudo compartir', 'Inténtalo otra vez.');
  };

  const aprobarTema = async (item: PublicacionMural) => {
    if (moderandoId) return;
    setModerandoId(item.id);
    try {
      await aprobarTemaAlDia(item, nombreRevisor);
      setVista(CATEGORIA_AL_DIA);
    } catch {
      mostrarAlerta('Error', 'No se pudo aprobar. Revisa tus permisos o la conexión.');
    } finally {
      setModerandoId(null);
    }
  };

  const rechazarTema = async (item: PublicacionMural, motivo: string) => {
    if (moderandoId) return;
    setModerandoId(item.id);
    try {
      await rechazarTemaAlDia(item.id, nombreRevisor, motivo);
      setRechazandoId(null);
    } catch {
      mostrarAlerta('Error', 'No se pudo rechazar. Revisa tus permisos o la conexión.');
    } finally {
      setModerandoId(null);
    }
  };

  const alternarFijado = async (item: PublicacionMural) => {
    if (moderandoId) return;
    setModerandoId(item.id);
    try {
      if (estaFijado(item)) {
        await quitarTemaDeLaSemana(item.id);
      } else {
        await fijarTemaDeLaSemana(item.id, temasFijados);
        mostrarAlerta('📌 Tema de la semana', 'Quedó fijado arriba de Al Día por 7 días.');
      }
    } catch {
      mostrarAlerta('Error', 'No se pudo cambiar el Tema de la semana.');
    } finally {
      setModerandoId(null);
    }
  };

  const getEtiquetaCategoria = (cat?: CategoriaMural, tema?: string) => {
    if (cat === CATEGORIA_AL_DIA) return `🔥 Al Día · ${infoTema(tema).etiqueta}`;
    if (cat === 'chambas') return '💼 Chamba / Jornal';
    if (cat === 'perdidos') return '🔍 Perdido / Encontrado';
    return '📢 Aviso / Comunicado';
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#f9fafb' }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: Platform.OS === 'web' ? 16 : 54,
          paddingBottom: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 26, fontWeight: '800', color: '#111827' }}>Mural Comunal</Text>
          <Text style={{ fontSize: 13, color: '#6b7280', marginTop: 1 }}>
            Al Día, chambas, perdidos y avisos de Tambogrande y CP3
          </Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
        <View style={styles.avisoSeguridad}>
          <ShieldAlert color="#92400e" size={16} />
          <Text style={{ color: '#92400e', fontSize: 11, fontWeight: '700', flex: 1 }}>
            Espacio seguro y público: sin celulares, enlaces ni insultos. Usa ⚑ para reportar.
          </Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Pressable
            onPress={() => setVista('aldia')}
            style={[styles.tabChip, styles.tabChipAlDia, enAlDia && styles.tabChipAlDiaActivo]}
          >
            <Text style={[styles.tabChipText, { color: enAlDia ? '#fff' : '#9a3412' }]}>
              🔥 Al Día
            </Text>
            {esModerador && porRevisar.length > 0 ? (
              <View style={styles.badgeRevision}>
                <Text style={styles.badgeRevisionTxt}>{porRevisar.length}</Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            onPress={() => setVista('chambas')}
            style={[styles.tabChip, vista === 'chambas' && styles.tabChipActive]}
          >
            <Briefcase color={vista === 'chambas' ? '#fff' : '#374151'} size={14} />
            <Text style={[styles.tabChipText, vista === 'chambas' && { color: '#fff' }]}>
              💼 Trabajo / Jornal
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setVista('perdidos')}
            style={[styles.tabChip, vista === 'perdidos' && styles.tabChipActive]}
          >
            <Search color={vista === 'perdidos' ? '#fff' : '#374151'} size={14} />
            <Text style={[styles.tabChipText, vista === 'perdidos' && { color: '#fff' }]}>
              🔍 Perdidos
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setVista('avisos')}
            style={[styles.tabChip, vista === 'avisos' && styles.tabChipActive]}
          >
            <Megaphone color={vista === 'avisos' ? '#fff' : '#374151'} size={14} />
            <Text style={[styles.tabChipText, vista === 'avisos' && { color: '#fff' }]}>
              📢 Avisos / Comunidad
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
        {enAlDia ? (
          <Pressable
            onPress={() => {
              if (!uid) {
                pedirCuenta('contar lo que pasa en el pueblo');
                return;
              }
              setCategoriaNueva('aldia');
              setModalNuevo(true);
            }}
            style={styles.btnAlDia}
          >
            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>
              🔥 Cuenta lo que pasa hoy
            </Text>
            <Text style={{ color: '#ffedd5', fontWeight: '700', fontSize: 11, marginTop: 2 }}>
              Gratis · lo revisa el equipo antes de publicarse
            </Text>
          </Pressable>
        ) : miPublicacionActiva ? (
          <View style={styles.limiteActivoCard}>
            <CheckCircle2 color="#059669" size={18} />
            <Text style={{ color: '#065f46', fontSize: 12, fontWeight: '700', flex: 1 }}>
              Ya tienes tu publicación activa (1 por persona). Bórrala con "Ya lo resolví" si
              deseas subir otra.
            </Text>
          </View>
        ) : (
          <Pressable
            onPress={() => {
              if (!uid) {
                pedirCuenta('publicar un aviso');
                return;
              }
              setCategoriaNueva(vista);
              setModalNuevo(true);
            }}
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
            <LayoutGrid color="#fff" size={18} />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
              Publicar en el Mural (Gratis · 1 o 2 días)
            </Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={publicacionesFiltradas}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 110 }}
        ListHeaderComponent={
          enAlDia ? (
            <View>
              {/* Reglas plegables: completas si no hay temas o si el vecino las abre */}
              <Pressable
                onPress={() => setVerReglasAlDia((v) => !v)}
                style={styles.reglasAlDia}
                accessibilityLabel="Ver reglas de Al Día"
              >
                <Text style={styles.reglasTitulo}>🔥 Lo que pasa hoy en CP3 y Tambo</Text>
                {verReglasAlDia || publicacionesFiltradas.length === 0 ? (
                  <>
                    <Text style={styles.reglasTxt}>✅ {REGLAS_AL_DIA.si}</Text>
                    <Text style={styles.reglasTxt}>🚫 {REGLAS_AL_DIA.no}</Text>
                  </>
                ) : (
                  <Text style={styles.reglasTxt}>
                    🚫 Sin nombres de vecinos ni acusaciones ·{' '}
                    <Text style={{ fontWeight: '900', textDecorationLine: 'underline' }}>Ver reglas</Text>
                  </Text>
                )}
              </Pressable>

              <View style={styles.filaOrden}>
                {(
                  [
                    { id: 'recientes', label: '🆕 Recientes' },
                    { id: 'populares', label: '🔥 Lo más visto' },
                  ] as const
                ).map((o) => (
                  <Pressable
                    key={o.id}
                    onPress={() => setOrdenAlDia(o.id)}
                    style={[styles.chipOrden, ordenAlDia === o.id && styles.chipOrdenActivo]}
                  >
                    <Text
                      style={[styles.chipOrdenTxt, ordenAlDia === o.id && { color: '#fff' }]}
                    >
                      {o.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {/* Staff: cola de revisión */}
              {esModerador && porRevisar.length > 0 && (
                <View style={styles.cajaRevision}>
                  <Text style={styles.cajaRevisionTitulo}>
                    🕵️ Por revisar ({porRevisar.length}) · solo lo ve el equipo
                  </Text>
                  {porRevisar.map((t) => (
                    <View key={t.id} style={styles.itemRevision}>
                      <Text style={styles.itemRevisionMeta}>
                        {infoTema(t.tema).etiqueta} · {t.creadorNombre} ·{' '}
                        {t.duracionHoras && t.duracionHoras > 24 ? '48h' : '24h'}
                      </Text>
                      <Text style={styles.itemRevisionTexto}>{t.descripcion}</Text>
                      {t.fotoUrl ? (
                        <Image
                          source={{ uri: imagenLigera(t.fotoUrl, 600) }}
                          style={{ width: '100%', height: 140, borderRadius: 10, marginTop: 6 }}
                          resizeMode="cover"
                        />
                      ) : null}

                      {rechazandoId === t.id ? (
                        <View style={{ marginTop: 8, gap: 6 }}>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#7f1d1d' }}>
                            ¿Por qué no se publica?
                          </Text>
                          {MOTIVOS_RECHAZO.map((m) => (
                            <Pressable
                              key={m}
                              onPress={() => rechazarTema(t, m)}
                              disabled={moderandoId === t.id}
                              style={styles.btnMotivo}
                            >
                              <Text style={styles.btnMotivoTxt}>{m}</Text>
                            </Pressable>
                          ))}
                          <Pressable onPress={() => setRechazandoId(null)} style={{ padding: 6 }}>
                            <Text style={{ fontSize: 12, color: '#6b7280', fontWeight: '700' }}>
                              Cancelar
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                          <Pressable
                            onPress={() => aprobarTema(t)}
                            disabled={moderandoId === t.id}
                            style={[styles.btnModerar, { backgroundColor: '#059669' }]}
                          >
                            {moderandoId === t.id ? (
                              <ActivityIndicator color="#fff" size="small" />
                            ) : (
                              <Text style={styles.btnModerarTxt}>✅ Publicar</Text>
                            )}
                          </Pressable>
                          <Pressable
                            onPress={() => setRechazandoId(t.id)}
                            disabled={moderandoId === t.id}
                            style={[styles.btnModerar, { backgroundColor: '#dc2626' }]}
                          >
                            <Text style={styles.btnModerarTxt}>❌ No publicar</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              )}

              {/* Mis temas en revisión o que no se publicaron */}
              {misTemasAlDia.map((t) => (
                <View
                  key={t.id}
                  style={[
                    styles.miTemaCaja,
                    t.estado === 'rechazada' && { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
                  ]}
                >
                  <Text
                    style={[
                      styles.miTemaTitulo,
                      t.estado === 'rechazada' && { color: '#991b1b' },
                    ]}
                  >
                    {t.estado === 'en_revision'
                      ? '⏳ Tu tema está en revisión'
                      : `❌ Tu tema no se publicó: ${t.motivoRechazo || 'no cumple las reglas'}`}
                  </Text>
                  <Text style={styles.miTemaTexto} numberOfLines={2}>
                    {t.descripcion}
                  </Text>
                  <Pressable onPress={() => eliminarPublicacion(t.id, false)} hitSlop={6}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#6b7280', marginTop: 4 }}>
                      {t.estado === 'en_revision' ? 'Cancelar envío' : 'Quitar'}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color="#059669" style={{ marginTop: 40 }} />
          ) : (
            <View style={{ alignItems: 'center', marginTop: 40 }}>
              {enAlDia ? (
                <Text style={{ fontSize: 36 }}>🔥</Text>
              ) : (
                <LayoutGrid color="#d1d5db" size={40} />
              )}
              <Text style={{ color: '#9ca3af', marginTop: 12, textAlign: 'center' }}>
                {enAlDia
                  ? 'Todavía no hay temas hoy.\n¿Qué está pasando en tu zona? Cuéntalo tú primero.'
                  : 'No hay avisos comunales en esta sección ahora.'}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const horasRestantes = item.expiraEn
            ? Math.max(1, Math.ceil((item.expiraEn - Date.now()) / (1000 * 60 * 60)))
            : 24;
          const esMio = Boolean(uid && uid === String(item.creadorUid).trim());
          const esTemaAlDia = item.categoria === CATEGORIA_AL_DIA;
          const fijado = esTemaAlDia && estaFijado(item);

          return (
            <View
              style={{
                backgroundColor: fijado ? '#fff7ed' : '#fff',
                borderRadius: 18,
                padding: 16,
                marginBottom: 14,
                borderWidth: fijado ? 2 : 1,
                borderColor: fijado ? '#fb923c' : '#e5e7eb',
                elevation: 1,
              }}
            >
              {fijado && (
                <Text style={styles.fijadoEtiqueta}>📌 TEMA DE LA SEMANA</Text>
              )}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  marginBottom: 10,
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#d1fae5',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontWeight: '800', color: '#059669', fontSize: 16 }}>
                    {item.creadorNombre ? item.creadorNombre.charAt(0).toUpperCase() : 'U'}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: '#111827', fontSize: 15 }}>
                    {item.creadorNombre}
                    <Text style={{ fontWeight: '700', color: '#9ca3af', fontSize: 11 }}>  · 👤 vecino</Text>
                  </Text>
                  <Text style={{ color: '#059669', fontSize: 12, fontWeight: '700' }}>
                    {getEtiquetaCategoria(item.categoria, item.tema)}
                    {fijado ? '' : ` · Quedan ${horasRestantes}h`}
                  </Text>
                </View>

                {!esMio && (
                  <Pressable
                    onPress={() =>
                      pedirMotivoYReportar({
                        tipo: 'aviso_mural',
                        referenciaId: item.id,
                        acusadoUid: item.creadorUid,
                        acusadoNombre: item.creadorNombre,
                        resumen: item.descripcion,
                        reportanteUid: uid || null,
                        reportanteNombre: perfil?.nombre || storeUser?.nombre,
                      })
                    }
                    hitSlop={8}
                    style={{ paddingHorizontal: 6, paddingVertical: 4, marginRight: 4 }}
                  >
                    <Text style={{ fontSize: 11, color: '#9ca3af', fontWeight: '700' }}>⚑ Reportar</Text>
                  </Pressable>
                )}

                {esModerador && !esMio && (
                  <Pressable
                    onPress={() => eliminarPublicacion(item.id, true)}
                    style={{ backgroundColor: '#fee2e2', padding: 7, borderRadius: 8 }}
                  >
                    <Trash2 color="#dc2626" size={16} />
                  </Pressable>
                )}
              </View>

              {item.categoria === 'chambas' && item.cuposChamba ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    backgroundColor: '#ecfdf5',
                    alignSelf: 'flex-start',
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 8,
                    marginBottom: 8,
                  }}
                >
                  <Users color="#059669" size={14} />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#065f46' }}>
                    Se buscan {item.cuposChamba} persona{item.cuposChamba > 1 ? 's' : ''}
                  </Text>
                </View>
              ) : null}

              <Text style={{ color: '#374151', fontSize: 15, lineHeight: 21, marginBottom: 10 }}>
                {item.descripcion}
              </Text>

              {item.fotoUrl ? (
                <Image
                  source={{ uri: imagenLigera(item.fotoUrl, 700) }}
                  style={{ width: '100%', height: 190, borderRadius: 14, marginBottom: 10 }}
                  resizeMode="cover"
                />
              ) : null}

              {(item.categoria === 'perdidos' || item.categoria === 'chambas') && (
                <Text style={styles.avisoAdelanto}>
                  {item.categoria === 'perdidos'
                    ? '🚩 Nunca adelantes dinero para "recuperar" algo perdido. Encuéntrate en un lugar público.'
                    : '🚩 Ningún trabajo serio te cobra por adelantado. No yapees para "asegurar" una chamba.'}
                </Text>
              )}

              {esTemaAlDia && (
                <View style={styles.filaReacciones}>
                  {REACCIONES.map((r) => {
                    const mia = misReacciones[item.id] === r.id;
                    const total = Math.max(0, Number(item.reacciones?.[r.id] || 0));
                    return (
                      <Pressable
                        key={r.id}
                        onPress={() => reaccionar(item, r.id)}
                        style={[styles.btnReaccion, mia && styles.btnReaccionMia]}
                        accessibilityLabel={`Reaccionar ${r.emoji}`}
                      >
                        <Text style={{ fontSize: 18 }}>{r.emoji}</Text>
                        <Text style={[styles.txtReaccion, mia && { color: '#9a3412' }]}>
                          {total > 0 ? total : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                  {esModerador && (
                    <Pressable
                      onPress={() => alternarFijado(item)}
                      disabled={moderandoId === item.id}
                      style={styles.btnFijar}
                    >
                      <Text style={styles.btnFijarTxt}>
                        {fijado ? '📌 Quitar fijado' : '📌 Tema de la semana'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <Pressable
                  onPress={() => setPubComentarios(item)}
                  style={{
                    flexGrow: 1,
                    minWidth: 130,
                    backgroundColor: esMio ? '#f3f4f6' : '#059669',
                    paddingVertical: 12,
                    borderRadius: 12,
                    flexDirection: 'row',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 6,
                    borderWidth: esMio ? 1 : 0,
                    borderColor: '#d1d5db',
                  }}
                >
                  <MessageCircle color={esMio ? '#111827' : '#fff'} size={17} />
                  <Text
                    style={{
                      color: esMio ? '#111827' : '#fff',
                      fontWeight: '800',
                      fontSize: 13,
                    }}
                  >
                    {contarComentarios(item) > 0
                      ? `Comentarios (${contarComentarios(item)})`
                      : 'Comentar'}
                  </Text>
                </Pressable>

                {item.estado === 'abierta' && (
                  <Pressable
                    onPress={() => compartir(item)}
                    style={styles.btnCompartir}
                    accessibilityLabel="Compartir por WhatsApp"
                  >
                    <Text style={styles.btnCompartirTxt}>💬 Compartir</Text>
                  </Pressable>
                )}

                {esMio && (
                  <Pressable
                    onPress={() => eliminarPublicacion(item.id, false)}
                    style={{
                      flexGrow: 1,
                      minWidth: 130,
                      backgroundColor: '#d1fae5',
                      paddingVertical: 12,
                      borderRadius: 12,
                      flexDirection: 'row',
                      justifyContent: 'center',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <CheckCircle2 color="#065f46" size={16} />
                    <Text style={{ color: '#065f46', fontWeight: '800', fontSize: 13 }}>
                      Ya lo resolví
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          );
        }}
      />

      {/* Modal Publicar en el Mural */}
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
                marginBottom: 14,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827' }}>
                Publicar en el Mural
              </Text>
              <Pressable onPress={() => setModalNuevo(false)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <Text style={styles.label}>1. Elige la sección:</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {(
                [
                  { id: 'aldia', label: '🔥 Al Día' },
                  { id: 'chambas', label: '💼 Chamba' },
                  { id: 'perdidos', label: '🔍 Perdido' },
                  { id: 'avisos', label: '📢 Aviso vecinal' },
                ] as const
              ).map((cat) => (
                <Pressable
                  key={cat.id}
                  onPress={() => setCategoriaNueva(cat.id)}
                  style={{
                    flexGrow: 1,
                    flexBasis: '45%',
                    paddingVertical: 10,
                    borderRadius: 10,
                    backgroundColor: categoriaNueva === cat.id ? '#059669' : '#f3f4f6',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: categoriaNueva === cat.id ? '#fff' : '#374151',
                    }}
                  >
                    {cat.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {categoriaNueva === 'aldia' && (
              <>
                <Text style={styles.label}>¿De qué se trata?</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  {TEMAS_AL_DIA.map((t) => (
                    <Pressable
                      key={t.id}
                      onPress={() => setTemaNuevo(t.id)}
                      style={[styles.chipTema, temaNuevo === t.id && styles.chipTemaActivo]}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color: temaNuevo === t.id ? '#fff' : '#9a3412',
                        }}
                      >
                        {t.etiqueta}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.reglasModal}>
                  <Text style={styles.reglasModalTxt}>✅ {REGLAS_AL_DIA.si}</Text>
                  <Text style={styles.reglasModalTxt}>🚫 {REGLAS_AL_DIA.no}</Text>
                  <Text style={[styles.reglasModalTxt, { fontWeight: '800' }]}>
                    🕵️ El equipo lo revisa antes de publicarlo.
                  </Text>
                </View>
              </>
            )}

            <Text style={styles.label}>2. ¿Cuánto tiempo estará visible?</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              {([1, 2] as const).map((dias) => (
                <Pressable
                  key={dias}
                  onPress={() => setDuracionDias(dias)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 10,
                    backgroundColor: duracionDias === dias ? '#111827' : '#f3f4f6',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: duracionDias === dias ? '#fff' : '#374151',
                    }}
                  >
                    {dias === 1 ? '⏱️ 1 día (24 horas)' : '📅 2 días (48 horas)'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {categoriaNueva === 'chambas' && (
              <>
                <Text style={styles.label}>¿Cuántas personas necesitas?</Text>
                <TextInput
                  value={cuposChamba}
                  onChangeText={setCuposChamba}
                  keyboardType="numeric"
                  placeholder="Ej: 4"
                  style={styles.input}
                />
              </>
            )}

            <Text style={styles.label}>
              {categoriaNueva === 'aldia'
                ? 'Cuéntalo (sin nombres de personas ni celulares):'
                : 'Detalle del aviso (sin celulares, coordina aquí):'}
            </Text>
            <TextInput
              value={descNueva}
              onChangeText={setDescNueva}
              placeholder={
                categoriaNueva === 'aldia'
                  ? infoTema(temaNuevo).ejemplo
                  : categoriaNueva === 'chambas'
                  ? 'Ej: Se necesita personal para cosecha de mango mañana en CP3. Pago S/ 45 el día...'
                  : categoriaNueva === 'perdidos'
                    ? 'Ej: Se perdió celular Xiaomi negro con funda azul cerca al paradero de CP3...'
                    : 'Ej: Hoy reunión vecinal a las 7PM en el local comunal...'
              }
              multiline
              style={[styles.input, { minHeight: 85, textAlignVertical: 'top' }]}
            />

            <Text style={styles.label}>Foto real (opcional)</Text>
            <Pressable
              onPress={subirFotoDesdeGaleria}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: '#f9fafb',
                borderRadius: 14,
                padding: 12,
                borderWidth: 1,
                borderColor: '#e5e7eb',
                marginTop: 4,
              }}
            >
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  backgroundColor: fotoUri ? '#d1fae5' : '#f3f4f6',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                {subiendoFoto ? (
                  <ActivityIndicator color="#059669" size={18} />
                ) : fotoUri ? (
                  <CheckCircle2 color="#059669" size={20} />
                ) : (
                  <Camera color="#6b7280" size={20} />
                )}
              </View>
              <Text style={{ flex: 1, color: '#374151', fontSize: 14 }}>
                {subiendoFoto
                  ? 'Subiendo foto...'
                  : fotoUri
                    ? '✓ Foto lista'
                    : 'Toca para adjuntar foto'}
              </Text>
            </Pressable>

            <Pressable
              onPress={publicarEnMural}
              disabled={subiendoFoto || publicando}
              style={{
                backgroundColor: subiendoFoto || publicando ? '#6ee7b7' : '#059669',
                paddingVertical: 15,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 8,
                marginTop: 16,
              }}
            >
              {publicando ? <ActivityIndicator color="#fff" size="small" /> : null}
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                {publicando
                  ? 'Enviando...'
                  : subiendoFoto
                    ? 'Subiendo foto...'
                    : categoriaNueva === 'aldia'
                      ? `Enviar a revisión (${duracionDias === 1 ? '24h' : '48h'})`
                      : `Publicar Aviso (${duracionDias === 1 ? '24h' : '48h'})`}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Comentarios Públicos estilo WhatsApp con colores por vecino */}
      <Modal
        visible={!!pubComentarios}
        transparent
        animationType="slide"
        onRequestClose={() => setPubComentarios(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}
        >
          <View
            style={{
              backgroundColor: '#efeae2',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 18,
              paddingBottom: 22,
              height: '84%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingBottom: 12,
                borderBottomWidth: 1,
                borderBottomColor: '#d6d3d1',
                backgroundColor: '#fff',
                marginHorizontal: -18,
                marginTop: -18,
                paddingHorizontal: 20,
                paddingTop: 18,
                borderTopLeftRadius: 28,
                borderTopRightRadius: 28,
              }}
            >
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: '#111827' }}>
                  Comentarios públicos
                </Text>
                <Text style={{ fontSize: 12, color: '#6b7280' }} numberOfLines={1}>
                  Aviso de {pubComentarios?.creadorNombre}: {pubComentarios?.descripcion}
                </Text>
              </View>
              <Pressable onPress={() => setPubComentarios(null)}>
                <X color="#6b7280" size={24} />
              </Pressable>
            </View>

            <ScrollView style={{ flex: 1, marginVertical: 10 }} showsVerticalScrollIndicator={false}>
              {comentarios.length === 0 ? (
                <View style={{ alignItems: 'center', marginTop: 40 }}>
                  <MessageCircle color="#9ca3af" size={38} />
                  <Text
                    style={{
                      color: '#6b7280',
                      marginTop: 10,
                      textAlign: 'center',
                      fontWeight: '600',
                    }}
                  >
                    Aún no hay comentarios.{'\n'}Sé el primero en responder o consultar aquí.
                  </Text>
                </View>
              ) : (
                comentarios.map((c) => {
                  const esMioComentario = c.autorUid === uid;
                  const esAutorAviso = c.autorUid === pubComentarios?.creadorUid;
                  const puedeBorrar = esMioComentario || esModerador;
                  const paleta = getColorPorUsuario(c.autorUid || c.autorNombre);

                  return (
                    <View
                      key={c.id}
                      style={{
                        alignSelf: esMioComentario ? 'flex-end' : 'flex-start',
                        maxWidth: '86%',
                        backgroundColor: esMioComentario ? '#dcfce7' : paleta.fondo,
                        borderRadius: 16,
                        borderTopRightRadius: esMioComentario ? 4 : 16,
                        borderTopLeftRadius: esMioComentario ? 16 : 4,
                        padding: 12,
                        marginBottom: 8,
                        borderWidth: 1,
                        borderColor: esMioComentario ? '#86efac' : paleta.borde,
                        elevation: 1,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          marginBottom: 3,
                        }}
                      >
                        <Text
                          style={{
                            fontWeight: '800',
                            fontSize: 12,
                            color: esMioComentario ? '#065f46' : paleta.nombre,
                          }}
                        >
                          {esMioComentario ? 'Tú' : c.autorNombre}{' '}
                          {esAutorAviso ? (
                            <Text style={{ color: '#059669', fontSize: 10 }}>· Autor</Text>
                          ) : null}
                        </Text>

                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          {!esMioComentario && pubComentarios ? (
                            <Pressable
                              onPress={() =>
                                pedirMotivoYReportar({
                                  tipo: 'comentario_mural',
                                  referenciaId: c.id,
                                  referenciaPadreId: pubComentarios.id,
                                  acusadoUid: c.autorUid,
                                  acusadoNombre: c.autorNombre,
                                  resumen: c.texto,
                                  reportanteUid: uid || null,
                                  reportanteNombre: perfil?.nombre || storeUser?.nombre,
                                })
                              }
                              hitSlop={8}
                            >
                              <Text style={{ fontSize: 10, color: '#9ca3af', fontWeight: '700' }}>⚑</Text>
                            </Pressable>
                          ) : null}
                          {puedeBorrar && (
                            <Pressable onPress={() => eliminarComentario(c.id)} hitSlop={8}>
                              <Trash2 color="#dc2626" size={13} />
                            </Pressable>
                          )}
                        </View>
                      </View>
                      <Text style={{ fontSize: 14, color: '#1f2937', lineHeight: 19 }}>
                        {c.texto}
                      </Text>
                    </View>
                  );
                })
              )}
            </ScrollView>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingTop: 6,
              }}
            >
              <TextInput
                value={nuevoComentario}
                onChangeText={setNuevoComentario}
                placeholder="Escribe un comentario público (sin celulares)..."
                style={{
                  flex: 1,
                  backgroundColor: '#fff',
                  borderRadius: 22,
                  paddingHorizontal: 16,
                  paddingVertical: 11,
                  fontSize: 14,
                  borderWidth: 1,
                  borderColor: '#d1d5db',
                  color: '#111827',
                }}
              />
              <Pressable
                onPress={publicarComentario}
                disabled={enviandoComentario}
                style={{
                  backgroundColor: enviandoComentario ? '#6ee7b7' : '#059669',
                  width: 46,
                  height: 46,
                  borderRadius: 23,
                  justifyContent: 'center',
                  alignItems: 'center',
                  elevation: 2,
                }}
              >
                {enviandoComentario ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Send color="#fff" size={18} />
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    color: '#111827',
    marginBottom: 8,
  },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fff',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 14,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  tabChipActive: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  tabChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
  },
  avisoSeguridad: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef3c7',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  tabChipAlDia: { backgroundColor: '#fff7ed', borderColor: '#fdba74' },
  avisoAdelanto: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400e',
    backgroundColor: '#fffbeb',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 10,
    overflow: 'hidden',
  },
  btnCompartir: {
    backgroundColor: '#16a34a',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnCompartirTxt: { color: '#fff', fontWeight: '900', fontSize: 13 },
  filaOrden: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chipOrden: {
    paddingHorizontal: 12,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  chipOrdenActivo: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  chipOrdenTxt: { fontSize: 13, fontWeight: '800', color: '#9a3412' },
  tabChipAlDiaActivo: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  badgeRevision: {
    backgroundColor: '#dc2626',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeRevisionTxt: { color: '#fff', fontSize: 11, fontWeight: '900' },
  btnAlDia: {
    backgroundColor: '#ea580c',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reglasAlDia: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 3,
  },
  reglasTitulo: { fontSize: 15, fontWeight: '900', color: '#9a3412', marginBottom: 2 },
  reglasTxt: { fontSize: 12, color: '#7c2d12', fontWeight: '600', lineHeight: 17 },
  cajaRevision: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  cajaRevisionTitulo: { fontSize: 13, fontWeight: '900', color: '#3730a3' },
  itemRevision: { backgroundColor: '#fff', borderRadius: 12, padding: 10 },
  itemRevisionMeta: { fontSize: 11, fontWeight: '800', color: '#6b7280', marginBottom: 4 },
  itemRevisionTexto: { fontSize: 15, color: '#111827', lineHeight: 21 },
  btnModerar: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnModerarTxt: { color: '#fff', fontWeight: '900', fontSize: 14 },
  btnMotivo: {
    backgroundColor: '#fee2e2',
    borderRadius: 10,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  btnMotivoTxt: { color: '#991b1b', fontWeight: '800', fontSize: 13 },
  miTemaCaja: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  miTemaTitulo: { fontSize: 13, fontWeight: '900', color: '#92400e' },
  miTemaTexto: { fontSize: 13, color: '#374151', marginTop: 2 },
  fijadoEtiqueta: {
    alignSelf: 'flex-start',
    backgroundColor: '#ea580c',
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 8,
    overflow: 'hidden',
  },
  filaReacciones: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  btnReaccion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    minWidth: 54,
    paddingHorizontal: 10,
    borderRadius: 20,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    justifyContent: 'center',
  },
  btnReaccionMia: { backgroundColor: '#ffedd5', borderColor: '#fb923c' },
  txtReaccion: { fontSize: 13, fontWeight: '800', color: '#374151' },
  btnFijar: {
    marginLeft: 'auto',
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    justifyContent: 'center',
  },
  btnFijarTxt: { fontSize: 12, fontWeight: '800', color: '#9a3412' },
  chipTema: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  chipTemaActivo: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  reglasModal: {
    backgroundColor: '#fff7ed',
    borderRadius: 10,
    padding: 10,
    gap: 3,
    marginBottom: 4,
  },
  reglasModalTxt: { fontSize: 12, color: '#7c2d12', lineHeight: 17 },
  limiteActivoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ecfdf5',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
});