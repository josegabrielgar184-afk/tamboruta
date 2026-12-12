import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { esCuentaVerificada, textoDetalleVerificacion } from '@/lib/confianza';
import { TarjetaSeguridad } from '@/components/TarjetaSeguridad';

/**
 * Sello de confianza de TamboRuta. Solo dos niveles, para entenderlo de un vistazo:
 *  - 🛡️ Verificado por TamboRuta (verde): el equipo revisó en persona DNI y local / placa.
 *  - 👤 Vecino (gris): cualquier cuenta con celular, sin verificar. "Paga al recibir".
 * Tocar el sello abre "🛡️ Cómo no caer en estafas".
 */
export function SelloConfianza({
  perfil,
  compacto = false,
}: {
  perfil?: {
    estadoVerificacion?: string | null;
    verificadoEn?: number | null;
    verificacionDetalle?: any;
  } | null;
  compacto?: boolean;
}) {
  const [tarjeta, setTarjeta] = useState(false);
  const verificado = esCuentaVerificada(perfil);
  const detalle = verificado ? textoDetalleVerificacion(perfil) : '';

  return (
    <>
      <Pressable
        onPress={() => setTarjeta(true)}
        style={[styles.base, verificado ? styles.verificado : styles.vecino, compacto && styles.compacto]}
        accessibilityLabel={verificado ? 'Verificado por TamboRuta' : 'Vecino sin verificar'}
      >
        {verificado ? (
          <>
            <Text style={[styles.titulo, { color: '#065f46' }]}>🛡️ Verificado por TamboRuta</Text>
            <Text style={[styles.detalle, { color: '#047857' }]}>
              {detalle || 'El equipo revisó esta cuenta en persona.'}
            </Text>
          </>
        ) : (
          <>
            <Text style={[styles.titulo, { color: '#374151' }]}>👤 Vecino · sin verificar</Text>
            <Text style={[styles.detalle, { color: '#4b5563' }]}>
              Paga al recibir. No adelantes dinero por Yape.
            </Text>
          </>
        )}
        {!compacto && <Text style={styles.ver}>Toca para ver cómo comprar seguro ›</Text>}
      </Pressable>
      <TarjetaSeguridad visible={tarjeta} onCerrar={() => setTarjeta(false)} />
    </>
  );
}

/** Píldora pequeña para tarjetas de productos, ofertas de choferes y listas. */
export function SelloMini({ verificado }: { verificado: boolean }) {
  return (
    <View style={[styles.mini, verificado ? styles.miniVerificado : styles.miniVecino]}>
      <Text style={[styles.miniTxt, { color: verificado ? '#065f46' : '#4b5563' }]}>
        {verificado ? '🛡️ Verificado' : '👤 Vecino'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1.5,
  },
  compacto: { paddingVertical: 6 },
  verificado: { backgroundColor: '#ecfdf5', borderColor: '#34d399' },
  vecino: { backgroundColor: '#f3f4f6', borderColor: '#d1d5db' },
  titulo: { fontSize: 14, fontWeight: '900' },
  detalle: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  ver: { fontSize: 11, fontWeight: '800', color: '#059669', marginTop: 4 },
  mini: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  miniVerificado: { backgroundColor: '#d1fae5', borderColor: '#6ee7b7' },
  miniVecino: { backgroundColor: '#f3f4f6', borderColor: '#e5e7eb' },
  miniTxt: { fontSize: 10, fontWeight: '900' },
});
