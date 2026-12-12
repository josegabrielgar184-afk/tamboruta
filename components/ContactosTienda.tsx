import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { leerContactosTiendaMes, tiendaTieneWhatsappDirecto, PLANES_CON_WHATSAPP } from '@/lib/contacto';
import { esCuentaVerificada } from '@/lib/confianza';

/**
 * Panel de la tienda: "💬 N vecinos te contactaron por WhatsApp desde TamboRuta este mes".
 * Si la tienda no tiene el beneficio, explica cómo conseguirlo (verificación + plan Plata u Oro).
 */
export default function ContactosTienda({ perfil, uid }: { perfil: any; uid?: string | null }) {
  const tiene = tiendaTieneWhatsappDirecto(perfil);
  const [total, setTotal] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    if (!tiene || !uid) return;
    leerContactosTiendaMes(uid).then(setTotal);
  }, [tiene, uid]);

  if (!perfil || perfil.rol !== 'tienda') return null;

  if (!tiene) {
    const falta: string[] = [];
    if (!esCuentaVerificada(perfil)) falta.push('el sello 🛡️ Verificado');
    if (!PLANES_CON_WHATSAPP.includes(String(perfil.plan || ''))) falta.push('el plan 🥈 Plata o 🥇 Oro');
    if (perfil.tieneWhatsapp !== true && !perfil.celular && !perfil.whatsappTienda && !perfil.telefono)
      falta.push('tu celular en Perfil → "📱 Mi celular"');
    return (
      <View style={[s.caja, s.cajaGris]}>
        <Text style={s.titulo}>💬 WhatsApp directo para tu tienda</Text>
        <Text style={s.texto}>
          Los vecinos te escriben a tu WhatsApp en 1 toque, sin crear cuenta, y aquí ves cuántos te
          contactaron cada mes.
          {falta.length ? ` Te falta: ${falta.join(', ')}.` : ' Renueva tu plan para activarlo.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={s.caja}>
      <Text style={s.titulo}>💬 WhatsApp directo activo</Text>
      {typeof total === 'number' ? (
        <Text style={s.numero}>
          {total} <Text style={s.numeroTxt}>{total === 1 ? 'vecino te contactó' : 'vecinos te contactaron'} este mes</Text>
        </Text>
      ) : total === null ? (
        <Text style={s.texto}>Muy pronto verás aquí cuántos vecinos te escriben desde TamboRuta cada mes.</Text>
      ) : (
        <Text style={s.texto}>Cargando…</Text>
      )}
      <Text style={s.nota}>Cada vecino cuenta una vez al día. Responde rápido: así te vuelven a escribir.</Text>
    </View>
  );
}

const s = StyleSheet.create({
  caja: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  cajaGris: { backgroundColor: '#f9fafb', borderColor: '#e5e7eb' },
  titulo: { fontSize: 14, fontWeight: '900', color: '#166534' },
  texto: { fontSize: 12, color: '#374151', marginTop: 4, lineHeight: 17 },
  numero: { fontSize: 30, fontWeight: '900', color: '#15803d', marginTop: 4 },
  numeroTxt: { fontSize: 14, fontWeight: '800', color: '#166534' },
  nota: { fontSize: 11, color: '#6b7280', marginTop: 4 },
});
