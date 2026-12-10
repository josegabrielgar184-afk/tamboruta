import { useState } from 'react';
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
import { CheckCircle, ShieldCheck, Phone, Eye, EyeOff } from 'lucide-react-native';
import { useAuthStore } from '@/store/useAuthStore';
import { tomarRutaRetorno } from '@/lib/navegacion';
import { registrarMetrica, type RolMetrica } from '@/lib/metricas';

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

  const [modo, setModo] = useState<'login' | 'registro'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [verPassword, setVerPassword] = useState(false);
  const [nombre, setNombre] = useState('');
  const [celular, setCelular] = useState('');
  const [caserio, setCaserio] = useState('');
  const [aceptaTerminos, setAceptaTerminos] = useState(false);
  const [aceptaAntiEstafa, setAceptaAntiEstafa] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mostrarMarcoLegal = () => {
    mostrarAlerta(
      'Términos y Seguridad Comunal',
      '1. Intermediario Tecnológico: TamboRuta conecta vecinos, comercios y transportistas independientes en Tambogrande y sus caseríos.\n\n' +
        '2. Uso de Plataforma: Las suscripciones son exclusivamente por el uso del software y visibilidad digital; no se cobran cupos en paraderos físicos.\n\n' +
        '3. Verificación: Los datos y documentos se solicitan como filtro interno de seguridad vecinal. Verifica siempre la placa antes de abordar.'
    );
  };

  const handleGoogle = async () => {
    setError(null);
    registrarMetrica('clic_login_google', true, false, 'invitado');
    if (!loginConGoogle) {
      setError('Falta configurar loginConGoogle en useAuthStore.');
      return;
    }
    try {
      await loginConGoogle();
      const u = (useAuthStore.getState() as any)?.user;
      registrarMetrica('visita_sesion', false, true, mapearRolMetrica(u?.rol));
      router.replace((tomarRutaRetorno() || '/(tabs)') as any);
    } catch (e: any) {
      setError(mensajeAuth(e));
    }
  };

  const handleInvitado = () => {
    registrarMetrica('visita_sesion', true, true, 'invitado');
    router.replace((tomarRutaRetorno() || '/(tabs)') as any);
  };

  const handleSubmit = async () => {
    setError(null);
    if (!email || !password) {
      setError('Completa correo y contraseña.');
      return;
    }
    if (modo === 'registro') {
      if (!nombre || !celular || !caserio) {
        setError('Completa todos los campos para registrarte.');
        return;
      }
      if (celular.replace(/\D/g, '').length < 6) {
        setError('El celular es obligatorio y debe ser válido.');
        return;
      }
      if (!aceptaTerminos || !aceptaAntiEstafa) {
        setError('Debes aceptar los Términos de uso y el compromiso anti-estafa.');
        return;
      }
      try {
        await registrar(email, password, { nombre, celular, caserio });
        const u = (useAuthStore.getState() as any)?.user;
        registrarMetrica('visita_sesion', false, true, mapearRolMetrica(u?.rol));
        router.replace((tomarRutaRetorno() || '/(tabs)') as any);
      } catch (e: any) {
        setError(mensajeAuth(e));
      }
      return;
    }
    try {
      await login(email, password);
      const u = (useAuthStore.getState() as any)?.user;
      registrarMetrica('visita_sesion', false, true, mapearRolMetrica(u?.rol));
      router.replace((tomarRutaRetorno() || '/(tabs)') as any);
    } catch (e: any) {
      setError(mensajeAuth(e));
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      style={{ flex: 1, backgroundColor: '#f9fafb' }}
    >
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 48, paddingBottom: 48 }}>
        <View style={{ alignItems: 'center', marginBottom: 24 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 20,
              backgroundColor: '#059669',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <ShieldCheck color="#fff" size={32} />
          </View>
          <Text style={{ fontSize: 28, fontWeight: '800', color: '#111827' }}>
            TamboRuta
          </Text>
          <Text style={{ fontSize: 15, color: '#6b7280', marginTop: 4, textAlign: 'center' }}>
            Transporte, tienda y comunidad local
          </Text>
        </View>

        {/* Botón rápido de Google en 1 toque */}
        <Pressable
          onPress={handleGoogle}
          disabled={loading}
          style={{
            backgroundColor: '#fff',
            borderWidth: 1.5,
            borderColor: '#d1d5db',
            paddingVertical: 14,
            borderRadius: 16,
            alignItems: 'center',
            marginBottom: 14,
            flexDirection: 'row',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 17, fontWeight: '900', color: '#111827' }}>G</Text>
          <Text style={{ color: '#111827', fontWeight: '800', fontSize: 15 }}>
            {loading ? 'Conectando...' : 'Continuar con Google'}
          </Text>
        </Pressable>

        {/* Seguir mirando sin cuenta */}
        <Pressable
          onPress={handleInvitado}
          style={{
            paddingVertical: 10,
            borderRadius: 12,
            alignItems: 'center',
            marginBottom: 18,
            backgroundColor: '#ecfdf5',
            borderWidth: 1,
            borderColor: '#a7f3d0',
          }}
        >
          <Text style={{ color: '#065f46', fontWeight: '800', fontSize: 13 }}>
            👀 Seguir viendo tiendas y rutas como invitado
          </Text>
        </Pressable>

        <View
          style={{
            flexDirection: 'row',
            backgroundColor: '#e5e7eb',
            borderRadius: 14,
            padding: 4,
            marginBottom: 20,
          }}
        >
          {(['login', 'registro'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => setModo(m)}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 10,
                alignItems: 'center',
                backgroundColor: modo === m ? '#fff' : 'transparent',
              }}
            >
              <Text
                style={{
                  fontWeight: '700',
                  color: modo === m ? '#059669' : '#6b7280',
                  fontSize: 15,
                }}
              >
                {m === 'login' ? 'Ingresar' : 'Registrarse'}
              </Text>
            </Pressable>
          ))}
        </View>

        {modo === 'registro' && (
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
                🎁 30 días gratis al crear tu cuenta en TamboRuta
              </Text>
            </View>
            <Campo
              label="Nombre completo"
              value={nombre}
              onChange={setNombre}
              placeholder="Tu nombre y apellido"
            />
            <Campo
              label="Celular"
              value={celular}
              onChange={setCelular}
              placeholder="999 999 999"
              icon={<Phone color="#9ca3af" size={18} />}
              keyboardType="phone-pad"
            />
            <Campo
              label="Caserío / zona"
              value={caserio}
              onChange={setCaserio}
              placeholder="Ej: San Martín CP3"
            />
          </>
        )}

        <Campo
          label="Correo electrónico"
          value={email}
          onChange={setEmail}
          placeholder="correo@ejemplo.com"
          keyboardType="email-address"
          autoCapitalize="none"
        />

        <View style={{ marginBottom: 14 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
            Contraseña
          </Text>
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
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry={!verPassword}
              autoCapitalize="none"
              style={{ flex: 1, paddingVertical: 14, fontSize: 16, color: '#111827' }}
            />
            <Pressable onPress={() => setVerPassword(!verPassword)} style={{ padding: 4 }}>
              {verPassword ? (
                <EyeOff color="#6b7280" size={20} />
              ) : (
                <Eye color="#6b7280" size={20} />
              )}
            </Pressable>
          </View>
        </View>

        {modo === 'registro' && (
          <View style={{ marginTop: 8, gap: 10 }}>
            <CheckLegal
              texto="Acepto los Términos de intermediación tecnológica (Toca para leer)"
              marcado={aceptaTerminos}
              onToggle={() => setAceptaTerminos((v) => !v)}
              onPressTexto={mostrarMarcoLegal}
            />
            <CheckLegal
              texto="Me comprometo con las normas anti-estafa y respeto vecinal"
              marcado={aceptaAntiEstafa}
              onToggle={() => setAceptaAntiEstafa((v) => !v)}
            />
          </View>
        )}

        {error && (
          <View
            style={{
              marginTop: 16,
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

        <Pressable
          onPress={handleSubmit}
          disabled={loading}
          style={{
            backgroundColor: loading ? '#a7f3d0' : '#059669',
            paddingVertical: 16,
            borderRadius: 16,
            alignItems: 'center',
            marginTop: 24,
          }}
        >
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>
            {loading
              ? 'Procesando...'
              : modo === 'login'
                ? 'Ingresar'
                : 'Crear cuenta (30 días gratis)'}
          </Text>
        </Pressable>

        <Text
          onPress={mostrarMarcoLegal}
          style={{
            textAlign: 'center',
            color: '#6b7280',
            fontSize: 12,
            marginTop: 20,
            lineHeight: 18,
          }}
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
  secureTextEntry,
  keyboardType,
  autoCapitalize,
  icon,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address' | 'phone-pad';
  autoCapitalize?: 'none' | 'sentences';
  icon?: React.ReactNode;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
        {label}
      </Text>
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
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize ?? 'sentences'}
          style={{ flex: 1, paddingVertical: 14, fontSize: 16, color: '#111827' }}
        />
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Pressable
        onPress={onToggle}
        style={{
          width: 24,
          height: 24,
          borderRadius: 7,
          borderWidth: 2,
          borderColor: marcado ? '#059669' : '#d1d5db',
          backgroundColor: marcado ? '#059669' : '#fff',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        {marcado && <CheckCircle color="#fff" size={16} />}
      </Pressable>
      <Pressable onPress={onPressTexto || onToggle} style={{ flex: 1 }}>
        <Text style={{ color: '#374151', fontSize: 13 }}>{texto}</Text>
      </Pressable>
    </View>
  );
}

function mensajeAuth(e: any): string {
  const code = e?.code ?? '';
  if (code.includes('popup-closed-by-user')) return 'Cerraste la ventana de Google antes de entrar.';
  if (code.includes('invalid-credential') || code.includes('wrong-password'))
    return 'Correo o contraseña incorrectos.';
  if (code.includes('email-already-in-use')) return 'Ese correo ya está registrado.';
  if (code.includes('weak-password')) return 'La contraseña debe tener al menos 6 caracteres.';
  if (code.includes('network-request-failed'))
    return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
  return e?.message ?? 'Ocurrió un error. Intenta de nuevo.';
}