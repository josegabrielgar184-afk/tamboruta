import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  detectarNavegador,
  estaInstalada,
  lanzarInstalacion,
  obtenerAvisoInstalacion,
  urlAbrirEnChrome,
  type InfoNavegador,
} from '@/lib/pwa';

/**
 * Banner "📲 Instalar TamboRuta en tu celular" (solo en la versión web).
 *
 * - Chrome Android con aviso disponible → botón "Instalar" de un toque.
 * - iPhone o navegadores sin instalación directa → guía de 2 pasos.
 * - Navegador interno de WhatsApp/Facebook (ahí NO se puede instalar) → primero "Abrir en Chrome/Safari".
 * - Desaparece si ya está instalada. Si el vecino lo cierra, vuelve a los 3 días.
 */

type Modo = 'oculto' | 'instalar' | 'guia_android' | 'guia_ios' | 'navegador_interno' | 'listo';

const CLAVE_CERRADO = 'tr_banner_instalar_cerrado';
const CLAVE_INSTALADA = 'tr_app_instalada';
const DIAS_SILENCIO = 3;

function leerLocal(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

function guardarLocal(clave: string, valor: string) {
  try {
    localStorage.setItem(clave, valor);
  } catch {}
}

function cerradoRecientemente(): boolean {
  const ts = Number(leerLocal(CLAVE_CERRADO) || 0);
  return ts > 0 && Date.now() - ts < DIAS_SILENCIO * 24 * 60 * 60 * 1000;
}

function modoInicial(info: InfoNavegador): Modo {
  if (!info.esWeb || estaInstalada() || cerradoRecientemente()) return 'oculto';
  if (info.enNavegadorInterno) return 'navegador_interno';
  if (obtenerAvisoInstalacion()) return 'instalar';
  // En la computadora solo mostramos el botón si Chrome lo ofrece
  if (!info.esMovil) return 'oculto';
  if (leerLocal(CLAVE_INSTALADA) === '1') return 'oculto';
  if (info.so === 'ios') return 'guia_ios';
  return 'oculto'; // Android: esperamos unos segundos el aviso de Chrome antes de mostrar la guía
}

export default function BannerInstalar({ oculto = false }: { oculto?: boolean }) {
  const [info] = useState<InfoNavegador>(() => detectarNavegador());
  const [modo, setModo] = useState<Modo>(() => modoInicial(info));
  const [verPasos, setVerPasos] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!info.esWeb || typeof window === 'undefined') return;
    if (estaInstalada() || cerradoRecientemente()) return;

    const alSerInstalable = () => {
      setModo((m) => (m === 'navegador_interno' || m === 'listo' ? m : 'instalar'));
    };
    const alInstalarse = () => {
      guardarLocal(CLAVE_INSTALADA, '1');
      setModo('listo');
    };
    window.addEventListener('tr-instalable', alSerInstalable);
    window.addEventListener('appinstalled', alInstalarse);

    // Android sin aviso de Chrome (Samsung Internet, Firefox, Huawei…): guía manual
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (info.so === 'android' && !info.enNavegadorInterno && leerLocal(CLAVE_INSTALADA) !== '1') {
      timer = setTimeout(() => {
        setModo((m) => (m === 'oculto' && !obtenerAvisoInstalacion() ? 'guia_android' : m));
      }, 3500);
    }

    return () => {
      window.removeEventListener('tr-instalable', alSerInstalable);
      window.removeEventListener('appinstalled', alInstalarse);
      if (timer) clearTimeout(timer);
    };
  }, [info]);

  // "¡Listo!" se muestra unos segundos y desaparece
  useEffect(() => {
    if (modo !== 'listo') return;
    const t = setTimeout(() => setModo('oculto'), 5000);
    return () => clearTimeout(t);
  }, [modo]);

  if (Platform.OS !== 'web' || modo === 'oculto' || oculto) return null;

  const cerrar = () => {
    guardarLocal(CLAVE_CERRADO, String(Date.now()));
    setModo('oculto');
  };

  const instalar = async () => {
    const r = await lanzarInstalacion();
    if (r === 'aceptada') setModo('listo');
    else if (r === 'rechazada') cerrar();
    else setModo(info.so === 'ios' ? 'guia_ios' : 'guia_android');
  };

  const copiarEnlace = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    try {
      await (navigator as any).clipboard.writeText(url);
      setAviso('✅ Enlace copiado. Pégalo en Chrome o Safari.');
    } catch {
      if (typeof window !== 'undefined') window.prompt('Copia este enlace y pégalo en Chrome:', url);
    }
  };

  const abrirEnChrome = () => {
    const url = urlAbrirEnChrome();
    if (url && typeof window !== 'undefined') window.location.href = url;
  };

  if (modo === 'listo') {
    return (
      <View style={[s.caja, { backgroundColor: '#ecfdf5', borderColor: '#6ee7b7' }]}>
        <Text style={[s.titulo, { color: '#065f46' }]}>✅ ¡Listo! TamboRuta ya está en tu celular</Text>
        <Text style={[s.sub, { color: '#047857' }]}>Búscala en tu pantalla de inicio con el ícono amarillo.</Text>
      </View>
    );
  }

  // --- Dentro de WhatsApp / Facebook: primero hay que salir a Chrome o Safari ---
  if (modo === 'navegador_interno') {
    const esIOS = info.so === 'ios';
    const navegador = esIOS ? 'Safari' : 'Chrome';
    return (
      <View style={s.caja}>
        <View style={s.fila}>
          <Text style={s.emoji}>📲</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.titulo}>Instala TamboRuta en tu celular</Text>
            <Text style={s.sub}>
              Estás dentro de {info.nombreNavegadorInterno}. Para instalarla, ábrela en {navegador}.
            </Text>
          </View>
          <Pressable onPress={cerrar} hitSlop={12} style={s.btnCerrar} accessibilityLabel="Cerrar">
            <Text style={s.txtCerrar}>✕</Text>
          </Pressable>
        </View>

        <View style={s.pasos}>
          {esIOS ? (
            <>
              <Text style={s.paso}>1️⃣ Toca los 3 puntitos ··· o la brújula 🧭</Text>
              <Text style={s.paso}>2️⃣ Elige «Abrir en Safari»</Text>
            </>
          ) : (
            <>
              <Text style={s.paso}>1️⃣ Toca los 3 puntitos ⋮ (arriba a la derecha)</Text>
              <Text style={s.paso}>2️⃣ Elige «Abrir en Chrome» o «Abrir en el navegador»</Text>
            </>
          )}
        </View>

        <View style={s.filaBotones}>
          {!esIOS && (
            <Pressable onPress={abrirEnChrome} style={s.btnPrincipal}>
              <Text style={s.txtPrincipal}>Abrir en Chrome</Text>
            </Pressable>
          )}
          <Pressable onPress={copiarEnlace} style={s.btnSecundario}>
            <Text style={s.txtSecundario}>🔗 Copiar enlace</Text>
          </Pressable>
        </View>
        {aviso && <Text style={s.aviso}>{aviso}</Text>}
      </View>
    );
  }

  // --- Chrome / Safari normales ---
  const esGuia = modo === 'guia_android' || modo === 'guia_ios';
  return (
    <View style={s.caja}>
      <View style={s.fila}>
        <Text style={s.emoji}>📲</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.titulo}>Instalar TamboRuta en tu celular</Text>
          <Text style={s.sub}>Ábrela con un toque, como WhatsApp. Ocupa casi nada.</Text>
        </View>
        {modo === 'instalar' ? (
          <Pressable onPress={instalar} style={s.btnPrincipal}>
            <Text style={s.txtPrincipal}>Instalar</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => setVerPasos((v) => !v)} style={s.btnPrincipal}>
            <Text style={s.txtPrincipal}>{verPasos ? 'Ocultar' : '¿Cómo?'}</Text>
          </Pressable>
        )}
        <Pressable onPress={cerrar} hitSlop={12} style={s.btnCerrar} accessibilityLabel="Cerrar">
          <Text style={s.txtCerrar}>✕</Text>
        </Pressable>
      </View>

      {esGuia && verPasos && (
        <View style={s.pasos}>
          {modo === 'guia_ios' ? (
            <>
              <Text style={s.paso}>1️⃣ Toca Compartir ⬆️ (el cuadrito con flecha, abajo)</Text>
              <Text style={s.paso}>2️⃣ Baja y elige «Agregar a inicio» ➕</Text>
            </>
          ) : (
            <>
              <Text style={s.paso}>1️⃣ Toca los 3 puntitos ⋮ (arriba a la derecha)</Text>
              <Text style={s.paso}>2️⃣ Elige «Instalar app» o «Agregar a pantalla principal»</Text>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  caja: {
    marginHorizontal: 20,
    marginBottom: 8,
    backgroundColor: '#111827',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1f2937',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emoji: { fontSize: 24 },
  titulo: { color: '#ffffff', fontSize: 14, fontWeight: '900' },
  sub: { color: '#d1d5db', fontSize: 12, fontWeight: '600', marginTop: 2 },
  btnPrincipal: {
    backgroundColor: '#f59e0b',
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  txtPrincipal: { color: '#111827', fontWeight: '900', fontSize: 14 },
  btnSecundario: {
    borderWidth: 1,
    borderColor: '#4b5563',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  txtSecundario: { color: '#f9fafb', fontWeight: '800', fontSize: 13 },
  btnCerrar: { paddingHorizontal: 4, minHeight: 32, justifyContent: 'center' },
  txtCerrar: { color: '#9ca3af', fontSize: 16, fontWeight: '800' },
  pasos: {
    marginTop: 8,
    backgroundColor: '#1f2937',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  paso: { color: '#f9fafb', fontSize: 13, fontWeight: '700' },
  filaBotones: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  aviso: { color: '#6ee7b7', fontSize: 12, fontWeight: '700', marginTop: 6 },
});
