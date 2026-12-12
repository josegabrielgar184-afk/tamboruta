import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { auth } from '@/lib/firebase';
import { useAuthStore } from '@/store/useAuthStore';
import {
  RANURAS_ENCUESTA,
  leerMisReacciones,
  resultadosEncuesta,
  totalVotosEncuesta,
  votarEncuesta,
  type TipoReaccion,
} from '@/lib/aldia';
import { guardarRutaRetorno } from '@/lib/navegacion';
import { marcarPasoEmbudo } from '@/lib/embudo';
import { marcarSeccion } from '@/lib/audiencia';

/**
 * 📊 La pregunta de hoy: votar en 1 toque y ver los resultados al instante.
 * - Invitados: ven los resultados (sin votar); al tocar una opción se les invita a entrar.
 * - Nadie ve quién votó qué: solo los totales por opción.
 */
export default function PreguntaDelDia({
  pub,
  compacto = false,
  onVerMas,
}: {
  pub: any;
  compacto?: boolean;
  /** Texto "Ver en Al Día ›" (portada) */
  onVerMas?: () => void;
}) {
  const router = useRouter();
  const storeUser = useAuthStore((s: any) => s.user);
  const uid = String(storeUser?.uid || auth.currentUser?.uid || '');
  const [miVoto, setMiVoto] = useState<TipoReaccion | null>(null);
  const [ajuste, setAjuste] = useState<Partial<Record<TipoReaccion, number>>>({});
  const votando = useRef(false);

  useEffect(() => {
    leerMisReacciones().then((m) => setMiVoto(m[pub.id] ?? null));
    setAjuste({});
  }, [pub.id]);

  // Cuando llegan los totales nuevos del servidor, se descarta el ajuste local
  const firma = JSON.stringify(pub.reacciones || {});
  useEffect(() => {
    setAjuste({});
  }, [firma]);

  const filas = resultadosEncuesta(pub, ajuste);
  const total = totalVotosEncuesta(pub, ajuste);
  const mostrarResultados = Boolean(miVoto) || !uid;

  const votar = async (indice: number) => {
    if (!uid) {
      guardarRutaRetorno(`/t/${pub.id}`);
      marcarPasoEmbudo('muro');
      const msg = 'Entra con tu celular para votar (es gratis y toma 1 minuto).';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Entra para votar', msg);
      router.push('/(auth)/login' as any);
      return;
    }
    if (votando.current) return;
    votando.current = true;
    const nueva = RANURAS_ENCUESTA[indice];
    const previa = miVoto;
    const quedara = previa === nueva ? null : nueva;
    // Se ve al instante
    setMiVoto(quedara);
    setAjuste(() => {
      const a: Partial<Record<TipoReaccion, number>> = {};
      if (previa) a[previa] = (a[previa] || 0) - 1;
      if (quedara) a[quedara] = (a[quedara] || 0) + 1;
      return a;
    });
    try {
      const r = await votarEncuesta(pub.id, uid, indice);
      setMiVoto(r);
      if (r) marcarSeccion('encuesta');
    } catch {
      setMiVoto(previa);
      setAjuste({});
      const msg = 'No se pudo guardar tu voto. Revisa tu señal.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Sin señal', msg);
    } finally {
      votando.current = false;
    }
  };

  return (
    <View style={[s.caja, compacto && s.cajaCompacta]}>
      <View style={s.cabecera}>
        <Text style={s.etiqueta}>📊 LA PREGUNTA DE HOY</Text>
        {onVerMas ? (
          <Pressable onPress={onVerMas} hitSlop={8}>
            <Text style={s.verMas}>Comentar ›</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={[s.pregunta, compacto && { fontSize: 15 }]}>{pub.encuesta?.pregunta}</Text>

      {compacto ? (
        // Portada: opciones en una fila (1 toque), con % y barrita al votar
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
          {filas.map((f, i) => {
            const mia = miVoto === f.ranura;
            return (
              <Pressable
                key={f.ranura}
                onPress={() => votar(i)}
                style={[s.opcionFila, mia && s.opcionMia]}
                accessibilityLabel={`Votar ${f.texto}`}
              >
                <Text style={[s.opcionFilaTxt, mia && { color: '#1e3a8a' }]} numberOfLines={2}>
                  {mia ? '✓ ' : ''}
                  {f.texto}
                </Text>
                {mostrarResultados && <Text style={s.opcionFilaPct}>{f.pct}%</Text>}
                {mostrarResultados && (
                  <View style={s.barritaFondo}>
                    <View style={[s.barrita, { width: `${f.pct}%` }]} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      ) : (
      <View style={{ gap: 6, marginTop: 8 }}>
        {filas.map((f, i) => {
          const mia = miVoto === f.ranura;
          return (
            <Pressable
              key={f.ranura}
              onPress={() => votar(i)}
              style={[s.opcion, mia && s.opcionMia]}
              accessibilityLabel={`Votar ${f.texto}`}
            >
              {mostrarResultados && <View style={[s.barra, { width: `${f.pct}%` }, mia && s.barraMia]} />}
              <Text style={[s.opcionTxt, mia && { color: '#1e3a8a' }]} numberOfLines={1}>
                {mia ? '✓ ' : ''}
                {f.texto}
              </Text>
              {mostrarResultados && (
                <Text style={[s.pct, mia && { color: '#1e3a8a' }]}>{f.pct}%</Text>
              )}
            </Pressable>
          );
        })}
      </View>
      )}

      <Text style={s.pie}>
        {total} {total === 1 ? 'voto' : 'votos'}
        {miVoto ? ' · toca otra opción para cambiar tu voto' : uid ? ' · toca una opción para votar' : ' · entra para votar'}
        {' · nadie ve quién votó'}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  caja: {
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    borderRadius: 16,
    padding: 12,
  },
  cajaCompacta: { padding: 10 },
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  etiqueta: { fontSize: 11, fontWeight: '900', color: '#1d4ed8', letterSpacing: 0.3 },
  verMas: { fontSize: 12, fontWeight: '800', color: '#1d4ed8' },
  pregunta: { fontSize: 17, fontWeight: '900', color: '#111827', marginTop: 4, lineHeight: 22 },
  opcion: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  opcionMia: { borderColor: '#2563eb', borderWidth: 2 },
  barra: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#dbeafe',
  },
  barraMia: { backgroundColor: '#bfdbfe' },
  opcionTxt: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '800', color: '#111827' },
  pct: { fontSize: 14, fontWeight: '900', color: '#374151', marginLeft: 8 },
  pie: { fontSize: 11, color: '#6b7280', marginTop: 8 },
  opcionFila: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  opcionFilaTxt: { fontSize: 14, fontWeight: '800', color: '#111827', textAlign: 'center' },
  opcionFilaPct: { fontSize: 12, fontWeight: '900', color: '#1d4ed8', marginTop: 2 },
  barritaFondo: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: '#dbeafe' },
  barrita: { height: 4, backgroundColor: '#2563eb' },
});
