import { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Alert,
  Image,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Crown, Upload } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { subirImagenStorage } from '@/lib/storage';
import { useAuthStore } from '@/store/useAuthStore';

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

export default function PlanesScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  const [planSeleccionado, setPlanSeleccionado] = useState<{
    id: string;
    nombre: string;
    precio: number;
  } | null>(null);
  const [voucherUri, setVoucherUri] = useState<string | null>(null);
  const [nroOperacion, setNroOperacion] = useState('');
  const [enviando, setEnviando] = useState(false);

  const planes = [
    {
      id: '1',
      nombre: '30 Días Gratis / Promo',
      precio: 0,
      desc: '30 días gratis de prueba para empezar en Tambogrande y caseríos',
    },
    {
      id: '2',
      nombre: 'Plan Estándar VIP',
      precio: 5,
      desc: 'Prioridad en rutas y alertas tempranas',
    },
    {
      id: '3',
      nombre: 'Plan Negocio Pro',
      precio: 10,
      desc: 'Sin comisiones para tiendas y choferes',
    },
    {
      id: '4',
      nombre: 'Plan Full Emperador',
      precio: 20,
      desc: 'Insignia dorada y soporte prioritario',
    },
  ];

  const seleccionarImagen = async () => {
    try {
      if (Platform.OS === 'web') {
        const uriWeb = await seleccionarArchivoWeb();
        if (uriWeb) setVoucherUri(uriWeb);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.7,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setVoucherUri(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Error', 'No se pudo cargar la imagen.');
    }
  };

  const enviarComprobante = async () => {
    if (!user || !planSeleccionado) {
      Alert.alert('Faltan datos', 'Selecciona un plan para continuar.');
      return;
    }

    const esGratis30Dias = planSeleccionado.precio === 0;
    if (!esGratis30Dias && (!nroOperacion.trim() || !voucherUri)) {
      Alert.alert(
        'Faltan datos',
        'Ingresa el número de operación y adjunta la foto de tu voucher.'
      );
      return;
    }

    setEnviando(true);
    try {
      const voucherUrl = voucherUri
        ? await subirImagenStorage(
            voucherUri,
            `vouchers_planes/${user.uid}/${Date.now()}.jpg`
          )
        : null;

      await addDoc(collection(db, 'pagos_verificacion'), {
        uid: user.uid,
        nombreUsuario: user.nombre,
        rol: user.rol,
        plan: planSeleccionado.nombre,
        monto: planSeleccionado.precio,
        diasVigencia: 30,
        nroOperacion: esGratis30Dias ? 'PROMO-30-DIAS' : nroOperacion.trim(),
        voucherUrl,
        estado: esGratis30Dias ? 'aprobado' : 'pendiente',
        createdAt: serverTimestamp(),
      });

      Alert.alert(
        esGratis30Dias ? '¡30 días gratis registrados!' : '¡Comprobante enviado!',
        esGratis30Dias
          ? 'Tu beneficio de 30 días gratis quedó registrado en TamboRuta.'
          : 'El administrador revisará tu pago y activará tu cuenta en breve.'
      );
      router.back();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'No se pudo enviar el comprobante.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: '#f9fafb' }}
      contentContainerStyle={{ padding: 20, paddingBottom: 50 }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          marginTop: 40,
          marginBottom: 20,
          gap: 12,
        }}
      >
        <Pressable
          onPress={() => router.back()}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: '#f3f4f6',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <ArrowLeft color="#111827" size={20} />
        </Pressable>
        <Text style={{ fontSize: 22, fontWeight: '800', color: '#111827' }}>Membresías</Text>
      </View>

      <Text style={{ color: '#6b7280', marginBottom: 16, fontSize: 14 }}>
        Empieza con 30 días gratis o elige un plan para Tambogrande y caseríos.
      </Text>

      {planes.map((p) => {
        const seleccionado = planSeleccionado?.id === p.id;
        return (
          <Pressable
            key={p.id}
            onPress={() => setPlanSeleccionado(p)}
            style={{
              backgroundColor: seleccionado ? '#f0fdf4' : '#fff',
              borderWidth: 2,
              borderColor: seleccionado ? '#059669' : '#e5e7eb',
              borderRadius: 18,
              padding: 16,
              marginBottom: 12,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Crown color={seleccionado ? '#059669' : '#9ca3af'} size={18} />
                <Text style={{ fontWeight: '800', fontSize: 16, color: '#111827' }}>{p.nombre}</Text>
              </View>
              <Text style={{ color: '#6b7280', fontSize: 13, marginTop: 2 }}>{p.desc}</Text>
            </View>
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#059669' }}>
              {p.precio === 0 ? 'Gratis' : `S/ ${p.precio}`}
            </Text>
          </Pressable>
        );
      })}

      {planSeleccionado && (
        <View
          style={{
            backgroundColor: '#fff',
            borderRadius: 20,
            padding: 20,
            marginTop: 10,
            borderWidth: 1,
            borderColor: '#e5e7eb',
          }}
        >
          {planSeleccionado.precio > 0 ? (
            <>
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: '800',
                  color: '#111827',
                  textAlign: 'center',
                  marginBottom: 10,
                }}
              >
                Paga S/ {planSeleccionado.precio} para 30 días de servicio
              </Text>

              <View style={{ alignItems: 'center', marginBottom: 16 }}>
                <View
                  style={{
                    width: 180,
                    height: 180,
                    backgroundColor: '#f3f4f6',
                    borderRadius: 16,
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: '#d1d5db',
                  }}
                >
                  <Text style={{ color: '#6b7280', fontSize: 12, textAlign: 'center' }}>
                    QR Oficial TamboRuta
                  </Text>
                </View>
                <Text style={{ color: '#374151', fontWeight: '700', marginTop: 8 }}>
                  Yape / Plin: Administrador TamboRuta
                </Text>
              </View>

              <Text style={{ fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 6 }}>
                Número de Operación / Recibo
              </Text>
              <TextInput
                value={nroOperacion}
                onChangeText={setNroOperacion}
                placeholder="Ej: 12345678"
                style={{
                  backgroundColor: '#f9fafb',
                  borderWidth: 1,
                  borderColor: '#e5e7eb',
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  fontSize: 15,
                  marginBottom: 16,
                }}
              />

              <Text style={{ fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 6 }}>
                Captura del Voucher
              </Text>
              <Pressable
                onPress={seleccionarImagen}
                style={{
                  backgroundColor: '#f3f4f6',
                  borderWidth: 1,
                  borderColor: '#d1d5db',
                  borderStyle: 'dashed',
                  borderRadius: 12,
                  padding: 16,
                  alignItems: 'center',
                  marginBottom: 20,
                }}
              >
                {voucherUri ? (
                  <Image
                    source={{ uri: voucherUri }}
                    style={{ width: 100, height: 100, borderRadius: 8 }}
                  />
                ) : (
                  <View style={{ alignItems: 'center' }}>
                    <Upload color="#6b7280" size={24} />
                    <Text style={{ color: '#6b7280', fontSize: 13, marginTop: 6 }}>
                      Toca para subir foto del voucher
                    </Text>
                  </View>
                )}
              </Pressable>
            </>
          ) : (
            <Text
              style={{
                fontSize: 14,
                fontWeight: '700',
                color: '#065f46',
                textAlign: 'center',
                marginBottom: 14,
              }}
            >
              Activa tus 30 días gratis para probar la plataforma en Tambogrande y caseríos.
            </Text>
          )}

          <Pressable
            onPress={enviarComprobante}
            disabled={enviando}
            style={{
              backgroundColor: '#059669',
              paddingVertical: 16,
              borderRadius: 16,
              alignItems: 'center',
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
              {enviando
                ? 'Enviando...'
                : planSeleccionado.precio === 0
                  ? 'Activar 30 días gratis'
                  : 'Enviar comprobante para revisión'}
            </Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}