import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sendPasswordResetEmail } from 'firebase/auth';
import { CheckCircle, ShieldCheck, Phone, Eye, EyeOff } from '@/components/iconos';
import { auth } from '@/lib/firebase';
import { useAuthStore } from '@/store/useAuthStore';
import { tomarRutaRetorno } from '@/lib/navegacion';
import { registrarMetrica, type RolMetrica } from '@/lib/metricas';
import { marcarPasoEmbudo } from '@/lib/embudo';
import { detectarNavegador, urlAbrirEnChrome } from '@/lib/pwa';
import {
  correoInternoDeCelular,
  correoParaEntrar,
  esCorreoValido,
  normalizarCelularPe,
  problemaConClave,
} from '@/lib/acceso';

/**
 * Entrar / Crear cuenta.
 * - Crear cuenta: nombre + celular + clave de 6 números (correo opcional). Sin Gmail obligatorio.
 * - Entrar: celular (o correo, para cuentas antiguas) + clave.
 * - Google solo donde funciona: en Chrome/Safari. Dentro de Facebook, WhatsApp o TikTok
 *   Google bloquea su ventana, así que ahí se ofrece el celular o "Abrir en Chrome".
 */

const CLAVE_YA_TUVO_CUENTA = 'tr_ya_tuvo_cuenta';

function mostrarAlerta(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}: ${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

function mapearRolMetrica(rol?: string): RolMetrica {
  if (rol === 'chofer') return 'chofer';
  if (rol === 'tienda' || rol === 'vendedor') return 'vendedor';
  if (rol === 'admin' || rol === 'super_admin' || rol === 'superadmin') return 'admin';
  return 'cliente';
}

export default function LoginScreen() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const registrar = useAuthStore((s) => s.registrar);
  const loginConGoogle = useAuthStore((s: any) => s.loginConGoogle);
  const loading = useAuthStore((s) => s.loading);

  const [info] = useState(() => detectarNavegador());
  // Google con ventana emergente solo funciona en un navegador normal (no en la app nativa
  // ni dentro de Facebook/WhatsApp/TikTok)
  const googleDisponible = info.esWeb && !info.enNavegadorInterno;

  const [modo, setModo] = useState<'login' | 'registro'>('registro');
  const [identificador, setIdentificador] = useState(''); // celular o correo (Entrar)
  const [clave, setClave] = useState('');
  const [verClave, setVerClave] = useState(false);
  const [nombre, setNombre] = useState('');
  const [celular, setCelular] = useState('');
  const [correo, setCorreo] = useState('');
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    marcarPasoEmbudo('cuenta_vista');
    if (info.enNavegadorInterno) marcarPasoEmbudo('navegador_interno');
    // Si en este celular ya hubo una cuenta, abrimos directo en "Entrar"
    AsyncStorage.getItem(CLAVE_YA_TUVO_CUENTA)
      .then((v) => {
        if (v === '1') setModo('login');
      })
      .catch(() => {});
  }, [info]);

  const cambiarModo = (m: 'login' | 'registro') => {
    setModo(m);
    setError(null);
    setAviso(null);
    setClave('');
  };

  const terminar = async (paso: 'registro' | 'ingreso') => {
    marcarPasoEmbudo(paso);
    AsyncStorage.setItem(CLAVE_YA_TUVO_CUENTA, '1').catch(() => {});
    const u = (useAuthStore.getState() as any)?.user;
    registrarMetrica('visita_sesion', false, true, mapearRolMetrica(u?.rol));
    router.replace((tomarRutaRetorno() || '/(tabs)') as any);
  };

  const mostrarMarcoLegal = () => {
    mostrarAlerta(
      'Términos y Seguridad Comunal',
      '1. Intermediario Tecnológico: TamboRuta conecta vecinos, comercios y transportistas independientes en Tambogrande y sus caseríos.\n\n' +
        '2. Uso de Plataforma: Las suscripciones son exclusivamente por el uso del software y visibilidad digital; no se cobran cupos en paraderos físicos.\n\n' +
        '3. Verificación: Los datos y documentos se solicitan como filtro interno de seguridad vecinal. Verifica siempre la placa antes de abordar.\n\n' +
        '4. Anti-estafa: Me comprometo a no estafar, no publicar datos falsos y respetar a los vecinos.'
    );
  };

  const handleGoogle = async () => {
    setError(null);
    registrarMetrica('clic_login_google', true, false, 'invitado');
    if (!loginConGoogle) return;
    try {
      await loginConGoogle();
      await terminar('ingreso');
    } catch (e: any) {
      setError(mensajeAuth(e));
    }
  };

  const handleInvitado = () => {
    registrarMetrica('visita_sesion', true, true, 'invitado');
    router.replace((tomarRutaRetorno() || '/(tabs)') as any);
  };

  const crearCuenta = async () => {
    const nombreLimpio = nombre.trim();
    if (nombreLimpio.length < 2) {
      setError('Escribe tu nombre.');
      return;
    }
    const cel = normalizarCelularPe(celular);
    if (!cel) {
      setError('Escribe tu celular de 9 números (empieza con 9).');
      return;
    }
    const problema = problemaConClave(clave, cel);
    if (problema) {
      setError(problema);
      return;
    }
    const correoLimpio = correo.trim();
    if (correoLimpio && !esCorreoValido(correoLimpio)) {
      setError('El correo no parece válido. Puedes dejarlo vacío.');
      return;
    }
    if (!acepta) {
      setError('Marca la casilla de términos y normas anti-estafa para continuar.');
      return;
    }
    try {
      await registrar(correoInternoDeCelular(cel), clave, {
        nombre: nombreLimpio,
        celular: cel,
        caserio: '',
        correoContacto: correoLimpio || undefined,
      });
      await terminar('registro');
    } catch (e: any) {
      setError(mensajeAuth(e, true));
    }
  };

  const entrar = async () => {
    const correoAuth = correoParaEntrar(identificador);
    if (!correoAuth) {
      setError('Escribe tu celular de 9 números (o el correo con el que te registraste).');
      return;
    }
    if (!clave) {
      setError('Escribe tu clave.');
      return;
    }
    try {
      await login(correoAuth, clave);
      await terminar('ingreso');
    } catch (e: any) {
      setError(mensajeAuth(e, false, identificador.includes('@')));
    }
  };

  const handleSubmit = async () => {
    setError(null);
    setAviso(null);
    if (modo === 'registro') await crearCuenta();
    else await entrar();
  };

  const olvideClave = async () => {
    setError(null);
    setAviso(null);
    const t = identificador.trim();
    if (t.includes('@') && esCorreoValido(t)) {
      try {
        await sendPasswordResetEmail(auth, t.toLowerCase());
        setAviso('Te enviamos un correo para crear una clave nueva. Revisa también "Spam".');
      } catch (e: any) {
        setError(mensajeAuth(e));
      }
      return;
    }
    setAviso(
      'Si entras con tu celular, pide ayuda a un administrador de TamboRuta para recuperar tu cuenta. ' +
        'Si te registraste con correo, escribe tu correo arriba y vuelve a tocar "¿Olvidaste tu clave?".'
    );
  };

  const abrirEnChrome = () => {
    const url = urlAbrirEnChrome();
    if (url && typeof window !== 'undefined') window.location.href = url;
  };

  const esCelularEnLogin = !identificador.includes('@');

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      style={{ flex: 1, backgroundColor: '#f9fafb' }}
    >
      <ScrollView
        contentContainerStyle={{ padding: 24, paddingTop: 40, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ alignItems: 'center', marginBottom: 18 }}>
          <View
            style={{
              width: 60,
              height: 60,
              borderRadius: 18,
              backgroundColor: '#059669',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <ShieldCheck color="#fff" size={30} />
          </View>
          <Text style={{ fontSize: 26, fontWeight: '800', color: '#111827' }}>TamboRuta</Text>
          <Text style={{ fontSize: 14, color: '#6b7280', marginTop: 2, textAlign: 'center' }}>
            Mototaxis, tiendas y novedades del pueblo
          </Text>
        </View>

        {/* Pestañas */}
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: '#e5e7eb',
            borderRadius: 14,
            padding: 4,
            marginBottom: 16,
          }}
        >
          {(['registro', 'login'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => cambiarModo(m)}
              style={{
                flex: 1,
                paddingVertical: 11,
                borderRadius: 10,
                alignItems: 'center',
                backgroundColor: modo === m ? '#fff' : 'transparent',
              }}
            >
              <Text
                style={{ fontWeight: '800', color: modo === m ? '#059669' : '#6b7280', fontSize: 15 }}
              >
                {m === 'registro' ? 'Crear cuenta' : 'Ya tengo cuenta'}
              </Text>
            </Pressable>
          ))}
        </View>

        {modo === 'registro' ? (
          <>
            <View
              style={{
                backgroundColor: '#ecfdf5',
                borderRadius: 14,
                padding: 12,
                borderWidth: 1,
                borderColor: '#a7f3d0',
                marginBottom: 14,
              }}
            >
              <Text style={{ color: '#065f46', fontWeight: '800', fontSize: 13 }}>
                ✅ Solo tu nombre, tu celular y una clave de 6 números. Sin correo.
              </Text>
            </View>
            <Campo label="Tu nombre" value={nombre} onChange={setNombre} placeholder="Ej: Rosa Chunga" />
            <Campo
              label="Tu celular"
              value={celular}
              onChange={setCelular}
              placeholder="9XX XXX XXX"
              icon={<Phone color="#9ca3af" size={18} />}
              keyboardType="phone-pad"
              autoCapitalize="none"
              maxLength={15}
            />
            <CampoClave
              label="Inventa una clave de 6 números"
              value={clave}
              onChange={(v) => setClave(v.replace(/\D/g, '').slice(0, 6))}
              ver={verClave}
              onVer={() => setVerClave((v) => !v)}
              soloNumeros
            />
            <Campo
              label="Correo (opcional)"
              value={correo}
              onChange={setCorreo}
              placeholder="Puedes dejarlo vacío"
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <CheckLegal
              texto="Acepto los términos y las normas anti-estafa (toca para leer)"
              marcado={acepta}
              onToggle={() => setAcepta((v) => !v)}
              onPressTexto={mostrarMarcoLegal}
            />
          </>
        ) : (
          <>
            <Campo
              label="Tu celular (o correo)"
              value={identificador}
              onChange={setIdentificador}
              placeholder="9XX XXX XXX"
              icon={<Phone color="#9ca3af" size={18} />}
              keyboardType={identificador.includes('@') ? 'email-address' : 'phone-pad'}
              autoCapitalize="none"
            />
            <CampoClave
              label="Tu clave"
              value={clave}
              onChange={setClave}
              ver={verClave}
              onVer={() => setVerClave((v) => !v)}
              soloNumeros={esCelularEnLogin}
            />
            <Pressable onPress={olvideClave} hitSlop={8} style={{ alignSelf: 'flex-end', marginTop: -6 }}>
              <Text style={{ color: '#059669', fontWeight: '700', fontSize: 13 }}>
                ¿Olvidaste tu clave?
              </Text>
            </Pressable>
          </>
        )}

        {error && (
          <View
            style={{
              marginTop: 14,
              backgroundColor: '#fef2f2',
              borderRadius: 12,
              padding: 12,
              borderLeftWidth: 4,
              borderLeftColor: '#ef4444',
            }}
          >
            <Text style={{ color: '#b91c1c', fontSize: 14 }}>{error}</Text>
          </View>
        )}
        {aviso && (
          <View
            style={{
              marginTop: 14,
              backgroundColor: '#eff6ff',
              borderRadius: 12,
              padding: 12,
              borderLeftWidth: 4,
              borderLeftColor: '#3b82f6',
            }}
          >
            <Text style={{ color: '#1e3a8a', fontSize: 14 }}>{aviso}</Text>
          </View>
        )}

        <Pressable
          onPress={handleSubmit}
          disabled={loading}
          style={{
            backgroundColor: loading ? '#a7f3d0' : '#059669',
            paddingVertical: 16,
            borderRadius: 16,
            alignItems: 'center',
            marginTop: 20,
          }}
        >
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>
            {loading ? 'Un momento…' : modo === 'login' ? 'Entrar' : 'Crear mi cuenta gratis'}
          </Text>
        </Pressable>

        {/* Google: solo donde funciona */}
        {googleDisponible ? (
          <>
            <Text style={{ textAlign: 'center', color: '#9ca3af', marginVertical: 14, fontWeight: '700' }}>
              — o —
            </Text>
            <Pressable
              onPress={handleGoogle}
              disabled={loading}
              style={{
                backgroundColor: '#fff',
                borderWidth: 1.5,
                borderColor: '#d1d5db',
                paddingVertical: 13,
                borderRadius: 16,
                alignItems: 'center',
                flexDirection: 'row',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: '900', color: '#111827' }}>G</Text>
              <Text style={{ color: '#111827', fontWeight: '800', fontSize: 15 }}>
                Continuar con Google
              </Text>
            </Pressable>
          </>
        ) : info.enNavegadorInterno ? (
          <View
            style={{
              marginTop: 16,
              backgroundColor: '#fffbeb',
              borderRadius: 14,
              padding: 12,
              borderWidth: 1,
              borderColor: '#fde68a',
              gap: 8,
            }}
          >
            <Text style={{ color: '#92400e', fontSize: 13, fontWeight: '700' }}>
              Estás dentro de {info.nombreNavegadorInterno}. Aquí Google no deja entrar: usa tu celular
              arriba, o abre TamboRuta en {info.so === 'ios' ? 'Safari' : 'Chrome'} para entrar con Google.
            </Text>
            {info.so === 'android' && (
              <Pressable
                onPress={abrirEnChrome}
                style={{
                  borderWidth: 1,
                  borderColor: '#d97706',
                  borderRadius: 10,
                  minHeight: 40,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#92400e', fontWeight: '800' }}>Abrir en Chrome</Text>
              </Pressable>
            )}
          </View>
        ) : null}

        {/* Seguir mirando sin cuenta */}
        <Pressable
          onPress={handleInvitado}
          style={{
            paddingVertical: 12,
            borderRadius: 12,
            alignItems: 'center',
            marginTop: 16,
            backgroundColor: '#ecfdf5',
            borderWidth: 1,
            borderColor: '#a7f3d0',
          }}
        >
          <Text style={{ color: '#065f46', fontWeight: '800', fontSize: 13 }}>
            👀 Seguir mirando sin cuenta
          </Text>
        </Pressable>

        <Text
          onPress={mostrarMarcoLegal}
          style={{ textAlign: 'center', color: '#6b7280', fontSize: 12, marginTop: 18, lineHeight: 18 }}
        >
          Al continuar confirmas ser mayor de 18 años.{'\n'}
          TamboRuta actúa solo como intermediario tecnológico.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Campo({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  autoCapitalize,
  icon,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'phone-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words';
  icon?: React.ReactNode;
  maxLength?: number;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontSize: 14, fontWeight: '700', color: '#374151', marginBottom: 6 }}>{label}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#fff',
          borderRadius: 14,
          paddingHorizontal: 14,
          borderWidth: 1,
          borderColor: '#e5e7eb',
        }}
      >
        {icon && <View style={{ marginRight: 8 }}>{icon}</View>}
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor="#9ca3af"
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize ?? 'words'}
          maxLength={maxLength}
          style={{ flex: 1, paddingVertical: 14, fontSize: 17, color: '#111827' }}
        />
      </View>
    </View>
  );
}

function CampoClave({
  label,
  value,
  onChange,
  ver,
  onVer,
  soloNumeros,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  ver: boolean;
  onVer: () => void;
  soloNumeros?: boolean;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontSize: 14, fontWeight: '700', color: '#374151', marginBottom: 6 }}>{label}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#fff',
          borderRadius: 14,
          paddingHorizontal: 14,
          borderWidth: 1,
          borderColor: '#e5e7eb',
        }}
      >
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={soloNumeros ? '6 números' : '••••••'}
          placeholderTextColor="#9ca3af"
          secureTextEntry={!ver}
          keyboardType={soloNumeros ? 'number-pad' : 'default'}
          inputMode={soloNumeros ? 'numeric' : 'text'}
          autoCapitalize="none"
          maxLength={soloNumeros ? 6 : 64}
          style={{
            flex: 1,
            minWidth: 0,
            paddingVertical: 14,
            fontSize: value ? 20 : 16,
            letterSpacing: soloNumeros && value ? 6 : 0,
            color: '#111827',
          }}
        />
        <Pressable onPress={onVer} style={{ padding: 6 }} accessibilityLabel="Mostrar clave">
          {ver ? <EyeOff color="#6b7280" size={20} /> : <Eye color="#6b7280" size={20} />}
        </Pressable>
      </View>
    </View>
  );
}

function CheckLegal({
  texto,
  marcado,
  onToggle,
  onPressTexto,
}: {
  texto: string;
  marcado: boolean;
  onToggle: () => void;
  onPressTexto?: () => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 }}>
      <Pressable
        onPress={onToggle}
        hitSlop={10}
        style={{
          width: 28,
          height: 28,
          borderRadius: 8,
          borderWidth: 2,
          borderColor: marcado ? '#059669' : '#9ca3af',
          backgroundColor: marcado ? '#059669' : '#fff',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        {marcado && <CheckCircle color="#fff" size={18} />}
      </Pressable>
      <Pressable onPress={onPressTexto || onToggle} style={{ flex: 1 }}>
        <Text style={{ color: '#374151', fontSize: 13 }}>{texto}</Text>
      </Pressable>
    </View>
  );
}

function mensajeAuth(e: any, enRegistro = false, conCorreo = false): string {
  const code = String(e?.code ?? '');
  const msg = String(e?.message ?? '');
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request'))
    return 'Cerraste la ventana de Google antes de entrar.';
  if (
    code.includes('popup-blocked') ||
    code.includes('operation-not-supported') ||
    code.includes('web-storage-unsupported') ||
    msg.includes('disallowed_useragent')
  )
    return 'Google no funciona en este navegador. Entra con tu celular y clave, o abre TamboRuta en Chrome.';
  if (code.includes('email-already-in-use'))
    return enRegistro
      ? 'Ese celular ya tiene una cuenta. Toca "Ya tengo cuenta" y entra con tu clave.'
      : 'Esa cuenta ya existe.';
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found') ||
    code.includes('invalid-email')
  )
    return conCorreo
      ? 'Correo o clave incorrectos.'
      : 'Celular o clave incorrectos. Si te registraste con correo, escribe tu correo.';
  if (code.includes('too-many-requests'))
    return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  if (code.includes('weak-password')) return 'La clave debe tener 6 números.';
  if (code.includes('network-request-failed')) return 'Sin señal. Revisa tu internet e intenta de nuevo.';
  return 'Ocurrió un error. Intenta de nuevo.';
}
