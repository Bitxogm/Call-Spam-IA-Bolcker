// src/screens/AnswerHangupSettingsScreen.tsx
import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ScrollView, Alert, AppState, PermissionsAndroid, Platform, Linking, Permission } from 'react-native';
import { answerHangupService } from '../services/AnswerHangupService';
import { cambiarModo, textoCambio } from '../services/CambioModo';
import { Modo } from '../utils/estadoProteccion';
import Interruptor from '../components/Interruptor';
import { Paleta } from '../theme/paleta';
import { useEstilos } from '../theme/TemaContext';

type AnswerHangupSettingsScreenProps = {
  navigation: any;
};

export default function AnswerHangupSettingsScreen({ navigation }: AnswerHangupSettingsScreenProps) {
  const styles = useEstilos(crearEstilos);
  const [isEnabled, setIsEnabled] = useState(false);
  const [mode, setMode] = useState<Modo>('HANGUP_IMMEDIATELY');
  const [cambiando, setCambiando] = useState(false);
  const [delay, setDelay] = useState(2);
  const [loading, setLoading] = useState(true);
  // null = aún sin comprobar: no se muestra ni el aviso ni la confirmación
  const [isAccessibilityEnabled, setIsAccessibilityEnabled] = useState<boolean | null>(null);
  const [checkingAccessibility, setCheckingAccessibility] = useState(false);

  // Cargar configuración al iniciar
  useEffect(() => {
    loadSettings();
    checkAccessibilityService();

    // Al volver de los ajustes de Android, el servicio puede haber cambiado
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') checkAccessibilityService();
    });
    return () => suscripcion.remove();
  }, []);

  // Verificar Accessibility Service cuando cambie el modo o se active
  useEffect(() => {
    if (isEnabled && mode === 'HANGUP_IMMEDIATELY') {
      checkAccessibilityService();
    }
  }, [mode, isEnabled]);

  const loadSettings = async () => {
    try {
      const config = await answerHangupService.getConfiguration();

      setIsEnabled(config.enabled);
      setMode(config.mode);
      setDelay(config.hangupDelay);

      console.log('⚙️ Configuración cargada:', config);
    } catch (error) {
      console.log('❌ Error cargando configuración:', error);
      Alert.alert('Error', 'No se pudo cargar la configuración');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleEnabled = async (value: boolean) => {
    // Si se está activando, verificar permisos primero
    if (value) {
      const hasPermissions = await checkAndRequestPermissions();
      if (!hasPermissions) {
        Alert.alert(
          '⚠️ Permisos Faltantes',
          'Se requieren permisos de lectura del registro de llamadas para responder al spam.',
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Configuración',
              onPress: () => {
                Linking.openSettings();
              }
            }
          ]
        );
        return;
      }
    }

    try {
      await answerHangupService.setEnabled(value);
      setIsEnabled(value);

      Alert.alert(
        value ? '✅ Activado' : '⚠️ Desactivado',
        value
          ? 'Respuesta automática activada. Las llamadas spam serán procesadas automáticamente.'
          : 'Respuesta automática desactivada. Solo se usarán otras medidas de bloqueo.'
      );
    } catch (error) {
      Alert.alert('Error', 'No se pudo cambiar el estado');
    }
  };

  /**
   * Muestra diagnóstico de permisos (botón de debug)
   */
  const showPermissionDiagnostic = async () => {
    try {
      const permissions = await answerHangupService.checkCallLogPermission();

      Alert.alert(
        '📋 Diagnóstico de Permisos',
        `READ_PHONE_STATE: ${permissions.hasPhoneState ? '✅ Permitido' : '❌ DENEGADO'}\n` +
        `READ_CALL_LOG: ${permissions.hasCallLog ? '✅ Permitido' : '❌ DENEGADO (CRÍTICO!)'}\n` +
        `ANSWER_PHONE_CALLS: ${permissions.hasAnswerCalls ? '✅ Permitido' : '❌ DENEGADO'}\n\n` +
        `Estado general: ${permissions.allGranted ? '✅ TODO OK' : '⚠️ FALTAN PERMISOS'}`,
        permissions.allGranted
          ? [{ text: 'OK' }]
          : [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Ir a Configuración',
              onPress: () => Linking.openSettings()
            }
          ]
      );
    } catch (error) {
      Alert.alert('Error', 'No se pudo verificar permisos');
    }
  };

  /**
   * Verifica y solicita permisos necesarios para Answer+Hangup
   */
  const checkAndRequestPermissions = async (): Promise<boolean> => {
    try {
      // Verificar permisos actuales
      const permissions = await answerHangupService.checkCallLogPermission();

      console.log('📋 Permisos actuales:', permissions);

      // Si todos los permisos ya están concedidos
      if (permissions.allGranted) {
        return true;
      }

      // Solicitar permisos faltantes
      const permissionsToRequest: Permission[] = [];

      if (!permissions.hasPhoneState) {
        permissionsToRequest.push(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE);
      }
      if (!permissions.hasCallLog) {
        permissionsToRequest.push(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
      }
      if (!permissions.hasAnswerCalls) {
        permissionsToRequest.push(PermissionsAndroid.PERMISSIONS.ANSWER_PHONE_CALLS);
      }

      if (permissionsToRequest.length === 0) {
        return true;
      }

      console.log('📋 Solicitando permisos:', permissionsToRequest);

      // Solicitar todos los permisos a la vez
      const results = await PermissionsAndroid.requestMultiple(permissionsToRequest);

      console.log('📋 Resultados:', results);

      // Verificar si todos fueron concedidos
      const allGranted = Object.values(results).every(
        result => result === PermissionsAndroid.RESULTS.GRANTED
      );

      if (allGranted) {
        Alert.alert(
          '✅ Permisos Concedidos',
          'Todos los permisos necesarios han sido concedidos.'
        );
      } else {
        Alert.alert(
          '⚠️ Permisos Faltantes',
          'Algunos permisos no fueron concedidos. La respuesta automática puede fallar.\n\n' +
          'CRÍTICO: El permiso "Registro de llamadas" es necesario para detectar llamadas entrantes en Android 9+.'
        );
      }

      return allGranted;
    } catch (error) {
      console.error('❌ Error solicitando permisos:', error);
      Alert.alert('Error', 'No se pudieron solicitar los permisos');
      return false;
    }
  };

  /**
   * Verifica si el Accessibility Service está habilitado
   */
  const checkAccessibilityService = async () => {
    try {
      setCheckingAccessibility(true);
      const enabled = await answerHangupService.isAccessibilityServiceEnabled();
      setIsAccessibilityEnabled(enabled);
      console.log('♿ Accessibility Service:', enabled ? 'HABILITADO' : 'DESHABILITADO');
    } catch (error) {
      console.error('❌ Error verificando Accessibility Service:', error);
      setIsAccessibilityEnabled(false);
    } finally {
      setCheckingAccessibility(false);
    }
  };

  /**
   * Abre la configuración de Accesibilidad
   */
  const openAccessibilitySettings = async () => {
    try {
      await answerHangupService.openAccessibilitySettings();

      Alert.alert(
        '📱 Configuración de Accesibilidad',
        'Pasos a seguir:\n\n' +
        '1. Busca "SpamBlocker" o "SpamBlockerApp" en la lista\n' +
        '2. Activa el servicio moviendo el interruptor\n' +
        '3. Acepta el permiso cuando se solicite\n' +
        '4. Regresa a esta pantalla\n\n' +
        'Cuando regreses, la app verificará automáticamente el estado.',
        [{ text: 'OK' }]
      );
    } catch (error) {
      Alert.alert('Error', 'No se pudo abrir la configuración de Accesibilidad');
    }
  };

  const handleModeChange = async (newMode: Modo) => {
    if (cambiando) return;
    setCambiando(true);
    try {
      const { titulo, texto } = textoCambio(newMode, await cambiarModo(newMode));
      setMode(newMode);
      Alert.alert(titulo, texto);
    } catch (error) {
      console.error('Error cambiando modo:', error);
      Alert.alert('Error', 'No se pudo cambiar el modo');
    } finally {
      setCambiando(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <Text style={styles.loadingText}>⚙️ Cargando configuración...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent}>

      {/* HEADER */}
      <View style={styles.header}>
        <Text style={styles.title}>📵 Respuesta al spam</Text>
        <Text style={styles.subtitle}>Qué pasa cuando te llama un spammer</Text>
      </View>

      {/* BOTÓN DE DIAGNÓSTICO (solo desarrollo) */}
      {__DEV__ && (
        <TouchableOpacity
          style={styles.diagnosticButton}
          onPress={showPermissionDiagnostic}
        >
          <Text style={styles.diagnosticButtonText}>🔍 Verificar Permisos</Text>
        </TouchableOpacity>
      )}

      {/* ADVERTENCIA DE ACCESSIBILITY SERVICE */}
      {isEnabled && mode === 'HANGUP_IMMEDIATELY' && isAccessibilityEnabled === false && (
        <View style={styles.accessibilityWarning}>
          <View style={styles.warningHeader}>
            <Text style={styles.warningIcon}>⚠️</Text>
            <Text style={styles.warningTitle}>Servicio de Accesibilidad Requerido</Text>
          </View>

          <Text style={styles.warningText}>
            El Modo 1 necesita el Servicio de Accesibilidad de SpamBlocker. Sin él, la app detecta el spam pero no cuelga.
          </Text>

          <Text style={styles.warningDescription}>
            Este servicio permite que la app conteste y cuelgue las llamadas spam.
            Los modos 2 y 3 no lo necesitan.
          </Text>

          <TouchableOpacity
            style={styles.accessibilityButton}
            onPress={openAccessibilitySettings}
          >
            <Text style={styles.accessibilityButtonText}>♿ Abrir Configuración de Accesibilidad</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.recheckButton}
            onPress={checkAccessibilityService}
            disabled={checkingAccessibility}
          >
            <Text style={styles.recheckButtonText}>
              {checkingAccessibility ? '🔄 Verificando...' : '🔄 Verificar de nuevo'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* CONFIRMACIÓN DE ACCESSIBILITY SERVICE */}
      {isEnabled && mode === 'HANGUP_IMMEDIATELY' && isAccessibilityEnabled === true && (
        <View style={styles.accessibilitySuccess}>
          <Text style={styles.successIcon}>✅</Text>
          <Text style={styles.successText}>Servicio de Accesibilidad activado correctamente</Text>
        </View>
      )}

      {/* ENABLE/DISABLE */}
      <View style={styles.section}>
        <View style={styles.switchContainer}>
          <View style={styles.switchLabel}>
            <Text style={styles.sectionTitle}>Respuesta automática</Text>
            <Text style={styles.sectionDescription}>
              Aplicar el modo elegido a las llamadas spam
            </Text>
          </View>
          <Interruptor valor={isEnabled} onCambio={handleToggleEnabled} etiqueta="Respuesta automática" />
        </View>
      </View>

      {/* SELECTOR DE MODO */}
      {isEnabled && (
        <>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Modo de Acción</Text>
            <Text style={styles.sectionDescription}>
              {cambiando ? 'Cambiando…' : '¿Qué hacer con las llamadas spam?'}
            </Text>

            {/* MODO 1: Colgar inmediatamente */}
            <TouchableOpacity
              style={[
                styles.modeOption,
                mode === 'HANGUP_IMMEDIATELY' && styles.modeOptionSelected
              ]}
              onPress={() => handleModeChange('HANGUP_IMMEDIATELY')}
            >
              <View style={styles.modeHeader}>
                <Text style={styles.modeIcon}>📵</Text>
                <Text style={styles.modeTitle}>Modo 1: Colgar Inmediatamente</Text>
              </View>
              <Text style={styles.modeDescription}>
                La app contesta y cuelga a {delay === 1 ? 'un segundo' : `los ${delay} segundos`}. El tiempo se cambia en Ajustes.
              </Text>
              {mode === 'HANGUP_IMMEDIATELY' && (
                <Text style={styles.modeStatus}>✅ Activo</Text>
              )}
            </TouchableOpacity>

            {/* MODO 2: Mensaje Fijo (Backend) */}
            <TouchableOpacity
              style={[
                styles.modeOption,
                mode === 'BACKEND_FIXED' && styles.modeOptionSelected
              ]}
              onPress={() => handleModeChange('BACKEND_FIXED')}
            >
              <View style={styles.modeHeader}>
                <Text style={styles.modeIcon}>🔊</Text>
                <Text style={styles.modeTitle}>Modo 2: Mensaje Fijo</Text>
              </View>
              <Text style={styles.modeDescription}>
                El móvil rechaza la llamada y el servidor contesta con un mensaje fijo.
              </Text>
              {mode === 'BACKEND_FIXED' && (
                <Text style={styles.modeStatus}>✅ Activo</Text>
              )}
            </TouchableOpacity>

            {/* MODO 3: Conversación con IA */}
            <TouchableOpacity
              style={[
                styles.modeOption,
                mode === 'BACKEND_AI' && styles.modeOptionSelected
              ]}
              onPress={() => handleModeChange('BACKEND_AI')}
            >
              <View style={styles.modeHeader}>
                <Text style={styles.modeIcon}>🤖</Text>
                <Text style={styles.modeTitle}>Modo 3: Conversación con IA</Text>
              </View>
              <Text style={styles.modeDescription}>
                El móvil rechaza la llamada y Manolo, Paquita o Patxi hablan con el spammer desde el servidor.
              </Text>
              {mode === 'BACKEND_AI' && (
                <Text style={styles.modeStatus}>✅ Activo</Text>
              )}
            </TouchableOpacity>
          </View>

          {/* INFO ADICIONAL */}
          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>ℹ️ Información</Text>
            <Text style={styles.infoText}>
              • Solo actúa con las llamadas detectadas como spam{'\n'}
              • Requiere permiso "Registro de llamadas" (READ_CALL_LOG){'\n'}
              • Los modos 2 y 3 activan el desvío del operador (*67*919933065#); el Modo 1 lo quita (##67#){'\n'}
              • Al rechazar un spam, el operador lo desvía al servidor: tu móvil no suena{'\n'}
              • Atiende el mensaje fijo (Modo 2) o Manolo, Paquita o Patxi (Modo 3).
            </Text>
          </View>
        </>
      )}

    </ScrollView>
  );
}

const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.fondo,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  loadingContainer: {
    flex: 1,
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
    marginBottom: 30,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: c.marca,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: c.textoSuave,
  },
  diagnosticButton: {
    backgroundColor: c.primario,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 20,
  },
  diagnosticButtonText: {
    color: c.sobreColor,
    fontSize: 16,
    fontWeight: 'bold',
  },
  section: {
    marginBottom: 25,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: c.texto,
    marginBottom: 8,
  },
  sectionDescription: {
    fontSize: 14,
    color: c.textoTenue,
    marginBottom: 15,
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: c.tarjeta,
    padding: 16,
    borderRadius: 12,
  },
  switchLabel: {
    flex: 1,
    marginRight: 12,
  },
  modeOption: {
    backgroundColor: c.tarjeta,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  modeOptionSelected: {
    borderColor: c.acento,
    backgroundColor: c.infoFondo,
  },
  modeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  modeIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  modeTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: c.texto,
    flex: 1,
  },
  modeDescription: {
    fontSize: 14,
    color: c.textoSuave,
    lineHeight: 20,
  },
  modeStatus: {
    fontSize: 14,
    fontWeight: 'bold',
    color: c.exitoTexto,
    marginTop: 8,
  },
  infoBox: {
    backgroundColor: c.infoFondo,
    padding: 16,
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: c.acento,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: c.texto,
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: c.textoSuave,
    lineHeight: 22,
  },
  accessibilityWarning: {
    backgroundColor: c.avisoFondo,
    padding: 16,
    borderRadius: 12,
    marginBottom: 20,
    borderWidth: 2,
    borderColor: c.aviso,
  },
  warningHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  warningIcon: {
    fontSize: 24,
    marginRight: 8,
  },
  warningTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: c.avisoTexto,
    flex: 1,
  },
  warningText: {
    fontSize: 14,
    color: c.avisoTexto,
    marginBottom: 12,
    lineHeight: 20,
    fontWeight: '600',
  },
  warningDescription: {
    fontSize: 13,
    color: c.textoSuave,
    marginBottom: 16,
    lineHeight: 19,
  },
  accessibilityButton: {
    backgroundColor: c.naranja,
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  accessibilityButtonText: {
    color: c.sobreColor,
    fontSize: 15,
    fontWeight: 'bold',
  },
  recheckButton: {
    backgroundColor: c.tarjeta,
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: c.borde,
  },
  recheckButtonText: {
    color: c.textoSuave,
    fontSize: 14,
    fontWeight: '600',
  },
  accessibilitySuccess: {
    backgroundColor: c.exitoFondo,
    padding: 14,
    borderRadius: 12,
    marginBottom: 20,
    borderWidth: 2,
    borderColor: c.exitoTexto,
    flexDirection: 'row',
    alignItems: 'center',
  },
  successIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  successText: {
    fontSize: 15,
    color: c.exitoTexto,
    fontWeight: '600',
    flex: 1,
  },
});
