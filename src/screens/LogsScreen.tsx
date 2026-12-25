// LogsScreen.tsx
import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import LogsService, { LogEntry } from '../services/LogsService';
import { Paleta } from '../theme/paleta';
import { useEstilos, useTema } from '../theme/TemaContext';

const LogsScreen: React.FC = () => {
  const styles = useEstilos(crearEstilos);
  const { c } = useTema();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [errorLectura, setErrorLectura] = useState<string | null>(null);

  // Al ganar el foco y no solo al montarse: si la pantalla ya estaba abierta en la pila,
  // volver a ella tras una llamada no recargaba y parecía vacía
  useFocusEffect(
    useCallback(() => {
      loadLogs();
    }, [])
  );

  const loadLogs = async () => {
    const { logs: logsData, error } = await LogsService.getLogsDetallado();
    setLogs(logsData);
    setErrorLectura(error);
  };

  /** Escribe una línea por el mismo camino nativo y recarga: prueba el registro sin llamar. */
  const probarRegistro = async () => {
    const ok = await LogsService.logInfo(`📝 Prueba de registro desde la app (${new Date().toLocaleTimeString()})`);
    await loadLogs();
    if (!ok) {
      Alert.alert('❌ No se pudo escribir', 'El módulo de logs no respondió al escribir.');
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadLogs();
    setRefreshing(false);
  };

  const handleClearLogs = () => {
    Alert.alert(
      '🗑️ Borrar Logs',
      '¿Estás seguro de que quieres borrar todos los logs?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Borrar',
          style: 'destructive',
          onPress: async () => {
            const success = await LogsService.clearLogs();
            if (success) {
              setLogs([]);
              Alert.alert('✅ Logs borrados');
            }
          },
        },
      ]
    );
  };

  const getLevelColor = (level: string) => {
    switch (level) {
      case 'ERROR':
        return c.peligro;
      case 'WARNING':
        return c.naranja;
      case 'INFO':
        return c.primario;
      case 'DEBUG':
        return c.neutro;
      default:
        return c.neutro;
    }
  };

  const getLevelIcon = (level: string) => {
    switch (level) {
      case 'ERROR':
        return '❌';
      case 'WARNING':
        return '⚠️';
      case 'INFO':
        return 'ℹ️';
      case 'DEBUG':
        return '🔍';
      default:
        return '📝';
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>📋 Logs de Debug</Text>
        <Text style={styles.subtitle}>
          Total: {logs.length} {logs.length === 1 ? 'log' : 'logs'}
        </Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity style={styles.refreshButton} onPress={handleRefresh}>
          <Text style={styles.buttonText}>🔄 Actualizar</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.testButton} onPress={probarRegistro}>
          <Text style={styles.buttonText}>📝 Probar registro</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.clearButton}
          onPress={handleClearLogs}
          disabled={logs.length === 0}
        >
          <Text style={styles.buttonText}>🗑️ Borrar Todo</Text>
        </TouchableOpacity>
      </View>

      {errorLectura && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText} selectable>⚠️ No se pudieron leer los logs: {errorLectura}</Text>
        </View>
      )}

      <ScrollView
        style={styles.logsContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      >
        {logs.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No hay logs todavía</Text>
            <Text style={styles.emptySubtext}>
              Los logs de debug aparecerán aquí
            </Text>
          </View>
        ) : (
          logs.map((log, index) => (
            <View key={index} style={styles.logEntry}>
              <View style={styles.logHeader}>
                <Text style={styles.logTimestamp}>{log.timestamp}</Text>
                <View
                  style={[
                    styles.logLevelBadge,
                    { backgroundColor: getLevelColor(log.level) },
                  ]}
                >
                  <Text style={styles.logLevelText}>
                    {getLevelIcon(log.level)} {log.level}
                  </Text>
                </View>
              </View>
              <Text style={styles.logMessage}>{log.message}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.fondo,
  },
  header: {
    backgroundColor: c.tarjeta,
    padding: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: c.texto,
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 14,
    color: c.textoTenue,
  },
  actions: {
    flexDirection: 'row',
    padding: 10,
    gap: 10,
    backgroundColor: c.tarjeta,
    borderBottomWidth: 1,
    borderBottomColor: c.borde,
  },
  refreshButton: {
    flex: 1,
    backgroundColor: c.exito,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  testButton: {
    flex: 1,
    backgroundColor: c.neutro,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  errorBox: {
    backgroundColor: c.avisoFondo,
    borderLeftWidth: 4,
    borderLeftColor: c.aviso,
    padding: 10,
    margin: 10,
    marginBottom: 0,
    borderRadius: 6,
  },
  errorText: {
    fontSize: 12,
    color: c.avisoTexto,
    fontFamily: 'monospace',
  },
  clearButton: {
    flex: 1,
    backgroundColor: c.peligro,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: {
    color: c.sobreColor,
    fontWeight: 'bold',
    fontSize: 14,
  },
  logsContainer: {
    flex: 1,
    padding: 10,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
  },
  emptyText: {
    fontSize: 18,
    color: c.textoTenue,
    marginBottom: 10,
  },
  emptySubtext: {
    fontSize: 14,
    color: c.textoTenue,
  },
  logEntry: {
    backgroundColor: c.tarjeta,
    padding: 12,
    marginBottom: 8,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: c.acento,
    shadowColor: c.sombra,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  logTimestamp: {
    fontSize: 12,
    color: c.textoTenue,
    fontFamily: 'monospace',
  },
  logLevelBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  logLevelText: {
    color: c.sobreColor,
    fontSize: 11,
    fontWeight: 'bold',
  },
  logMessage: {
    fontSize: 14,
    color: c.texto,
    fontFamily: 'monospace',
  },
});

export default LogsScreen;
