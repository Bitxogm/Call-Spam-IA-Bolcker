// src/components/PaisesPermitidos.tsx
// Países cuyas llamadas no bloquea "Bloquear extranjeros" (docs/specs/extranjeros.md, sección 3).
import React, { useState } from 'react';
import { FlatList, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Pais, buscarPaises, etiquetaPais } from '../utils/paises';
import { Paleta } from '../theme/paleta';
import { useEstilos, useTema } from '../theme/TemaContext';

type Props = {
  permitidos: Pais[];
  onCambio: (paises: Pais[]) => void;
};

const PaisesPermitidos: React.FC<Props> = ({ permitidos, onCambio }) => {
  const styles = useEstilos(crearEstilos);
  const { c } = useTema();
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const esta = (p: Pais) => permitidos.some(x => x.prefijo === p.prefijo);
  const alternar = (p: Pais) =>
    onCambio(esta(p) ? permitidos.filter(x => x.prefijo !== p.prefijo) : [...permitidos, p]);
  const cerrar = () => {
    setAbierto(false);
    setBusqueda('');
  };

  return (
    <View style={styles.caja}>
      <Text style={styles.titulo}>Países permitidos</Text>
      {permitidos.length === 0 && (
        <Text style={styles.vacio}>Ninguno: solo pasan los extranjeros de tus contactos.</Text>
      )}
      {permitidos.map(p => (
        <View key={p.prefijo} style={styles.fila}>
          <Text style={styles.pais}>{etiquetaPais(p)}</Text>
          <TouchableOpacity
            onPress={() => alternar(p)}
            hitSlop={10}
            accessibilityLabel={`Quitar ${p.nombre}`}
          >
            <Text style={styles.quitar}>✕</Text>
          </TouchableOpacity>
        </View>
      ))}
      <TouchableOpacity style={styles.boton} onPress={() => setAbierto(true)}>
        <Text style={styles.textoBoton}>＋ Añadir país</Text>
      </TouchableOpacity>

      <Modal visible={abierto} animationType="slide" onRequestClose={cerrar}>
        <View style={styles.modal}>
          <Text style={styles.tituloModal}>Países permitidos</Text>
          <TextInput
            style={styles.buscador}
            placeholder="Nombre o prefijo (+31)"
            placeholderTextColor={c.textoTenue}
            value={busqueda}
            onChangeText={setBusqueda}
            autoCorrect={false}
          />
          <FlatList
            data={buscarPaises(busqueda)}
            keyExtractor={p => p.prefijo}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={styles.vacio}>Ningún país coincide.</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.opcion}
                onPress={() => alternar(item)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: esta(item) }}
              >
                <Text style={styles.pais}>{etiquetaPais(item)}</Text>
                <Text style={styles.marca}>{esta(item) ? '✅' : '⬜'}</Text>
              </TouchableOpacity>
            )}
          />
          <TouchableOpacity style={styles.boton} onPress={cerrar}>
            <Text style={styles.textoBoton}>Listo</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
};

const crearEstilos = (c: Paleta) => StyleSheet.create({
  caja: { marginTop: 12, borderTopWidth: 1, borderTopColor: c.borde, paddingTop: 10 },
  titulo: { fontSize: 15, fontWeight: '600', color: c.texto, marginBottom: 6 },
  vacio: { fontSize: 13, color: c.textoTenue, marginBottom: 6 },
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  pais: { fontSize: 15, color: c.texto, flex: 1 },
  quitar: { fontSize: 18, color: c.peligroTexto, paddingHorizontal: 8 },
  boton: { backgroundColor: c.primario, borderRadius: 8, padding: 10, marginTop: 8, alignItems: 'center' },
  textoBoton: { color: c.sobreColor, fontSize: 15, fontWeight: '600' },
  modal: { flex: 1, backgroundColor: c.fondo, padding: 16, paddingTop: 48, paddingBottom: 32 },
  tituloModal: { fontSize: 22, fontWeight: 'bold', color: c.texto, marginBottom: 12 },
  buscador: {
    backgroundColor: c.tarjeta, borderRadius: 8, borderWidth: 1, borderColor: c.borde,
    padding: 10, fontSize: 16, color: c.texto, marginBottom: 8,
  },
  opcion: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: c.borde,
  },
  marca: { fontSize: 18 },
});

export default PaisesPermitidos;
