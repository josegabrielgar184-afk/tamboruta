import { View, Text, StyleSheet } from 'react-native';
import { esCuentaVerificada } from '@/lib/confianza';

/**
 * Sello visible de confianza para tiendas y choferes.
 * - Verificado por el Admin: "🛡️ Verificado en la zona"
 * - Sin verificar: advertencia para pagar contra entrega.
 */
export function SelloConfianza({
  perfil,
  compacto = false,
}: {
  perfil?: { estadoVerificacion?: string | null } | null;
  compacto?: boolean;
}) {
  const verificado = esCuentaVerificada(perfil);

  if (verificado) {
    return (
      <View style={[styles.base, styles.verificado, compacto && styles.compacto]}>
        <Text style={[styles.titulo, { color: '#065f46' }]}>🛡️ Verificado en la zona</Text>
        {!compacto && (
          <Text style={[styles.detalle, { color: '#047857' }]}>
            El equipo de TamboRuta revisó esta cuenta.
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.base, styles.sinVerificar, compacto && styles.compacto]}>
      <Text style={[styles.titulo, { color: '#92400e' }]}>⚠️ Cuenta sin verificar</Text>
      <Text style={[styles.detalle, { color: '#92400e' }]}>
        Recomendamos pago contra entrega. No adelantes dinero.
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
  sinVerificar: { backgroundColor: '#fffbeb', borderColor: '#f59e0b' },
  titulo: { fontSize: 14, fontWeight: '900' },
  detalle: { fontSize: 12, fontWeight: '600', marginTop: 2 },
});
