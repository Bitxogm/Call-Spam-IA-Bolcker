// src/components/ConsultarHoja.tsx
// Hoja "Consultar" del historial (docs/specs/consultar.md, sección 4): arriba lo que
// dice el servidor (la CNMC), abajo las webs que se abren en el navegador del usuario.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text,
         TouchableOpacity, View } from 'react-native';
import backendSyncService, { ResultadoConsulta } from '../services/BackendSyncService';
import { databaseService } from '../services/DataBaseService';
import { TEXTO_EXTRANJERO, tarjetaDe, textoSinServidor } from '../utils/consulta';
import { AVISO_PRIVACIDAD, CLAVE_AVISO_VISTO, FuenteNavegador, esExtranjero, formatearNumero,
         fuentesPara } from '../utils/fuentesConsulta';

type Props = {
  /** Ya en forma canónica; null = hoja cerrada */
  numero: string | null;
  onClose: () => void;
};

const ConsultarHoja: React.FC<Props> = ({ numero, onClose }) => {
  const [resultado, setResultado] = useState<ResultadoConsulta | null>(null);

  useEffect(() => {
    if (!numero) return;
    let vigente = true;
    setResultado(null);
    if (esExtranjero(numero)) return;
    backendSyncService.getConsulta(numero).then(r => { if (vigente) setResultado(r); });
    return () => { vigente = false; };
  }, [numero]);

  const abrir = async (fuente: FuenteNavegador) => {
    if (!numero) return;
    try {
      await Linking.openURL(fuente.url(numero));
    } catch {
      Alert.alert('No se pudo abrir el navegador', `No se pudo abrir ${fuente.dominio}.`);
    }
  };

  // El aviso de privacidad sale la primera vez; después se abre directamente
  const pulsarFuente = async (fuente: FuenteNavegador) => {
    const visto = await databaseService.getSetting(CLAVE_AVISO_VISTO).catch(() => null);
    if (visto === 'true') {
      abrir(fuente);
      return;
    }
    Alert.alert('Antes de consultar', AVISO_PRIVACIDAD, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: `Abrir ${fuente.dominio}`,
        onPress: async () => {
          await databaseService.setSetting(CLAVE_AVISO_VISTO, 'true').catch(() => false);
          abrir(fuente);
        },
      },
    ]);
  };

  return (
    <Modal visible={numero !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.fondo} onPress={onClose} />
      <View style={styles.hoja}>
        <ScrollView contentContainerStyle={styles.contenido}>
          <Text style={styles.titulo}>🔍 {numero ? formatearNumero(numero) : ''}</Text>

          {numero && esExtranjero(numero) ? (
            <View style={styles.tarjeta}>
              <Text style={styles.textoTarjeta}>{TEXTO_EXTRANJERO}</Text>
            </View>
          ) : resultado === null ? (
            <View style={styles.cargando}>
              <ActivityIndicator />
              <Text style={styles.textoCargando}>Consultando tu servidor…</Text>
            </View>
          ) : !resultado.ok ? (
            <View style={styles.tarjeta}>
              <Text style={styles.textoTarjeta}>{textoSinServidor(resultado.motivo)}</Text>
            </View>
          ) : (
            resultado.datos.fuentes.map(f => {
              const t = tarjetaDe(f);
              return (
                <View key={f.fuente} style={styles.tarjeta}>
                  <Text style={styles.nombreFuente}>{t.nombre}</Text>
                  <Text style={styles.textoTarjeta}>{t.texto}</Text>
                  {t.aviso ? <Text style={styles.aviso}>{t.aviso}</Text> : null}
                  {t.pie ? <Text style={styles.pie}>{t.pie}</Text> : null}
                </View>
              );
            })
          )}

          <Text style={styles.subtitulo}>Consultar en (se abre tu navegador):</Text>
          {fuentesPara(numero ?? '').map(f => (
            <TouchableOpacity key={f.id} style={styles.fuente} onPress={() => pulsarFuente(f)}>
              <Text style={styles.fuenteNombre}>{f.nombre}</Text>
              <Text style={styles.fuenteDominio}>{f.dominio} ↗</Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity style={styles.cerrar} onPress={onClose}>
            <Text style={styles.cerrarTexto}>Cerrar</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  hoja: {
    backgroundColor: '#f5f5f5', borderTopLeftRadius: 16, borderTopRightRadius: 16,
    maxHeight: '80%',
  },
  contenido: { padding: 18, paddingBottom: 30 },
  titulo: { fontSize: 20, fontWeight: 'bold', color: '#222', marginBottom: 12 },
  cargando: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  textoCargando: { color: '#666' },
  tarjeta: {
    backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 12,
    borderLeftWidth: 4, borderLeftColor: '#007bff',
  },
  nombreFuente: { fontSize: 13, fontWeight: 'bold', color: '#007bff', marginBottom: 4 },
  textoTarjeta: { fontSize: 15, color: '#222' },
  aviso: { fontSize: 14, color: '#b26a00', fontWeight: '600', marginTop: 4 },
  pie: { fontSize: 12, color: '#888', marginTop: 4 },
  subtitulo: { fontSize: 13, color: '#555', marginTop: 4, marginBottom: 6 },
  fuente: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 8, paddingVertical: 12, paddingHorizontal: 14,
    marginBottom: 8, borderWidth: 1, borderColor: '#ccd6f6',
  },
  fuenteNombre: { fontSize: 15, fontWeight: '600', color: '#3a5bc7' },
  fuenteDominio: { fontSize: 13, color: '#666' },
  cerrar: { alignItems: 'center', marginTop: 8, padding: 10 },
  cerrarTexto: { color: '#007bff', fontWeight: '600', fontSize: 15 },
});

export default ConsultarHoja;
