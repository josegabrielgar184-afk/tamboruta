import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  SECCIONES_APP,
  leerConectados,
  leerNuevosRecurrentes,
  leerRankingSemana,
  leerResumenUso,
  textoDuracion,
  type ActivoSemana,
  type Conectado,
  type NuevosRecurrentes,
  type ResumenUso,
} from '@/lib/audiencia';

const ROL: Record<string, string> = {
  cliente: 'Vecino',
  pasajero: 'Vecino',
  chofer: 'Chofer',
  tienda: 'Tienda',
};

function etiquetaRol(rol: string) {
  return ROL[rol] || rol || 'Vecino';
}

function hace(min: number) {
  return min < 1 ? 'ahora' : `hace ${min} min`;
}

/**
 * Panel Admin → 📊 Métricas → "👥 Audiencia real".
 * Lecturas: ~1 por conectado + 16 (nuevos/recurrentes) + 10 (ranking) + 7 (uso) al abrir o actualizar.
 * "Conectados ahora" se refresca solo cada 2 minutos mientras esta pestaña está abierta.
 */
export default function PanelAudiencia() {
  const [conectados, setConectados] = useState<{ cuentas: Conectado[]; invitados: number } | null>(null);
  const [nuevos, setNuevos] = useState<NuevosRecurrentes | null>(null);
  const [ranking, setRanking] = useState<ActivoSemana[] | null>(null);
  const [uso, setUso] = useState<ResumenUso | null>(null);
  const [cargando, setCargando] = useState(false);
  const [verTodos, setVerTodos] = useState(false);

  const cargarConectados = useCallback(() => {
    leerConectados()
      .then(setConectados)
      .catch(() => setConectados({ cuentas: [], invitados: 0 }));
  }, []);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    await Promise.all([
      leerConectados().then(setConectados).catch(() => setConectados({ cuentas: [], invitados: 0 })),
      leerNuevosRecurrentes().then(setNuevos).catch(() => setNuevos(null)),
      leerRankingSemana().then(setRanking).catch(() => setRanking([])),
      leerResumenUso().then(setUso).catch(() => setUso(null)),
    ]);
    setCargando(false);
  }, []);

  useEffect(() => {
    cargarTodo();
    const t = setInterval(cargarConectados, 2 * 60 * 1000);
    return () => clearInterval(t);
  }, [cargarTodo, cargarConectados]);

  const totalConectados = conectados ? conectados.cuentas.length + conectados.invitados : null;
  const lista = conectados ? (verTodos ? conectados.cuentas : conectados.cuentas.slice(0, 12)) : [];
  const promHoy = uso && uso.hoy.sesiones ? uso.hoy.segundos / uso.hoy.sesiones : 0;
  const promSemana = uso && uso.semana.sesiones ? uso.semana.segundos / uso.semana.sesiones : 0;
  const secciones = SECCIONES_APP.map((s) => ({
    ...s,
    hoy: uso?.hoy.secciones[s.id] || 0,
    semana: uso?.semana.secciones[s.id] || 0,
  })).sort((a, b) => b.hoy - a.hoy || b.semana - a.semana);
  const maxSeccion = Math.max(1, ...secciones.map((s) => s.hoy));

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={s.cabecera}>
        <Text style={s.titulo}>👥 Audiencia real</Text>
        <Pressable onPress={cargarTodo} disabled={cargando} style={s.btnActualizar}>
          {cargando ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={s.btnActualizarTxt}>↻ Actualizar</Text>
          )}
        </Pressable>
      </View>
      <Text style={s.nota}>Sin contar al equipo. Cada actualización usa unas 35 lecturas del plan gratis.</Text>

      {/* 🟢 Conectados ahora */}
      <View style={s.caja}>
        <Text style={[s.etiqueta, { color: '#15803d' }]}>🟢 CONECTADOS AHORA (últimos 10 min)</Text>
        <Text style={s.numero}>{totalConectados ?? '–'}</Text>
        <Text style={s.sub}>
          {conectados ? `${conectados.cuentas.length} con cuenta · ${conectados.invitados} invitados` : 'Cargando…'}
        </Text>
        {lista.map((c) => (
          <View key={c.id} style={s.fila}>
            <Text style={s.filaNombre} numberOfLines={1}>
              {c.nombre}
            </Text>
            <Text style={s.rol}>{etiquetaRol(c.rol)}</Text>
            <Text style={s.filaDato}>{hace(c.haceMin)}</Text>
          </View>
        ))}
        {conectados && conectados.cuentas.length > 12 && (
          <Pressable onPress={() => setVerTodos((v) => !v)} hitSlop={8}>
            <Text style={s.link}>{verTodos ? 'Ver menos' : `Ver los ${conectados.cuentas.length}`}</Text>
          </Pressable>
        )}
      </View>

      {/* 🆕 vs 🔄 */}
      <View style={s.caja}>
        <Text style={[s.etiqueta, { color: '#2563eb' }]}>🆕 NUEVOS vs. 🔄 RECURRENTES</Text>
        {[
          { t: 'Hoy', n: nuevos?.hoyNuevos, r: nuevos?.hoyRecurrentes, c: nuevos?.cuentasHoy },
          { t: 'Últimos 7 días', n: nuevos?.semanaNuevos, r: nuevos?.semanaRecurrentes, c: nuevos?.cuentasSemana },
        ].map((x) => {
          const total = (x.n ?? 0) + (x.r ?? 0);
          const pctNuevos = total ? Math.round(((x.n ?? 0) / total) * 100) : 0;
          return (
            <View key={x.t} style={{ marginTop: 10 }}>
              <Text style={s.subtitulo}>{x.t}</Text>
              <Text style={s.linea}>
                🆕 <Text style={s.fuerte}>{x.n ?? '–'}</Text> celulares nuevos · 🔄{' '}
                <Text style={s.fuerte}>{x.r ?? '–'}</Text> regresaron
              </Text>
              <View style={s.barraFondo}>
                <View style={[s.barra, { width: `${pctNuevos}%`, backgroundColor: '#60a5fa' }]} />
              </View>
              <Text style={s.sub}>👤 Cuentas creadas: {x.c ?? '–'}</Text>
            </View>
          );
        })}
        <Text style={s.nota}>
          "Nuevo" = primer día de ese celular en TamboRuta. Los celulares que ya venían antes de esta versión
          cuentan como recurrentes.
        </Text>
      </View>

      {/* ⏱️ Frecuencia y duración */}
      <View style={s.caja}>
        <Text style={[s.etiqueta, { color: '#7c3aed' }]}>⏱️ FRECUENCIA Y DURACIÓN</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={s.numeroChico}>{textoDuracion(promHoy)}</Text>
            <Text style={s.sub}>promedio hoy · {uso?.hoy.sesiones ?? '–'} sesiones</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.numeroChico}>{textoDuracion(promSemana)}</Text>
            <Text style={s.sub}>promedio 7 días · {uso?.semana.sesiones ?? '–'} sesiones</Text>
          </View>
        </View>
        <Text style={[s.subtitulo, { marginTop: 12 }]}>🏆 Más activos de la semana</Text>
        {ranking === null ? (
          <ActivityIndicator color="#7c3aed" style={{ marginTop: 6 }} />
        ) : ranking.length === 0 ? (
          <Text style={s.sub}>Aún no hay sesiones de usuarios con cuenta esta semana.</Text>
        ) : (
          ranking.map((r, i) => (
            <View key={r.id} style={s.fila}>
              <Text style={s.puesto}>{i + 1}.</Text>
              <Text style={s.filaNombre} numberOfLines={1}>
                {r.nombre}
              </Text>
              <Text style={s.rol}>{etiquetaRol(r.rol)}</Text>
              <Text style={s.filaDato}>
                {r.minutos} min · {r.sesiones} ses. · {r.dias} d
              </Text>
            </View>
          ))
        )}
        <Text style={s.nota}>La sesión se mide desde que abren la app hasta que la ocultan o la cierran.</Text>
      </View>

      {/* 📊 Qué buscan más hoy */}
      <View style={s.caja}>
        <Text style={[s.etiqueta, { color: '#ea580c' }]}>📊 QUÉ BUSCAN MÁS HOY</Text>
        {secciones.map((x) => (
          <View key={x.id} style={{ marginTop: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={s.linea}>{x.etiqueta}</Text>
              <Text style={s.fuerte}>{x.hoy}</Text>
            </View>
            <View style={s.barraFondo}>
              <View style={[s.barra, { width: `${Math.round((x.hoy / maxSeccion) * 100)}%` }]} />
            </View>
            <Text style={s.sub}>{x.semana} en 7 días</Text>
          </View>
        ))}
        <Text style={s.nota}>Cada celular cuenta una vez al día por sección.</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  titulo: { fontSize: 16, fontWeight: '900', color: '#111827' },
  btnActualizar: {
    backgroundColor: '#0d9488',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 34,
    justifyContent: 'center',
  },
  btnActualizarTxt: { color: '#fff', fontWeight: '800', fontSize: 12 },
  nota: { fontSize: 11, color: '#6b7280', marginTop: 6, lineHeight: 15 },
  caja: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  etiqueta: { fontSize: 12, fontWeight: '900' },
  numero: { fontSize: 30, fontWeight: '900', color: '#111827', marginTop: 4 },
  numeroChico: { fontSize: 20, fontWeight: '900', color: '#111827' },
  sub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  subtitulo: { fontSize: 13, fontWeight: '900', color: '#111827' },
  linea: { fontSize: 13, color: '#374151', flexShrink: 1 },
  fuerte: { fontWeight: '900', color: '#111827' },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    marginTop: 4,
  },
  puesto: { fontSize: 13, fontWeight: '900', color: '#7c3aed', width: 22 },
  filaNombre: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '800', color: '#111827' },
  rol: {
    fontSize: 11,
    fontWeight: '800',
    color: '#374151',
    backgroundColor: '#f3f4f6',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  filaDato: { fontSize: 11, color: '#6b7280' },
  link: { fontSize: 12, fontWeight: '800', color: '#059669', marginTop: 6 },
  barraFondo: { height: 6, backgroundColor: '#f3f4f6', borderRadius: 4, marginTop: 4, overflow: 'hidden' },
  barra: { height: 6, backgroundColor: '#fb923c', borderRadius: 4 },
});
