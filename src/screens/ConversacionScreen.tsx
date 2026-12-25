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
import { Paleta } from '../theme/paleta';
import { useEstilos } from '../theme/TemaContext';

type Props = {
  route: { params: { id: string; numero?: string } };
};

const ConversacionScreen: React.FC<Props> = ({ route }) => {
  const styles = useEstilos(crearEstilos);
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
  const styles = useEstilos(crearEstilos);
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

const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.fondo },
  centrado: { justifyContent: 'center', alignItems: 'center', padding: 24 },
  contenido: { padding: 16, paddingBottom: 40 },
  cargando: { color: c.textoTenue, fontSize: 16 },
  numeroAviso: { fontSize: 16, fontWeight: 'bold', color: c.texto, marginBottom: 12 },
  aviso: { fontSize: 15, color: c.texto, textAlign: 'center', lineHeight: 22 },
  reintentar: {
    marginTop: 20, backgroundColor: c.primario, paddingVertical: 10,
    paddingHorizontal: 20, borderRadius: 8,
  },
  reintentarTexto: { color: c.sobreColor, fontWeight: 'bold' },
  cabecera: {
    backgroundColor: c.tarjeta, borderRadius: 10, padding: 14, marginBottom: 16,
    borderLeftWidth: 4, borderLeftColor: c.acento,
  },
  titulo: { fontSize: 20, fontWeight: 'bold', color: c.texto, marginBottom: 6 },
  dato: { fontSize: 14, color: c.textoSuave, marginTop: 2 },
  planB: { fontSize: 14, color: c.avisoTexto, marginTop: 6, fontWeight: '600' },
  fila: { flexDirection: 'row', marginVertical: 4 },
  filaIzquierda: { justifyContent: 'flex-start' },
  filaDerecha: { justifyContent: 'flex-end' },
  burbuja: { maxWidth: '80%', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12 },
  burbujaPersonaje: { backgroundColor: c.tarjeta, borderTopLeftRadius: 4 },
  burbujaLlamante: { backgroundColor: c.infoFondo, borderTopRightRadius: 4 },
  autor: { fontSize: 12, fontWeight: 'bold', color: c.acento, marginBottom: 2 },
  texto: { fontSize: 15, color: c.texto },
  textoApagado: { color: c.textoTenue, fontStyle: 'italic' },
  cortado: { color: c.textoTenue, fontStyle: 'italic', fontSize: 13 },
  sistema: {
    alignSelf: 'center', backgroundColor: c.avisoFondo, borderRadius: 10,
    paddingVertical: 4, paddingHorizontal: 10, marginVertical: 6,
  },
  sistemaTexto: { fontSize: 12, color: c.avisoTexto },
  pie: { textAlign: 'center', color: c.textoTenue, marginTop: 16, fontStyle: 'italic' },
});

export default ConversacionScreen;
