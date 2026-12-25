// src/screens/SpamNumbersScreen.tsx
import React, { useState, useEffect } from 'react';
import { 
  StyleSheet, 
  Text, 
  View, 
  TouchableOpacity, 
  Alert, 
  FlatList,
  TextInput,
  Modal 
} from 'react-native';

// Importar servicios
import { sincronizarListaNegra, desbloquearNumero } from '../services/ListaNegraSync';
import { databaseService, SpamNumber } from '../services/DataBaseService';
import { blacklistService } from '../services/BlacklistService';
import answerHangupService from '../services/AnswerHangupService';
import { Paleta } from '../theme/paleta';
import { useEstilos, useTema } from '../theme/TemaContext';

// Props de la pantalla
type SpamNumbersScreenProps = {
  navigation: any;
};

export default function SpamNumbersScreen({ navigation }: SpamNumbersScreenProps) {
  const styles = useEstilos(crearEstilos);
  const { c } = useTema();
  // Estados
  const [spamNumbers, setSpamNumbers] = useState<SpamNumber[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [newNumber, setNewNumber] = useState('');
  const [newReason, setNewReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [showDebug, setShowDebug] = useState(false);
  const [debugInfo, setDebugInfo] = useState<any>(null);
  const [verificationResults, setVerificationResults] = useState<Map<string, boolean>>(new Map());
  const [isVerifying, setIsVerifying] = useState(false);

  // Cargar datos desde la base de datos al iniciar la pantalla
  useEffect(() => {
    loadSpamNumbers();
  }, []);

  // Función para cargar números desde la base de datos
  const loadSpamNumbers = async () => {
    try {
      // Antes de pintar: que aparezca lo bloqueado desde Java ("Pasar y bloquear"…)
      // y que bloquee de verdad lo que se ve. Si falla, se pinta igual
      try {
        await sincronizarListaNegra();
      } catch (error) {
        console.warn('⚠️ No se pudo sincronizar la lista negra:', error);
      }
      console.log('📋 Cargando números desde la base de datos...');
      const numbers = await databaseService.getSpamNumbers();
      setSpamNumbers(numbers);
      console.log(`✅ Cargados ${numbers.length} números spam`);
    } catch (error) {
      console.log('❌ Error cargando números:', error);
      Alert.alert('Error', 'No se pudieron cargar los números spam');
    } finally {
      setLoading(false);
    }
  };

  // 🔍 Función para cargar información de debug
  const loadDebugInfo = async () => {
    try {
      const info = await databaseService.getDebugInfo();
      setDebugInfo(info);
      console.log('🔍 Debug info cargada:', info);
    } catch (error) {
      console.log('❌ Error cargando debug info:', error);
    }
  };

  // 🧪 Función para verificar prefijos bloqueados (hardcoded)
  const verifyAllPrefixes = async () => {
    setIsVerifying(true);
    const results = new Map<string, boolean>();

    try {
      console.log('🧪 Verificando prefijos bloqueados...');

      for (const spamNumber of spamNumbers) {
        try {
          const result = await answerHangupService.testPrefixBlocking(spamNumber.number);
          results.set(spamNumber.number, result.wouldBeBlocked);

          if (result.wouldBeBlocked) {
            console.log(`✅ ${spamNumber.number} → Bloqueado (prefijo ${result.matchedPrefix})`);
          }
        } catch (error) {
          console.error(`❌ Error verificando ${spamNumber.number}:`, error);
          results.set(spamNumber.number, false);
        }
      }

      setVerificationResults(results);

      const blockedCount = Array.from(results.values()).filter(v => v).length;
      Alert.alert(
        '🧪 Verificación Completa',
        `${blockedCount} de ${spamNumbers.length} números serán bloqueados por el sistema hardcoded.\n\n✅ Bloqueo garantizado para números con prefijos: 800, 900, 901, 902, 803, 806, 807, 905`,
        [{ text: 'OK' }]
      );

    } catch (error) {
      console.error('❌ Error en verificación:', error);
      Alert.alert('Error', 'No se pudo completar la verificación');
    } finally {
      setIsVerifying(false);
    }
  };

  // Función para eliminar número de la base de datos
  const deleteSpamNumber = (id: number, number: string) => {
    Alert.alert(
      "🗑️ Eliminar Número",
      `¿Seguro que quieres eliminar ${number}?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              // Fuera del filtro nativo y de todas sus filas, en cualquier formato
              const ok = await desbloquearNumero(number);

              if (ok) {
                // Recargar la lista desde la base de datos
                await loadSpamNumbers();
                Alert.alert("✅ Eliminado", "Número eliminado de la lista negra");
              } else {
                Alert.alert("❌ Error", "No se pudo eliminar el número");
              }
            } catch (error) {
              console.log('❌ Error eliminando:', error);
              Alert.alert("❌ Error", "Error eliminando el número");
            }
          }
        }
      ]
    );
  };

  // Función para añadir nuevo número a la base de datos
  const addSpamNumber = async () => {
    if (newNumber.trim() === '') {
      Alert.alert("⚠️ Error", "Introduce un número válido");
      return;
    }

    try {
      // ✅ DUAL STORAGE: SharedPreferences (para bloqueo) + SQLite (para UI)
      const [prefsSuccess, dbSuccess] = await Promise.all([
        blacklistService.addNumber(newNumber.trim()),
        databaseService.addSpamNumber(
          newNumber.trim(),
          newReason.trim() || 'Sin motivo especificado',
          'manual'
        )
      ]);

      if (prefsSuccess && dbSuccess) {
        // Recargar la lista desde la base de datos
        await loadSpamNumbers();
        setNewNumber(''); // Limpiar formulario
        setNewReason('');
        setModalVisible(false); // Cerrar modal
        Alert.alert("✅ Añadido", "Número añadido a la lista negra");
      } else {
        Alert.alert("❌ Error", "No se pudo añadir el número");
      }
    } catch (error) {
      console.log('❌ Error añadiendo:', error);
      Alert.alert("❌ Error", "Error añadiendo el número");
    }
  };

  // Renderizar cada elemento de la lista
  const renderSpamNumber = ({ item }: { item: SpamNumber }) => {
    const isHardcodeBlocked = verificationResults.get(item.number);

    return (
      <View style={styles.spamCard}>
        <View style={styles.spamInfo}>
          <View style={styles.numberRow}>
            <Text style={styles.spamNumber}>📞 {item.number}</Text>
            {isHardcodeBlocked !== undefined && (
              <View style={[styles.badge, isHardcodeBlocked ? styles.badgeBlocked : styles.badgeDb]}>
                <Text style={styles.badgeText}>
                  {isHardcodeBlocked ? '🔒 Hardcoded' : '📋 BD'}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.spamReason}>{item.reason}</Text>
          <Text style={styles.spamSource}>
            {item.source === 'manual' && '👤 Manual'}
            {item.source === 'auto' && '🤖 Automático'}
            {item.source === 'reported' && '🚨 Reportado'}
            {' • '} {item.date_added}
          </Text>
        </View>

        {/* Botón eliminar (solo si es manual) */}
        {item.source === 'manual' && (
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={() => deleteSpamNumber(item.id, item.number)}
          >
            <Text style={styles.deleteText}>🗑️</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  // Mostrar loading mientras cargan los datos
  if (loading) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <Text style={styles.loadingText}>📋 Cargando números spam...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      
      {/* HEADER CON ESTADÍSTICAS */}
      <View style={styles.header}>
        <Text style={styles.totalCount}>
          📋 {spamNumbers.length} números bloqueados
        </Text>
      </View>

      {/* BOTONES DE ACCIÓN */}
      <View style={styles.actionsContainer}>
        <TouchableOpacity style={styles.addButton} onPress={() => setModalVisible(true)}>
          <Text style={styles.buttonText}>➕ Añadir Número</Text>
        </TouchableOpacity>
      </View>

      {/* Herramientas de desarrollo: fuera de builds de release */}
      {__DEV__ && (
        <>
        {/* BOTÓN DE VERIFICACIÓN */}
        <View style={styles.verifyContainer}>
          <TouchableOpacity
            style={[styles.verifyButton, isVerifying && styles.verifyButtonDisabled]}
            onPress={verifyAllPrefixes}
            disabled={isVerifying || spamNumbers.length === 0}
          >
            <Text style={styles.buttonText}>
              {isVerifying ? '⏳ Verificando...' : '🧪 Verificar Prefijos Bloqueados'}
            </Text>
          </TouchableOpacity>
          <Text style={styles.verifyHint}>
            Comprueba qué números están bloqueados por el sistema hardcoded (800, 900, etc.)
          </Text>
        </View>

        {/* 🔍 SECCIÓN DEBUG */}
        <TouchableOpacity
          style={styles.debugToggle}
          onPress={() => {
            setShowDebug(!showDebug);
            if (!showDebug && !debugInfo) loadDebugInfo();
          }}
        >
          <Text style={styles.debugToggleText}>
            {showDebug ? '🔽' : '▶️'} DEBUG: Ver info de Base de Datos
          </Text>
        </TouchableOpacity>

        {showDebug && debugInfo && (
          <View style={styles.debugContainer}>
            <Text style={styles.debugTitle}>🔍 Información de Debug</Text>

            <View style={styles.debugSection}>
              <Text style={styles.debugLabel}>📍 Ruta BD:</Text>
              <Text style={styles.debugValue}>{debugInfo.dbPath}</Text>
            </View>

            <View style={styles.debugSection}>
              <Text style={styles.debugLabel}>📊 Total números:</Text>
              <Text style={styles.debugValue}>
                {debugInfo.totalNumbers} ({debugInfo.activeNumbers} activos, {debugInfo.inactiveNumbers} inactivos)
              </Text>
            </View>

            <Text style={styles.debugSubtitle}>📋 Números en BD (con normalización):</Text>
            {debugInfo.numbers.map((num: any, index: number) => (
              <View key={index} style={styles.debugNumber}>
                <Text style={styles.debugValue}>
                  {num.is_active ? '✅' : '❌'} {num.number} → {num.normalized}
                </Text>
              </View>
            ))}

            <TouchableOpacity
              style={styles.debugRefreshButton}
              onPress={loadDebugInfo}
            >
              <Text style={styles.buttonText}>🔄 Actualizar Debug Info</Text>
            </TouchableOpacity>
          </View>
        )}
        </>
      )}

      {/* LISTA DE NÚMEROS SPAM */}
      <FlatList
        data={spamNumbers}
        renderItem={renderSpamNumber}
        keyExtractor={(item) => item.id.toString()}
        style={styles.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>📭 No hay números bloqueados</Text>
            <Text style={styles.emptySubText}>Añade números manualmente o usa prefijos automáticos</Text>
          </View>
        }
      />

      {/* MODAL PARA AÑADIR NÚMERO */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>➕ Añadir Número Spam</Text>
            
            {/* Input para número */}
            <TextInput
              style={styles.input}
              placeholder="Número de teléfono"
              placeholderTextColor={c.textoTenue}
              value={newNumber}
              onChangeText={setNewNumber}
              keyboardType="phone-pad"
            />
            
            {/* Input para motivo */}
            <TextInput
              style={styles.input}
              placeholder="Motivo (opcional)"
              placeholderTextColor={c.textoTenue}
              value={newReason}
              onChangeText={setNewReason}
            />
            
            {/* Botones del modal */}
            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.cancelButton} 
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.buttonText}>Cancelar</Text>
              </TouchableOpacity>
              
              <TouchableOpacity style={styles.saveButton} onPress={addSpamNumber}>
                <Text style={styles.buttonText}>Guardar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// Estilos (los mismos de antes + nuevos para loading)
const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.fondo,
    padding: 20,
  },
  loadingContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: c.textoSuave,
    fontSize: 18,
    fontWeight: 'bold',
  },
  header: {
    alignItems: 'center',
    marginBottom: 20,
  },
  totalCount: {
    fontSize: 18,
    color: c.textoSuave,
    fontWeight: 'bold',
  },
  actionsContainer: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  addButton: {
    flex: 1,
    backgroundColor: c.exito,
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonText: {
    color: c.sobreColor,
    fontWeight: 'bold',
    fontSize: 16,
  },
  list: {
    flex: 1,
  },
  spamCard: {
    backgroundColor: c.tarjeta,
    padding: 15,
    borderRadius: 10,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  spamInfo: {
    flex: 1,
  },
  spamNumber: {
    fontSize: 18,
    fontWeight: 'bold',
    color: c.marca,
    marginBottom: 5,
  },
  spamReason: {
    fontSize: 14,
    color: c.textoSuave,
    marginBottom: 5,
  },
  spamSource: {
    fontSize: 12,
    color: c.textoTenue,
  },
  deleteButton: {
    padding: 10,
  },
  deleteText: {
    fontSize: 20,
  },
  emptyContainer: {
    alignItems: 'center',
    marginTop: 50,
  },
  emptyText: {
    fontSize: 18,
    color: c.textoTenue,
    marginBottom: 10,
  },
  emptySubText: {
    fontSize: 14,
    color: c.textoTenue,
    textAlign: 'center',
  },
  // Estilos del modal (iguales que antes)
  modalContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.velo,
  },
  modalContent: {
    backgroundColor: c.tarjeta,
    padding: 20,
    borderRadius: 15,
    width: '90%',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: c.marca,
    textAlign: 'center',
    marginBottom: 20,
  },
  input: {
    backgroundColor: c.fondo,
    color: c.texto,
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
    fontSize: 16,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: c.neutro,
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveButton: {
    flex: 1,
    backgroundColor: c.exito,
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  // Estilos DEBUG
  debugToggle: {
    backgroundColor: c.naranja,
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
    alignItems: 'center',
  },
  debugToggleText: {
    color: c.sobreColor,
    fontWeight: 'bold',
    fontSize: 14,
  },
  debugContainer: {
    backgroundColor: c.tarjeta,
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
    borderWidth: 2,
    borderColor: c.aviso,
  },
  debugTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: c.avisoTexto,
    marginBottom: 15,
    textAlign: 'center',
  },
  debugSection: {
    marginBottom: 10,
  },
  debugLabel: {
    fontSize: 14,
    fontWeight: 'bold',
    color: c.avisoTexto,
    marginBottom: 5,
  },
  debugValue: {
    fontSize: 12,
    color: c.textoSuave,
    fontFamily: 'monospace',
  },
  debugSubtitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: c.avisoTexto,
    marginTop: 15,
    marginBottom: 10,
  },
  debugNumber: {
    backgroundColor: c.fondo,
    padding: 8,
    borderRadius: 5,
    marginBottom: 5,
  },
  debugRefreshButton: {
    backgroundColor: c.naranja,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 15,
  },
  // Estilos para verificación de prefijos
  verifyContainer: {
    marginBottom: 15,
  },
  verifyButton: {
    backgroundColor: c.neutro,
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  verifyButtonDisabled: {
    backgroundColor: c.neutro,
    opacity: 0.6,
  },
  verifyHint: {
    fontSize: 12,
    color: c.textoTenue,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  // Estilos para badges de verificación
  numberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
    marginLeft: 10,
  },
  badgeBlocked: {
    backgroundColor: c.exito,
  },
  badgeDb: {
    backgroundColor: c.primario,
  },
  badgeText: {
    color: c.sobreColor,
    fontSize: 10,
    fontWeight: 'bold',
  },
});