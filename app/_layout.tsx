import { useEffect, useState } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, Text, ActivityIndicator } from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';
import { useAuthStore, APP_VERSION } from '@/store/useAuthStore';
import { db } from '@/lib/firebase';
import { registrarMetrica, type RolMetrica } from '@/lib/metricas';
import { ModalVersion, OfflineBanner, useConnectividad } from '@/components/Modales';
import { tomarRutaRetorno } from '@/lib/navegacion';
import { registrarServiceWorker } from '@/lib/notificaciones';
import { registrarVisitaUnica } from '@/lib/visitas';
import { configurarAudiencia } from '@/lib/audiencia';
import { esUsuarioStaff } from '@/lib/admin';
import '../global.css';

function compararVersiones(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] ?? 0;
    const dbb = pb[i] ?? 0;
    if (da > dbb) return 1;
    if (da < dbb) return -1;
  }
  return 0;
}

function mapearRolMetrica(rol?: string): RolMetrica {
  if (rol === 'chofer') return 'chofer';
  if (rol === 'tienda' || rol === 'vendedor') return 'vendedor';
  if (rol === 'admin' || rol === 'super_admin' || rol === 'superadmin') return 'admin';
  return 'cliente';
}

export default function RootLayout() {
  useFrameworkReady();
  const init = useAuthStore((s) => s.init);
  const inicializado = useAuthStore((s) => s.inicializado);
  const user = useAuthStore((s) => s.user);
  const segments = useSegments();
  const online = useConnectividad();

  const [versionOk, setVersionOk] = useState(true);
  const [versionMinima, setVersionMinima] = useState('1.0.0');
  const [forzarEntrada, setForzarEntrada] = useState(false);

  useEffect(() => {
    const unsub = init();
    // Seguro de arranque: nunca bloquear más de 2.5 segundos si la señal está lenta
    const timer = setTimeout(() => {
      setForzarEntrada(true);
    }, 2500);

    return () => {
      clearTimeout(timer);
      if (typeof unsub === 'function') unsub();
    };
  }, [init]);

  // Verificación de versión en segundo plano sin frenar el inicio de la app
  useEffect(() => {
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'config', 'app'));
        if (snap.exists()) {
          const min = (snap.data() as any).version_minima ?? '1.0.0';
          setVersionMinima(min);
          if (compararVersiones(APP_VERSION, min) < 0) {
            setVersionOk(false);
          }
        }
      } catch {}
    })();
  }, []);

  const listoParaEntrar = inicializado || forzarEntrada;

  // Web: service worker desde el arranque (permite instalar la app y abrirla sin señal)
  useEffect(() => {
    registrarServiceWorker();
  }, []);

  // Visita ÚNICA del día por celular. Espera a saber si hay sesión para no contar al staff.
  useEffect(() => {
    if (!inicializado) return;
    registrarVisitaUnica({ esStaff: esUsuarioStaff(user), conSesion: Boolean(user) });
    // 🟢 Conectados ahora + duración de sesión (máx. 1 escritura cada 3 min; el staff no se cuenta)
    configurarAudiencia(
      user ? { uid: (user as any).uid, nombre: (user as any).nombre, rol: (user as any).rol } : null,
      esUsuarioStaff(user)
    );
  }, [inicializado, user]);

  // Registrar visita por sesión una sola vez cuando ya cargó el estado de sesión (sin contar al staff)
  useEffect(() => {
    if (!listoParaEntrar) return;
    if (esUsuarioStaff(user)) return;
    const esInvitado = !user;
    const rol: RolMetrica = esInvitado ? 'invitado' : mapearRolMetrica((user as any)?.rol);
    registrarMetrica('visita_sesion', esInvitado, true, rol);
  }, [listoParaEntrar, user]);

  // Guardia automático de sesión: permite modo invitado en Rutas y Tienda
  useEffect(() => {
    if (!listoParaEntrar) return;
    const rootSegment = segments[0];
    const enAuth = rootSegment === '(auth)';
    // Públicas: Rutas, Tienda, tiendas compartidas y avisos compartidos (/t/<id>)
    const esRutaPublica =
      !rootSegment || rootSegment === '(tabs)' || rootSegment === 'tienda' || rootSegment === 't';

    if (!user && !enAuth && !esRutaPublica) {
      router.replace('/(auth)/login');
    } else if (user && enAuth) {
      // Si entró desde una tienda compartida, vuelve a esa tienda
      router.replace((tomarRutaRetorno() || '/(tabs)') as any);
    }
  }, [user, listoParaEntrar, segments]);

  if (!listoParaEntrar) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f9fafb' }}>
        <ActivityIndicator size="large" color="#059669" />
        <Text style={{ marginTop: 12, color: '#4b5563', fontWeight: '600' }}>Iniciando TamboRuta...</Text>
      </View>
    );
  }

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="viaje/[id]" />
        <Stack.Screen name="chat/mural/[id]" />
        <Stack.Screen name="chat/tienda/[id]" />
        <Stack.Screen name="tienda/[vendedorId]" />
        <Stack.Screen name="t/[id]" />
        <Stack.Screen name="(vendedor)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="+not-found" />
      </Stack>
      <OfflineBanner visible={!online} />
      <ModalVersion visible={!versionOk} versionMinima={versionMinima} onClose={() => setVersionOk(true)} />
      <StatusBar style="auto" />
    </>
  );
}