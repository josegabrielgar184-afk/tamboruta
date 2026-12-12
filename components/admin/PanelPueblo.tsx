import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  TIPOS_ALERTA,
  apagarAlerta,
  haceCuantoMs,
  infoTipoAlerta,
  publicarAlerta,
  useAlertaPueblo,
  type NivelAlerta,
  type TipoAlerta,
} from '@/lib/alertas';
import {
  CATEGORIAS_SERVICIO,
  guardarServiciosLocales,
  useServiciosPueblo,
  type CategoriaServicio,
  type ServicioPueblo,
} from '@/lib/serviciosPueblo';
import { compartirAlertaWhatsApp } from '@/components/BannerAlerta';
import { collection, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  crearPreguntaDelDia,
  esEncuesta,
  resultadosEncuesta,
  totalVotosEncuesta,
} from '@/lib/aldia';
import { guardarCentral, whatsappPe } from '@/lib/contacto';
import { guardarSorteo, sorteoVigente, type SorteoSemana } from '@/lib/sorteo';
import { useDatosVerificados } from '@/hooks/useCuentasVerificadas';

/**
 * Panel Admin → "⛈️ Pueblo".
 * firestore.rules (Bloque 6):
 *  - 📊 Pregunta de hoy: staff con permiso "Limpiar avisos del Mural".
 *  - ⛈️ Alerta del Pueblo: Super Admin y ayudantes autorizados (Equipo → "Alerta del Pueblo").
 *  - 📲 Central y ☎️ Teléfonos: solo el Super Admin.
 */

const DURACIONES = [3, 6, 12, 24, 48];

function aviso(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') window.alert(`${titulo}: ${mensaje}`);
  else Alert.alert(titulo, mensaje);
}

function errorPermiso(e: any) {
  return String(e?.code || '').includes('permission')
    ? 'Tu cuenta no tiene permiso para guardar esto. Pídeselo al Super Admin.'
    : 'No se pudo guardar. Revisa tu señal.';
}

export default function PanelPueblo({
  autor,
  esSuperAdmin = false,
  puedeAlerta = false,
  puedeMural = false,
}: {
  autor: string;
  esSuperAdmin?: boolean;
  puedeAlerta?: boolean;
  puedeMural?: boolean;
}) {
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
      {puedeMural && <EditorPregunta autor={autor} />}
      {puedeAlerta && <EditorAlerta autor={autor} />}
      {esSuperAdmin && <EditorSorteo autor={autor} />}
      {esSuperAdmin && <EditorCentral autor={autor} />}
      {esSuperAdmin && <EditorServicios autor={autor} />}
      {!esSuperAdmin && (
        <Text style={[s.sub, { textAlign: 'center' }]}>
          {puedeAlerta
            ? 'La central y los teléfonos del pueblo solo los cambia el Super Admin.'
            : 'Para publicar la ⛈️ Alerta del Pueblo, pide al Super Admin que te dé ese permiso en Equipo.'}
        </Text>
      )}
    </ScrollView>
  );
}

/** 📊 La pregunta de hoy: encuesta de 1 toque fijada arriba en Al Día y en la portada */
function EditorPregunta({ autor }: { autor: string }) {
  const [pregunta, setPregunta] = useState('');
  const [opciones, setOpciones] = useState<string[]>(['Sí', 'No']);
  const [horas, setHoras] = useState(24);
  const [guardando, setGuardando] = useState(false);
  const [activas, setActivas] = useState<any[] | null>(null);

  const cargar = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'mural'), where('tipo', '==', 'comunidad'), where('estado', '==', 'abierta'))
      );
      const ahora = Date.now();
      setActivas(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((p) => esEncuesta(p) && (!p.expiraEn || p.expiraEn > ahora))
      );
    } catch {
      setActivas([]);
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  const cambiarOpcion = (i: number, texto: string) =>
    setOpciones((ops) => ops.map((o, j) => (j === i ? texto : o)));

  const publicar = async () => {
    const limpias = opciones.map((o) => o.trim()).filter(Boolean);
    if (pregunta.trim().length < 8) {
      aviso('Falta la pregunta', 'Escribe una pregunta corta y clara (mínimo 8 letras).');
      return;
    }
    if (limpias.length < 2) {
      aviso('Faltan opciones', 'Pon al menos 2 respuestas.');
      return;
    }
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setGuardando(true);
    try {
      // Si ya hay una activa, se cierra para que siempre haya UNA pregunta de hoy
      for (const p of activas || []) {
        await updateDoc(doc(db, 'mural', p.id), { estado: 'cerrada' });
      }
      await crearPreguntaDelDia({ pregunta, opciones: limpias, horas, autorUid: uid, revisor: autor });
      setPregunta('');
      setOpciones(['Sí', 'No']);
      aviso('Pregunta publicada', 'Ya está fijada arriba en 🔥 Al Día y en la portada. Compártela por WhatsApp desde el Mural.');
      cargar();
    } catch (e) {
      aviso('Error', errorPermiso(e));
    } finally {
      setGuardando(false);
    }
  };

  const cerrar = async (id: string) => {
    try {
      await updateDoc(doc(db, 'mural', id), { estado: 'cerrada' });
      cargar();
    } catch (e) {
      aviso('Error', errorPermiso(e));
    }
  };

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>📊 La pregunta de hoy</Text>
      <Text style={s.sub}>
        Una encuesta de 1 toque. Todos ven los resultados (también sin cuenta); nadie ve quién votó qué. Máximo 3
        respuestas. Al publicar una nueva, la anterior se cierra.
      </Text>

      {activas === null ? (
        <ActivityIndicator color="#059669" style={{ marginVertical: 8 }} />
      ) : (
        activas.map((p) => (
          <View key={p.id} style={s.activa}>
            <Text style={s.activaTxt}>🟢 Activa: {p.encuesta.pregunta}</Text>
            <Text style={{ fontSize: 12, color: '#065f46', marginTop: 4 }}>
              {resultadosEncuesta(p)
                .map((r) => `${r.texto} ${r.pct}%`)
                .join(' · ')}{' '}
              ({totalVotosEncuesta(p)} votos)
            </Text>
            <Pressable onPress={() => cerrar(p.id)} style={[s.chipMini, { alignSelf: 'flex-start', marginTop: 6 }]}>
              <Text style={s.chipMiniTxt}>Cerrar ahora</Text>
            </Pressable>
          </View>
        ))
      )}

      <Text style={s.label}>Pregunta</Text>
      <TextInput
        value={pregunta}
        onChangeText={setPregunta}
        placeholder="¿Hoy llegó el agua a tu calle?"
        placeholderTextColor="#9ca3af"
        maxLength={140}
        style={s.input}
      />
      <Text style={s.label}>Respuestas (2 o 3)</Text>
      {opciones.map((o, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
          <TextInput
            value={o}
            onChangeText={(t) => cambiarOpcion(i, t)}
            placeholder={`Respuesta ${i + 1}`}
            placeholderTextColor="#9ca3af"
            maxLength={40}
            style={[s.input, { flex: 1, minWidth: 0 }]}
          />
          {opciones.length > 2 && (
            <Pressable onPress={() => setOpciones((ops) => ops.filter((_, j) => j !== i))} style={s.btnQuitar}>
              <Text style={{ color: '#b91c1c', fontWeight: '900' }}>✕</Text>
            </Pressable>
          )}
        </View>
      ))}
      {opciones.length < 3 && (
        <Pressable onPress={() => setOpciones((ops) => [...ops, ''])} style={s.btnAgregar}>
          <Text style={s.btnAgregarTxt}>+ Tercera respuesta</Text>
        </Pressable>
      )}
      <Text style={s.label}>Duración</Text>
      <View style={s.chips}>
        {[24, 48].map((h) => (
          <Pressable key={h} onPress={() => setHoras(h)} style={[s.chip, horas === h && s.chipActivo]}>
            <Text style={[s.chipTxt, horas === h && { color: '#fff' }]}>{h} horas</Text>
          </Pressable>
        ))}
      </View>
      <Pressable onPress={publicar} disabled={guardando} style={[s.btnGrande, { backgroundColor: '#1d4ed8' }, guardando && { opacity: 0.6 }]}>
        {guardando ? <ActivityIndicator color="#fff" /> : <Text style={s.btnGrandeTxt}>Publicar pregunta</Text>}
      </Pressable>
    </View>
  );
}

/** 🎁 Sorteo o promo de la semana: texto corto + tienda VERIFICADA que lo auspicia */
function EditorSorteo({ autor }: { autor: string }) {
  const tiendas = useDatosVerificados('tienda');
  const [actual, setActual] = useState<SorteoSemana | null>(null);
  const [texto, setTexto] = useState('');
  const [tiendaUid, setTiendaUid] = useState('');
  const [dias, setDias] = useState(7);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    getDoc(doc(db, 'configuracion', 'sorteo'))
      .then((d) => {
        if (!d.exists()) return;
        const x = d.data() as SorteoSemana;
        setActual(x);
        setTexto(x.texto || '');
        setTiendaUid(x.tiendaUid || '');
      })
      .catch(() => {});
  }, []);

  const lista = Array.from(tiendas.entries())
    .map(([uid, t]) => ({ uid, nombre: String(t.nombreTienda || t.nombre || 'Tienda') }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  const elegida = lista.find((t) => t.uid === tiendaUid);

  const guardar = async (activo: boolean) => {
    if (activo) {
      if (texto.trim().length < 8) {
        aviso('Falta el texto', 'Escribe el premio o la promo en una frase corta.');
        return;
      }
      if (!elegida) {
        aviso('Falta la tienda', 'Elige la tienda verificada que auspicia.');
        return;
      }
    }
    setGuardando(true);
    try {
      await guardarSorteo(
        {
          activo,
          texto: texto || actual?.texto || '',
          tiendaUid: elegida?.uid || actual?.tiendaUid || '',
          tiendaNombre: elegida?.nombre || actual?.tiendaNombre || '',
          dias,
        },
        autor
      );
      const nuevo = { ...(actual || ({} as SorteoSemana)), activo };
      setActual(nuevo);
      aviso(
        activo ? 'Sorteo publicado' : 'Sorteo apagado',
        activo ? 'Ya aparece en la portada de la app.' : 'Ya no se muestra en la app.'
      );
    } catch (e) {
      aviso('Error', errorPermiso(e));
    } finally {
      setGuardando(false);
    }
  };

  const vigente = sorteoVigente(actual);

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>🎁 Sorteo o promo de la semana</Text>
      <Text style={s.sub}>
        Una frase corta en la portada para que los vecinos entren seguido. Solo con tiendas 🛡️ verificadas.
      </Text>
      {vigente && (
        <View style={s.activa}>
          <Text style={s.activaTxt}>🟢 En la app: {actual?.texto} · {actual?.tiendaNombre}</Text>
        </View>
      )}
      <Text style={s.label}>Premio o promo (máx. 120 letras)</Text>
      <TextInput
        value={texto}
        onChangeText={setTexto}
        placeholder="Ej: Sorteamos un balón de gas entre quienes compren esta semana"
        placeholderTextColor="#9ca3af"
        maxLength={120}
        multiline
        style={[s.input, { minHeight: 60, textAlignVertical: 'top' }]}
      />
      <Text style={s.label}>Tienda que auspicia</Text>
      {lista.length === 0 ? (
        <Text style={s.sub}>Aún no hay tiendas verificadas. Verifica una en Cuentas.</Text>
      ) : (
        <View style={s.chips}>
          {lista.map((t) => (
            <Pressable
              key={t.uid}
              onPress={() => setTiendaUid(t.uid)}
              style={[s.chip, tiendaUid === t.uid && s.chipActivo]}
            >
              <Text style={[s.chipTxt, tiendaUid === t.uid && { color: '#fff' }]}>🛡️ {t.nombre}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Text style={s.label}>Cuántos días</Text>
      <View style={s.chips}>
        {[3, 7, 14].map((d) => (
          <Pressable key={d} onPress={() => setDias(d)} style={[s.chip, dias === d && s.chipActivo]}>
            <Text style={[s.chipTxt, dias === d && { color: '#fff' }]}>{d} días</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          onPress={() => guardar(true)}
          disabled={guardando}
          style={[s.btnGrande, { flex: 1, backgroundColor: '#a21caf' }, guardando && { opacity: 0.6 }]}
        >
          {guardando ? <ActivityIndicator color="#fff" /> : <Text style={s.btnGrandeTxt}>Publicar</Text>}
        </Pressable>
        {vigente && (
          <Pressable
            onPress={() => guardar(false)}
            disabled={guardando}
            style={[s.btnGrande, { flex: 1, backgroundColor: '#6b7280' }]}
          >
            <Text style={s.btnGrandeTxt}>Apagar</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** 📲 Central de mototaxis: número de WhatsApp al que escriben cuando no hay choferes conectados */
function EditorCentral({ autor }: { autor: string }) {
  const [numero, setNumero] = useState('');
  const [nombre, setNombre] = useState('Central TamboRuta');
  const [activa, setActiva] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [cargado, setCargado] = useState(false);

  useEffect(() => {
    getDoc(doc(db, 'configuracion', 'central'))
      .then((d) => {
        if (d.exists()) {
          const c = d.data() as any;
          setNumero(String(c.whatsapp || '').replace(/^51/, ''));
          setNombre(c.nombre || 'Central TamboRuta');
          setActiva(c.activa !== false);
        }
      })
      .catch(() => {})
      .finally(() => setCargado(true));
  }, []);

  const guardar = async () => {
    if (activa && !whatsappPe(numero)) {
      aviso('Número inválido', 'Escribe un celular de 9 números que empiece con 9.');
      return;
    }
    setGuardando(true);
    try {
      await guardarCentral({ whatsapp: numero, nombre, activa }, autor);
      aviso(
        activa ? 'Central activa' : 'Central apagada',
        activa
          ? 'Cuando no haya choferes conectados, los vecinos verán "📲 Pedir por WhatsApp" con este número.'
          : 'Ya no se mostrará el botón de WhatsApp de la central.'
      );
    } catch (e) {
      aviso('Error', errorPermiso(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>📲 Central de mototaxis (WhatsApp)</Text>
      <Text style={s.sub}>
        Si no hay choferes conectados, los vecinos ven "Pedir por WhatsApp" con su recojo, destino y precio
        ya escritos. Puedes atenderla tú y luego pasarla a un chofer líder o a un paradero.
      </Text>
      {!cargado ? (
        <ActivityIndicator color="#059669" style={{ marginVertical: 10 }} />
      ) : (
        <>
          <Text style={s.label}>Celular de WhatsApp</Text>
          <TextInput
            value={numero}
            onChangeText={setNumero}
            placeholder="9XX XXX XXX"
            placeholderTextColor="#9ca3af"
            keyboardType="phone-pad"
            style={s.input}
          />
          <Text style={s.label}>Nombre que verán (opcional)</Text>
          <TextInput
            value={nombre}
            onChangeText={setNombre}
            placeholder="Central TamboRuta"
            placeholderTextColor="#9ca3af"
            maxLength={60}
            style={s.input}
          />
          <View style={[s.chips, { marginTop: 12 }]}>
            {(
              [
                { v: true, label: '🟢 Activa' },
                { v: false, label: '⚪ Apagada' },
              ] as const
            ).map((o) => (
              <Pressable key={o.label} onPress={() => setActiva(o.v)} style={[s.chip, activa === o.v && s.chipActivo]}>
                <Text style={[s.chipTxt, activa === o.v && { color: '#fff' }]}>{o.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={guardar} disabled={guardando} style={[s.btnGrande, guardando && { opacity: 0.6 }]}>
            {guardando ? <ActivityIndicator color="#fff" /> : <Text style={s.btnGrandeTxt}>Guardar central</Text>}
          </Pressable>
        </>
      )}
    </View>
  );
}

function EditorAlerta({ autor }: { autor: string }) {
  const { alerta } = useAlertaPueblo();
  const [tipo, setTipo] = useState<TipoAlerta>('lluvia');
  const [nivel, setNivel] = useState<NivelAlerta>('aviso');
  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');
  const [horas, setHoras] = useState(12);
  const [guardando, setGuardando] = useState(false);

  // Al abrir con una alerta activa, se carga para editarla
  useEffect(() => {
    if (!alerta) return;
    setTipo(alerta.tipo);
    setNivel(alerta.nivel);
    setTitulo(alerta.titulo);
    setTexto(alerta.texto);
  }, [alerta?.creadaEn]);

  const publicar = async () => {
    if (texto.trim().length < 8) {
      aviso('Falta el detalle', 'Escribe qué pasa y qué deben hacer los vecinos.');
      return;
    }
    setGuardando(true);
    try {
      const nueva = await publicarAlerta({
        tipo,
        nivel,
        titulo: titulo.trim() || infoTipoAlerta(tipo).etiqueta,
        texto,
        horas,
        autor,
      });
      aviso('Alerta publicada', `Se ve arriba de la app por ${horas} h. Compártela por WhatsApp.`);
      compartirAlertaWhatsApp(nueva);
    } catch (e) {
      aviso('Error', errorPermiso(e));
    } finally {
      setGuardando(false);
    }
  };

  const apagar = async () => {
    setGuardando(true);
    try {
      await apagarAlerta(autor);
    } catch (e) {
      aviso('Error', errorPermiso(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>⛈️ Alerta del pueblo</Text>
      {alerta ? (
        <View style={s.activa}>
          <Text style={s.activaTxt}>
            🟢 ACTIVA: {infoTipoAlerta(alerta.tipo).emoji} {alerta.titulo} · publicada{' '}
            {haceCuantoMs(alerta.creadaEn)} · vence en{' '}
            {Math.max(0, Math.round((alerta.venceEn - Date.now()) / 3600000))} h
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <Pressable onPress={() => compartirAlertaWhatsApp(alerta)} style={[s.btn, { backgroundColor: '#16a34a' }]}>
              <Text style={s.btnTxt}>📲 Avisar por WhatsApp</Text>
            </Pressable>
            <Pressable onPress={apagar} disabled={guardando} style={[s.btn, { backgroundColor: '#6b7280' }]}>
              <Text style={s.btnTxt}>Apagar</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={s.sub}>No hay alerta activa. Publica una cuando llueva, se vaya la luz o se corte una trocha.</Text>
      )}

      <Text style={s.label}>Tipo</Text>
      <View style={s.chips}>
        {TIPOS_ALERTA.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => setTipo(t.id)}
            style={[s.chip, tipo === t.id && s.chipActivo]}
          >
            <Text style={[s.chipTxt, tipo === t.id && { color: '#fff' }]}>
              {t.emoji} {t.etiqueta}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={s.label}>Nivel</Text>
      <View style={s.chips}>
        {(
          [
            { id: 'aviso', label: '🟡 Aviso' },
            { id: 'urgente', label: '🔴 Urgente' },
          ] as const
        ).map((n) => (
          <Pressable key={n.id} onPress={() => setNivel(n.id)} style={[s.chip, nivel === n.id && s.chipActivo]}>
            <Text style={[s.chipTxt, nivel === n.id && { color: '#fff' }]}>{n.label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={s.label}>Título corto</Text>
      <TextInput
        value={titulo}
        onChangeText={setTitulo}
        placeholder={infoTipoAlerta(tipo).etiqueta}
        placeholderTextColor="#9ca3af"
        maxLength={80}
        style={s.input}
      />
      <Text style={s.label}>Qué pasa y qué hacer</Text>
      <TextInput
        value={texto}
        onChangeText={setTexto}
        placeholder={infoTipoAlerta(tipo).ejemplo}
        placeholderTextColor="#9ca3af"
        maxLength={400}
        multiline
        style={[s.input, { minHeight: 80, textAlignVertical: 'top' }]}
      />

      <Text style={s.label}>Se apaga sola en</Text>
      <View style={s.chips}>
        {DURACIONES.map((h) => (
          <Pressable key={h} onPress={() => setHoras(h)} style={[s.chip, horas === h && s.chipActivo]}>
            <Text style={[s.chipTxt, horas === h && { color: '#fff' }]}>{h} h</Text>
          </Pressable>
        ))}
      </View>

      <Pressable onPress={publicar} disabled={guardando} style={[s.btnGrande, guardando && { opacity: 0.6 }]}>
        {guardando ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={s.btnGrandeTxt}>{alerta ? 'Actualizar alerta' : 'Publicar alerta'}</Text>
        )}
      </Pressable>
    </View>
  );
}

function EditorServicios({ autor }: { autor: string }) {
  const servicios = useServiciosPueblo(true);
  const [lista, setLista] = useState<ServicioPueblo[]>([]);
  const [editado, setEditado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const firma = JSON.stringify(servicios);

  // Mientras no edites, el formulario sigue lo guardado (llega unos segundos después de abrir)
  useEffect(() => {
    if (!editado) setLista(servicios.filter((x) => !x.fijo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, editado]);

  const cambiar = (id: string, campo: keyof ServicioPueblo, valor: string) => {
    setEditado(true);
    setLista((l) => l.map((x) => (x.id === id ? { ...x, [campo]: valor } : x)));
  };

  const agregar = () => {
    setEditado(true);
    setLista((l) => [
      ...l,
      { id: `local-${Date.now().toString(36)}`, nombre: '', telefono: '', categoria: 'servicios' },
    ]);
  };

  const quitar = (id: string) => {
    setEditado(true);
    setLista((l) => l.filter((x) => x.id !== id));
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      await guardarServiciosLocales(lista, autor);
      setEditado(false);
      aviso('Guardado', 'Los vecinos ya ven los números con número cargado. Los vacíos no se muestran.');
    } catch (e) {
      aviso('Error', errorPermiso(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>📇 Servicios del Pueblo</Text>
      <Text style={s.sub}>
        105, 116 y 106 ya vienen incluidos. Completa los números locales: los que queden vacíos no se
        muestran a los vecinos.
      </Text>

      {lista.map((x) => (
        <View key={x.id} style={s.servicio}>
          <TextInput
            value={x.nombre}
            onChangeText={(v) => cambiar(x.id, 'nombre', v)}
            placeholder="Nombre (ej: Posta de CP3)"
            placeholderTextColor="#9ca3af"
            style={s.input}
          />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            <TextInput
              value={x.telefono}
              onChangeText={(v) => cambiar(x.id, 'telefono', v)}
              placeholder="Teléfono"
              placeholderTextColor="#9ca3af"
              keyboardType="phone-pad"
              style={[s.input, { flex: 1, minWidth: 0 }]}
            />
            <Pressable onPress={() => quitar(x.id)} style={s.btnQuitar}>
              <Text style={{ color: '#991b1b', fontWeight: '900' }}>Quitar</Text>
            </Pressable>
          </View>
          <TextInput
            value={x.nota || ''}
            onChangeText={(v) => cambiar(x.id, 'nota', v)}
            placeholder="Nota (opcional, ej: atiende 24 h)"
            placeholderTextColor="#9ca3af"
            style={[s.input, { marginTop: 6 }]}
          />
          <View style={[s.chips, { marginTop: 6 }]}>
            {CATEGORIAS_SERVICIO.filter((c) => c.id !== 'emergencia').map((c) => (
              <Pressable
                key={c.id}
                onPress={() => cambiar(x.id, 'categoria', c.id as CategoriaServicio)}
                style={[s.chipMini, x.categoria === c.id && s.chipActivo]}
              >
                <Text style={[s.chipMiniTxt, x.categoria === c.id && { color: '#fff' }]}>{c.etiqueta}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      <Pressable onPress={agregar} style={s.btnAgregar}>
        <Text style={s.btnAgregarTxt}>+ Agregar otro número</Text>
      </Pressable>
      <Pressable onPress={guardar} disabled={guardando} style={[s.btnGrande, guardando && { opacity: 0.6 }]}>
        {guardando ? <ActivityIndicator color="#fff" /> : <Text style={s.btnGrandeTxt}>Guardar números</Text>}
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  caja: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  titulo: { fontSize: 17, fontWeight: '900', color: '#111827' },
  sub: { fontSize: 13, color: '#6b7280', marginTop: 4, marginBottom: 6, lineHeight: 18 },
  activa: { backgroundColor: '#ecfdf5', borderRadius: 12, padding: 10, marginTop: 8 },
  activaTxt: { fontSize: 13, color: '#065f46', fontWeight: '800' },
  label: { fontSize: 13, fontWeight: '800', color: '#374151', marginTop: 12, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  chipActivo: { backgroundColor: '#111827', borderColor: '#111827' },
  chipTxt: { fontSize: 13, fontWeight: '800', color: '#374151' },
  chipMini: {
    paddingHorizontal: 8,
    minHeight: 32,
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#f3f4f6',
  },
  chipMiniTxt: { fontSize: 11, fontWeight: '800', color: '#374151' },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
    backgroundColor: '#fff',
  },
  btn: { flex: 1, minHeight: 44, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  btnTxt: { color: '#fff', fontWeight: '900', fontSize: 13 },
  btnGrande: {
    marginTop: 14,
    backgroundColor: '#059669',
    minHeight: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnGrandeTxt: { color: '#fff', fontWeight: '900', fontSize: 16 },
  servicio: { backgroundColor: '#f9fafb', borderRadius: 12, padding: 10, marginTop: 10 },
  btnQuitar: {
    backgroundColor: '#fee2e2',
    borderRadius: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  btnAgregar: {
    marginTop: 10,
    borderWidth: 1.5,
    borderColor: '#059669',
    borderStyle: 'dashed',
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnAgregarTxt: { color: '#059669', fontWeight: '900' },
});
