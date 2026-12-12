import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CATEGORIAS_SERVICIO, llamar, useServiciosPueblo } from '@/lib/serviciosPueblo';

/**
 * 📇 Servicios del Pueblo: fila discreta (Perfil) que abre la lista de teléfonos con 📞 Llamar.
 * La misma lista aparece dentro del detalle de la Alerta del Pueblo cuando hay una activa.
 * BannerAlerta importa este archivo, así que viaja en el paquete base y queda guardado sin señal.
 */
export default function FilaServiciosPueblo() {
  const [abierto, setAbierto] = useState(false);
  const servicios = useServiciosPueblo();

  return (
    <>
      <Pressable onPress={() => setAbierto(true)} style={s.fila} accessibilityLabel="Ver Servicios del Pueblo">
        <Text style={s.filaEmoji}>📇</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.filaTitulo}>Servicios del Pueblo</Text>
          <Text style={s.filaSub} numberOfLines={1}>
            Policía 105 · Bomberos 116 · SAMU 106{servicios.length > 3 ? ` y ${servicios.length - 3} más` : ''}
          </Text>
        </View>
        <Text style={s.filaFlecha}>›</Text>
      </Pressable>

      <Modal visible={abierto} transparent animationType="slide" onRequestClose={() => setAbierto(false)}>
        <View style={s.fondo}>
          <View style={s.hoja}>
            <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 28 }}>
              <Text style={s.hojaTitulo}>📇 Servicios del Pueblo</Text>
              <Text style={s.hojaSub}>Toca 📞 para llamar. Funciona aunque tengas poca señal.</Text>
              <ListaServicios />
              <Pressable onPress={() => setAbierto(false)} style={s.btnCerrar}>
                <Text style={s.btnCerrarTxt}>Cerrar</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

/** Lista agrupada por categoría con botón 📞 Llamar (se reutiliza en la alerta). */
export function ListaServicios() {
  const servicios = useServiciosPueblo();
  return (
    <View style={{ gap: 12 }}>
      {CATEGORIAS_SERVICIO.map((cat) => {
        const deCat = servicios.filter((x) => x.categoria === cat.id);
        if (deCat.length === 0) return null;
        return (
          <View key={cat.id}>
            <Text style={s.categoria}>{cat.etiqueta}</Text>
            {deCat.map((x) => (
              <View key={x.id} style={s.item}>
                <View style={{ flex: 1 }}>
                  <Text style={s.itemNombre}>{x.nombre}</Text>
                  <Text style={s.itemNota}>
                    {x.telefono}
                    {x.nota ? ` · ${x.nota}` : ''}
                  </Text>
                </View>
                <Pressable
                  onPress={() => llamar(x.telefono)}
                  style={s.btnLlamar}
                  accessibilityLabel={`Llamar a ${x.nombre}`}
                >
                  <Text style={s.btnLlamarTxt}>📞 Llamar</Text>
                </Pressable>
              </View>
            ))}
          </View>
        );
      })}
      {servicios.filter((x) => !x.fijo).length === 0 && (
        <Text style={s.pronto}>Pronto: posta, comisaría, municipalidad, luz, agua y paraderos.</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    minHeight: 56,
  },
  filaEmoji: { fontSize: 22 },
  filaTitulo: { fontSize: 15, fontWeight: '800', color: '#111827' },
  filaSub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  filaFlecha: { fontSize: 22, color: '#9ca3af', fontWeight: '700' },
  fondo: { flex: 1, backgroundColor: 'rgba(17,24,39,0.55)', justifyContent: 'flex-end' },
  hoja: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '92%' },
  hojaTitulo: { fontSize: 21, fontWeight: '900', color: '#111827' },
  hojaSub: { fontSize: 13, color: '#6b7280', marginTop: 4, marginBottom: 14 },
  categoria: { fontSize: 13, fontWeight: '900', color: '#374151', marginBottom: 6 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    padding: 10,
    marginBottom: 6,
  },
  itemNombre: { fontSize: 15, fontWeight: '800', color: '#111827' },
  itemNota: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  btnLlamar: {
    backgroundColor: '#16a34a',
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  btnLlamarTxt: { color: '#fff', fontWeight: '900', fontSize: 14 },
  pronto: { fontSize: 12, color: '#9ca3af', fontStyle: 'italic' },
  btnCerrar: {
    marginTop: 16,
    backgroundColor: '#111827',
    minHeight: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnCerrarTxt: { color: '#fff', fontWeight: '900', fontSize: 15 },
});
