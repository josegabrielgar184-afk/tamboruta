import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { collection, doc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { useAuthStore } from '@/store/useAuthStore';
import BannerInstalar from '@/components/BannerInstalar';
import PreguntaDelDia from '@/components/PreguntaDelDia';
import { marcarSeccion } from '@/lib/audiencia';
import {
  CATEGORIA_AL_DIA,
  REACCIONES,
  agregarComentarioMural,
  esEncuesta,
  estaFijado,
  haceCuanto,
  infoTema,
  leerMisReacciones,
  reaccionarAlDia,
  totalComentarios,
  type TipoReaccion,
} from '@/lib/aldia';
import { compartirPublicacion, etiquetaPublicacion } from '@/lib/compartir';
import { contieneTextoProhibido } from '@/lib/textoMural';
import { guardarRutaRetorno } from '@/lib/navegacion';
import { pedirMotivoYReportar } from '@/lib/reportes';
import { imagenLigera } from '@/lib/conexion';
import { marcarPasoEmbudo } from '@/lib/embudo';

/**
 * /t/<id> — página de llegada de un aviso o tema compartido por WhatsApp, Facebook o TikTok.
 * Pública (invitados incluidos). Muestra el tema, sus reacciones y comentarios, y lleva
 * al resto de TamboRuta: "Ver lo que pasa hoy" y "Pedir mototaxi".
 */

type Estado = 'cargando' | 'ok' | 'no_disponible';

const NOMBRE_SECCION: Record<string, string> = {
  aldia: '🔥 Ver lo que pasa hoy',
  chambas: '💼 Ver más chambas',
  perdidos: '🔍 Ver más perdidos',
  avisos: '📢 Ver más avisos',
};

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') window.alert(`${titulo}: ${mensaje}`);
  else Alert.alert(titulo, mensaje);
}

export default function TemaCompartidoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pubId = String(id || '');
  const router = useRouter();

  const storeUser = useAuthStore((s: any) => s.user);
  const firebaseUser = useAuthStore((s: any) => s.firebaseUser);
  const uid = String(storeUser?.uid || auth.currentUser?.uid || firebaseUser?.uid || '').trim();
  const miNombre = storeUser?.nombreTienda || storeUser?.nombre || 'Vecino';

  const [estado, setEstado] = useState<Estado>('cargando');
  const [pub, setPub] = useState<any>(null);
  const [comentarios, setComentarios] = useState<any[]>([]);
  const [temasHoy, setTemasHoy] = useState<number | null>(null);
  const [misReacciones, setMisReacciones] = useState<Record<string, TipoReaccion>>({});
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const reaccionandoRef = useRef(false);

  // El tema en vivo (los contadores se mueven solos)
  useEffect(() => {
    if (!pubId) {
      setEstado('no_disponible');
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'mural', pubId),
      (snap) => {
        const data: any = snap.exists() ? { id: snap.id, ...snap.data() } : null;
        if (!data || data.tipo !== 'comunidad' || data.estado !== 'abierta') {
          setPub(null);
          setEstado('no_disponible');
          return;
        }
        setPub(data);
        setEstado('ok');
      },
      // Sin permiso = está en revisión, rechazado o es privado
      () => {
        setPub(null);
        setEstado('no_disponible');
      }
    );
    return () => unsub();
  }, [pubId]);

  // Comentarios (públicos)
  useEffect(() => {
    if (estado !== 'ok' || !pubId) return;
    const unsub = onSnapshot(
      collection(db, 'mural', pubId, 'comentarios'),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        lista.sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0));
        setComentarios(lista);
      },
      () => setComentarios([])
    );
    return () => unsub();
  }, [estado, pubId]);

  // Cuántos temas de Al Día hay hoy (para el botón "Ver lo que pasa hoy")
  useEffect(() => {
    getDocs(
      query(
        collection(db, 'mural'),
        where('tipo', '==', 'comunidad'),
        where('estado', '==', 'abierta')
      )
    )
      .then((snap) => {
        const ahora = Date.now();
        setTemasHoy(
          snap.docs
            .map((d) => d.data() as any)
            .filter(
              (a) =>
                a.categoria === CATEGORIA_AL_DIA &&
                (typeof a.expiraEn !== 'number' || a.expiraEn > ahora)
            ).length
        );
      })
      .catch(() => setTemasHoy(null));
  }, []);

  useEffect(() => {
    leerMisReacciones().then(setMisReacciones);
  }, []);

  // Título de la pestaña del navegador
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !pub) return;
    document.title = `${etiquetaPublicacion(pub)} · TamboRuta`;
  }, [pub]);

  const volver = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/mural' as any);
  };

  const irALogin = (accion: string) => {
    guardarRutaRetorno(`/t/${pubId}`);
    mostrarAlerta('Entra con tu cuenta', `Para ${accion} entra o crea tu cuenta (es gratis).`);
    marcarPasoEmbudo('muro');
    router.push('/(auth)/login' as any);
  };

  const irASeccion = () => {
    router.replace({
      pathname: '/(tabs)/mural',
      params: { seccion: pub?.categoria || CATEGORIA_AL_DIA, t: String(Date.now()) },
    } as any);
  };

  const reaccionar = async (tipo: TipoReaccion) => {
    if (!uid) {
      irALogin('reaccionar');
      return;
    }
    if (reaccionandoRef.current || !pub) return;
    reaccionandoRef.current = true;
    const previa = misReacciones[pub.id] ?? null;
    const aplicar = (v: TipoReaccion | null) =>
      setMisReacciones((m) => {
        const n = { ...m };
        if (v) n[pub.id] = v;
        else delete n[pub.id];
        return n;
      });
    aplicar(previa === tipo ? null : tipo);
    try {
      aplicar(await reaccionarAlDia(pub.id, uid, tipo));
    } catch {
      aplicar(previa);
      mostrarAlerta('No se pudo reaccionar', 'Revisa tu señal e inténtalo otra vez.');
    } finally {
      reaccionandoRef.current = false;
    }
  };

  const comentar = async () => {
    if (!uid) {
      irALogin('comentar');
      return;
    }
    const limpio = texto.trim();
    if (!limpio || enviando || !pub) return;
    const check = contieneTextoProhibido(limpio);
    if (!check.valido) {
      mostrarAlerta('Comentario bloqueado', check.razon);
      return;
    }
    setEnviando(true);
    try {
      await agregarComentarioMural(pub.id, { autorUid: uid, autorNombre: miNombre, texto: limpio });
      setTexto('');
    } catch {
      mostrarAlerta('Error', 'No se pudo enviar el comentario. Revisa tu señal.');
    } finally {
      setEnviando(false);
    }
  };

  const compartir = async () => {
    if (!pub) return;
    const r = await compartirPublicacion(pub);
    if (r === 'error') mostrarAlerta('No se pudo compartir', 'Inténtalo otra vez.');
  };

  const reportar = () => {
    if (!pub) return;
    pedirMotivoYReportar({
      tipo: 'aviso_mural',
      referenciaId: pub.id,
      acusadoUid: pub.creadorUid,
      acusadoNombre: pub.creadorNombre,
      resumen: pub.descripcion,
      reportanteUid: uid || null,
      reportanteNombre: storeUser?.nombre,
    });
  };

  const vencido = Boolean(pub && typeof pub.expiraEn === 'number' && pub.expiraEn < Date.now());
  const esAlDia = pub?.categoria === CATEGORIA_AL_DIA;
  useEffect(() => {
    if (esAlDia) marcarSeccion('aldia');
  }, [esAlDia]);
  const fijado = esAlDia && estaFijado(pub);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#f9fafb' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Barra superior */}
      <View style={s.barra}>
        <Pressable onPress={volver} style={s.btnVolver} hitSlop={10} accessibilityLabel="Volver">
          <Text style={s.btnVolverTxt}>←</Text>
        </Pressable>
        <Text style={s.marca}>🛵 TamboRuta</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingTop: 12, paddingBottom: 40 }}>
        <BannerInstalar />

        {estado === 'cargando' && (
          <ActivityIndicator color="#ea580c" size="large" style={{ marginTop: 60 }} />
        )}

        {estado === 'no_disponible' && (
          <View style={[s.tarjeta, { alignItems: 'center' }]}>
            <Text style={{ fontSize: 40 }}>🔎</Text>
            <Text style={s.tituloVacio}>Este aviso ya no está disponible</Text>
            <Text style={s.subVacio}>
              Puede que ya haya pasado o que lo hayan quitado. Mira lo que pasa hoy en CP3 y Tambo.
            </Text>
          </View>
        )}

        {estado === 'ok' && pub && (
          <View style={[s.tarjeta, fijado && s.tarjetaFijada]}>
            {fijado && <Text style={s.fijado}>📌 TEMA DE LA SEMANA</Text>}
            {vencido && <Text style={s.vencido}>⏰ Este aviso ya pasó</Text>}

            <Text style={s.etiqueta}>
              {esAlDia ? `🔥 AL DÍA · ${infoTema(pub.tema).etiqueta}` : etiquetaPublicacion(pub)}
            </Text>
            {esEncuesta(pub) ? (
              <PreguntaDelDia pub={pub} />
            ) : (
              <Text style={s.descripcion}>{pub.descripcion}</Text>
            )}

            {pub.fotoUrl ? (
              <Image source={{ uri: imagenLigera(pub.fotoUrl, 800) }} style={s.foto} resizeMode="cover" />
            ) : null}

            <Text style={s.autor}>
              👤 {pub.creadorNombre || 'Vecino'} · {haceCuanto(pub.revisadoEn || pub.createdAt)}
            </Text>
            {(pub.categoria === 'perdidos' || pub.categoria === 'chambas') && (
              <Text style={s.avisoAdelanto}>
                {pub.categoria === 'perdidos'
                  ? '🚩 Nunca adelantes dinero para "recuperar" algo perdido. Encuéntrate en un lugar público.'
                  : '🚩 Ningún trabajo serio te cobra por adelantado. No yapees para "asegurar" una chamba.'}
              </Text>
            )}

            {esAlDia && !esEncuesta(pub) && (
              <View style={s.filaReacciones}>
                {REACCIONES.map((r) => {
                  const mia = misReacciones[pub.id] === r.id;
                  const n = Math.max(0, Number(pub.reacciones?.[r.id] || 0));
                  return (
                    <Pressable
                      key={r.id}
                      onPress={() => reaccionar(r.id)}
                      style={[s.btnReaccion, mia && s.btnReaccionMia]}
                      accessibilityLabel={`Reaccionar ${r.emoji}`}
                    >
                      <Text style={{ fontSize: 20 }}>{r.emoji}</Text>
                      <Text style={[s.txtReaccion, mia && { color: '#9a3412' }]}>
                        {n > 0 ? n : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <View style={s.filaBotones}>
              <Pressable onPress={compartir} style={s.btnCompartir}>
                <Text style={s.btnCompartirTxt}>💬 Compartir</Text>
              </Pressable>
              <Pressable onPress={reportar} style={s.btnReportar} hitSlop={6}>
                <Text style={s.btnReportarTxt}>⚑ Reportar</Text>
              </Pressable>
            </View>

            {/* Comentarios */}
            <Text style={s.tituloComentarios}>
              💬 Comentarios ({Math.max(totalComentarios(pub), comentarios.length)})
            </Text>
            {comentarios.length === 0 ? (
              <Text style={s.sinComentarios}>Nadie ha comentado todavía. ¡Sé el primero!</Text>
            ) : (
              comentarios.slice(-30).map((c) => (
                <View key={c.id} style={s.comentario}>
                  <Text style={s.comentarioAutor}>
                    {c.autorNombre || 'Vecino'} · {haceCuanto(c.createdAt)}
                  </Text>
                  <Text style={s.comentarioTexto}>{c.texto}</Text>
                </View>
              ))
            )}

            {!vencido &&
              (uid ? (
                <View style={s.filaComentar}>
                  <TextInput
                    value={texto}
                    onChangeText={setTexto}
                    placeholder="Escribe tu comentario…"
                    placeholderTextColor="#9ca3af"
                    style={s.input}
                    maxLength={500}
                    multiline
                  />
                  <Pressable
                    onPress={comentar}
                    disabled={enviando || !texto.trim()}
                    style={[s.btnEnviar, (enviando || !texto.trim()) && { opacity: 0.5 }]}
                  >
                    <Text style={s.btnEnviarTxt}>{enviando ? '…' : 'Enviar'}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => irALogin('comentar')} style={s.btnEntrar}>
                  <Text style={s.btnEntrarTxt}>Entra para comentar y reaccionar</Text>
                </Pressable>
              ))}
          </View>
        )}

        {/* Lo que sigue: el resto de TamboRuta */}
        <View style={{ paddingHorizontal: 20, gap: 10, marginTop: 6 }}>
          <Pressable onPress={irASeccion} style={s.btnSeccion}>
            <Text style={s.btnSeccionTxt}>
              {NOMBRE_SECCION[pub?.categoria || CATEGORIA_AL_DIA] || NOMBRE_SECCION.aldia}
              {(pub?.categoria || CATEGORIA_AL_DIA) === CATEGORIA_AL_DIA && temasHoy
                ? ` (${temasHoy} ${temasHoy === 1 ? 'tema' : 'temas'})`
                : ''}
            </Text>
          </Pressable>
          <Pressable onPress={() => router.replace('/(tabs)' as any)} style={s.btnMoto}>
            <Text style={s.btnMotoTxt}>🛵 Pedir mototaxi</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'web' ? 14 : 48,
    paddingBottom: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  btnVolver: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnVolverTxt: { fontSize: 20, fontWeight: '900', color: '#111827' },
  marca: { fontSize: 18, fontWeight: '900', color: '#065f46' },
  tarjeta: {
    marginHorizontal: 20,
    marginBottom: 14,
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  tarjetaFijada: { backgroundColor: '#fff7ed', borderColor: '#fb923c', borderWidth: 2 },
  fijado: {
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
  vencido: {
    alignSelf: 'flex-start',
    backgroundColor: '#f3f4f6',
    color: '#6b7280',
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 8,
    overflow: 'hidden',
  },
  etiqueta: { fontSize: 12, fontWeight: '900', color: '#9a3412', marginBottom: 6 },
  descripcion: { fontSize: 18, color: '#111827', lineHeight: 26, fontWeight: '600' },
  foto: { width: '100%', height: 220, borderRadius: 14, marginTop: 10, backgroundColor: '#f3f4f6' },
  autor: { fontSize: 12, color: '#6b7280', fontWeight: '700', marginTop: 10 },
  filaReacciones: { flexDirection: 'row', gap: 8, marginTop: 12 },
  avisoAdelanto: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400e',
    backgroundColor: '#fffbeb',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 10,
    overflow: 'hidden',
  },
  btnReaccion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    minWidth: 60,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    justifyContent: 'center',
  },
  btnReaccionMia: { backgroundColor: '#ffedd5', borderColor: '#fb923c' },
  txtReaccion: { fontSize: 14, fontWeight: '800', color: '#374151' },
  filaBotones: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  btnCompartir: {
    flex: 1,
    backgroundColor: '#16a34a',
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnCompartirTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
  btnReportar: { paddingHorizontal: 8, minHeight: 40, justifyContent: 'center' },
  btnReportarTxt: { color: '#9ca3af', fontWeight: '800', fontSize: 12 },
  tituloComentarios: { fontSize: 14, fontWeight: '900', color: '#111827', marginTop: 18, marginBottom: 8 },
  sinComentarios: { fontSize: 13, color: '#9ca3af', marginBottom: 8 },
  comentario: { backgroundColor: '#f9fafb', borderRadius: 10, padding: 10, marginBottom: 6 },
  comentarioAutor: { fontSize: 11, fontWeight: '800', color: '#6b7280' },
  comentarioTexto: { fontSize: 14, color: '#111827', marginTop: 2 },
  filaComentar: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'flex-end' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 110,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
    backgroundColor: '#fff',
  },
  btnEnviar: {
    backgroundColor: '#059669',
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    justifyContent: 'center',
  },
  btnEnviarTxt: { color: '#fff', fontWeight: '900' },
  btnEntrar: {
    marginTop: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#059669',
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnEntrarTxt: { color: '#059669', fontWeight: '900' },
  btnSeccion: {
    backgroundColor: '#7c2d12',
    borderColor: '#fb923c',
    borderWidth: 2,
    minHeight: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnSeccionTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
  btnMoto: {
    backgroundColor: '#059669',
    minHeight: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnMotoTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
  tituloVacio: { fontSize: 17, fontWeight: '900', color: '#111827', marginTop: 8, textAlign: 'center' },
  subVacio: { fontSize: 13, color: '#6b7280', marginTop: 6, textAlign: 'center', lineHeight: 19 },
});
