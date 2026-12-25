// src/components/PaisesPermitidos.tsx
// Países cuyas llamadas no bloquea "Bloquear extranjeros" (docs/specs/extranjeros.md, sección 3).
import React, { useState } from 'react';
import { FlatList, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Pais, buscarPaises, etiquetaPais } from '../utils/paises';

type Props = {
  permitidos: Pais[];
  onCambio: (paises: Pais[]) => void;
};

const PaisesPermitidos: React.FC<Props> = ({ permitidos, onCambio }) => {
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
            placeholderTextColor="#666"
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

const styles = StyleSheet.create({
  caja: { marginTop: 12, borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 10 },
  titulo: { fontSize: 15, fontWeight: '600', color: '#333', marginBottom: 6 },
  vacio: { fontSize: 13, color: '#666', marginBottom: 6 },
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  pais: { fontSize: 15, color: '#222', flex: 1 },
  quitar: { fontSize: 18, color: '#c62828', paddingHorizontal: 8 },
  boton: { backgroundColor: '#007AFF', borderRadius: 8, padding: 10, marginTop: 8, alignItems: 'center' },
  textoBoton: { color: 'white', fontSize: 15, fontWeight: '600' },
  modal: { flex: 1, backgroundColor: '#f5f5f5', padding: 16, paddingTop: 48, paddingBottom: 32 },
  tituloModal: { fontSize: 22, fontWeight: 'bold', color: '#333', marginBottom: 12 },
  buscador: {
    backgroundColor: 'white', borderRadius: 8, borderWidth: 1, borderColor: '#ccc',
    padding: 10, fontSize: 16, color: '#222', marginBottom: 8,
  },
  opcion: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#e0e0e0',
  },
  marca: { fontSize: 18 },
});

export default PaisesPermitidos;
