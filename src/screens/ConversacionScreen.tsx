// src/screens/ConversacionScreen.tsx
// Lo que oyó y dijo quien llamó, en burbujas (docs/specs/conversaciones.md, sección 5).
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import backendSyncService, { ResultadoConversacion } from '../services/BackendSyncService';
import {
  Burbuja,
  prepararConversacion,
  sePuedeReintentar,
  textoSinConversacion,
} from '../utils/conversacion';

type Props = {
  route: { params: { id: string; numero?: string } };
};

const ConversacionScreen: React.FC<Props> = ({ route }) => {
  const { id, numero } = route.params;
  const [resultado, setResultado] = useState<ResultadoConversacion | null>(null);

  const cargar = useCallback(async () => {
    setResultado(null);
    setResultado(await backendSyncService.getConversacion(id));
  }, [id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (resultado === null) {
    return (
      <View style={[styles.container, styles.centrado]}>
        <Text style={styles.cargando}>Cargando conversación…</Text>
      </View>
    );
  }

  if (!resultado.ok) {
    return (
      <View style={[styles.container, styles.centrado]}>
        {numero ? <Text style={styles.numeroAviso}>📞 {numero}</Text> : null}
        <Text style={styles.aviso}>{textoSinConversacion(resultado.motivo, resultado.detalle)}</Text>
        {sePuedeReintentar(resultado.motivo) && (
          <TouchableOpacity style={styles.reintentar} onPress={cargar}>
            <Text style={styles.reintentarTexto}>🔄 Reintentar</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  const p = prepararConversacion(resultado.datos);
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contenido}>
      <View style={styles.cabecera}>
        <Text style={styles.titulo}>{p.titulo}</Text>
        {p.numero ? <Text style={styles.dato}>📞 {p.numero}</Text> : null}
        {p.fecha ? <Text style={styles.dato}>🕐 {p.fecha}</Text> : null}
        <Text style={styles.dato}>⏱️ {p.duracion}</Text>
        {p.planB ? <Text style={styles.planB}>⚠️ Plan B: {p.planB}</Text> : null}
      </View>

      {p.burbujas.map(b => <BurbujaVista key={b.clave} b={b} />)}

      {p.pie ? <Text style={styles.pie}>{p.pie}</Text> : null}
    </ScrollView>
  );
};

const BurbujaVista: React.FC<{ b: Burbuja }> = ({ b }) => {
  if (b.lado === 'centro') {
    return (
      <View style={styles.sistema}>
        <Text style={styles.sistemaTexto}>{b.texto}</Text>
      </View>
    );
  }
  const izquierda = b.lado === 'izquierda';
  return (
    <View style={[styles.fila, izquierda ? styles.filaIzquierda : styles.filaDerecha]}>
      <View style={[styles.burbuja, izquierda ? styles.burbujaPersonaje : styles.burbujaLlamante]}>
        {b.autor ? <Text style={styles.autor}>{b.autor}</Text> : null}
        <Text style={[styles.texto, b.estilo === 'apagado' && styles.textoApagado]}>
          {b.texto}
          {b.cortado ? <Text style={styles.cortado}> (cortado)</Text> : null}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  centrado: { justifyContent: 'center', alignItems: 'center', padding: 24 },
  contenido: { padding: 16, paddingBottom: 40 },
  cargando: { color: '#666', fontSize: 16 },
  numeroAviso: { fontSize: 16, fontWeight: 'bold', color: '#333', marginBottom: 12 },
  aviso: { fontSize: 15, color: '#333', textAlign: 'center', lineHeight: 22 },
  reintentar: {
    marginTop: 20, backgroundColor: '#007bff', paddingVertical: 10,
    paddingHorizontal: 20, borderRadius: 8,
  },
  reintentarTexto: { color: '#fff', fontWeight: 'bold' },
  cabecera: {
    backgroundColor: '#fff', borderRadius: 10, padding: 14, marginBottom: 16,
    borderLeftWidth: 4, borderLeftColor: '#007bff',
  },
  titulo: { fontSize: 20, fontWeight: 'bold', color: '#222', marginBottom: 6 },
  dato: { fontSize: 14, color: '#555', marginTop: 2 },
  planB: { fontSize: 14, color: '#b26a00', marginTop: 6, fontWeight: '600' },
  fila: { flexDirection: 'row', marginVertical: 4 },
  filaIzquierda: { justifyContent: 'flex-start' },
  filaDerecha: { justifyContent: 'flex-end' },
  burbuja: { maxWidth: '80%', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12 },
  burbujaPersonaje: { backgroundColor: '#fff', borderTopLeftRadius: 4 },
  burbujaLlamante: { backgroundColor: '#d8ecff', borderTopRightRadius: 4 },
  autor: { fontSize: 12, fontWeight: 'bold', color: '#007bff', marginBottom: 2 },
  texto: { fontSize: 15, color: '#222' },
  textoApagado: { color: '#888', fontStyle: 'italic' },
  cortado: { color: '#999', fontStyle: 'italic', fontSize: 13 },
  sistema: {
    alignSelf: 'center', backgroundColor: '#fff3cd', borderRadius: 10,
    paddingVertical: 4, paddingHorizontal: 10, marginVertical: 6,
  },
  sistemaTexto: { fontSize: 12, color: '#856404' },
  pie: { textAlign: 'center', color: '#666', marginTop: 16, fontStyle: 'italic' },
});

export default ConversacionScreen;
