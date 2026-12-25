// src/screens/FiltrosScreen.tsx
// Qué llamadas se bloquean. Los interruptores se guardan en SharedPreferences, que lee el filtro nativo.
import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator
} from 'react-native';
import { check, request, PERMISSIONS, RESULTS } from 'react-native-permissions';
import ContactsService from '../services/ContactsService';
import PaisesPermitidos from '../components/PaisesPermitidos';
import Interruptor from '../components/Interruptor';
import { Paleta } from '../theme/paleta';
import { useEstilos, useTema } from '../theme/TemaContext';
import { ordenFiltros } from '../utils/ordenFiltros';
import { Pais } from '../utils/paises';

export default function FiltrosScreen() {
  const styles = useEstilos(crearEstilos);
  const { c } = useTema();
  const [modoRadical, setModoRadical] = useState(false);
  const [bloquear400, setBloquear400] = useState(true);
  const [bloquearExtranjeros, setBloquearExtranjeros] = useState(false);
  // null = no se pudieron leer: no se deja editar, para no pisar los guardados
  const [paisesPermitidos, setPaisesPermitidos] = useState<Pais[] | null>(null);
  const [hasContactsPermission, setHasContactsPermission] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSettings();
    checkContactsPermission();
  }, []);

  /**
   * Carga la configuración actual del Modo Radical
   */
  const loadSettings = async () => {
    try {
      const radicalEnabled = await ContactsService.isModoRadicalEnabled();
      const prefijo400Enabled = await ContactsService.isBloquearPrefijo400Enabled();

      setModoRadical(radicalEnabled);
      setBloquear400(prefijo400Enabled);
      setBloquearExtranjeros(await ContactsService.isBloquearExtranjerosEnabled());
      setPaisesPermitidos(await ContactsService.getPaisesPermitidos());

      console.log(`🔧 Modo Radical: ${radicalEnabled ? 'ON' : 'OFF'}`);
    } catch (error) {
      console.error('❌ Error cargando settings:', error);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Verifica si tenemos permiso de lectura de contactos
   */
  const checkContactsPermission = async () => {
    try {
      const result = await check(PERMISSIONS.ANDROID.READ_CONTACTS);
      setHasContactsPermission(result === RESULTS.GRANTED);
      console.log(`📇 Permiso READ_CONTACTS: ${result}`);
    } catch (error) {
      console.error('❌ Error verificando permiso:', error);
    }
  };

  /**
   * Solicita permiso de lectura de contactos
   */
  const requestContactsPermission = async () => {
    try {
      const result = await request(PERMISSIONS.ANDROID.READ_CONTACTS);
      setHasContactsPermission(result === RESULTS.GRANTED);

      if (result === RESULTS.GRANTED) {
        Alert.alert('✅ Permiso Concedido', 'La app ya puede reconocer a tus contactos.');
      } else {
        Alert.alert(
          '❌ Permiso Denegado',
          'Sin este permiso la app no puede saber qué llamadas son de tus contactos.'
        );
      }
    } catch (error) {
      console.error('❌ Error solicitando permiso:', error);
    }
  };

  /**
   * Activa/desactiva el Modo Radical
   */
  const toggleModoRadical = async (value: boolean) => {
    // Apagarlo se puede siempre, aunque se haya retirado el permiso
    if (value && !hasContactsPermission) {
      Alert.alert(
        '⚠️ Permiso Requerido',
        'Necesitas conceder permiso de lectura de contactos para usar "Solo contactos".',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Conceder Permiso', onPress: requestContactsPermission }
        ]
      );
      return;
    }

    setModoRadical(value);
    const success = await ContactsService.setModoRadical(value);

    if (success) {
      Alert.alert(
        value ? '🚫 Solo contactos activado' : '✅ Solo contactos desactivado',
        value
          ? 'Solo sonarán tus contactos. Todo lo demás se tratará como spam.'
          : 'Los desconocidos vuelven a sonar, salvo los que bloqueen los demás filtros.'
      );
    } else {
      setModoRadical(!value); // Revertir en caso de error
      Alert.alert('❌ Error', 'No se pudo cambiar el modo');
    }
  };

  /**
   * Activa/desactiva el bloqueo del prefijo 400
   */
  const toggleBloquear400 = async (value: boolean) => {
    setBloquear400(value);
    const success = await ContactsService.setBloquearPrefijo400(value);
    if (!success) {
      setBloquear400(!value);
      Alert.alert('❌ Error', 'No se pudo cambiar el bloqueo del prefijo 400');
    }
  };

  /**
   * Activa/desactiva el bloqueo de extranjeros. Al activarlo hace falta poder leer los
   * contactos: sin ellos, el filtro nativo no aplica la regla
   */
  const toggleBloquearExtranjeros = async (value: boolean) => {
    if (value && !hasContactsPermission) {
      Alert.alert(
        '⚠️ Permiso Requerido',
        'Hace falta leer tus contactos para no bloquear a los que llamen desde el extranjero.',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Conceder Permiso', onPress: requestContactsPermission }
        ]
      );
      return;
    }

    setBloquearExtranjeros(value);
    const success = await ContactsService.setBloquearExtranjeros(value);
    if (!success) {
      setBloquearExtranjeros(!value);
      Alert.alert('❌ Error', 'No se pudo cambiar el bloqueo de extranjeros');
    }
  };

  const cambiarPaises = async (paises: Pais[]) => {
    const anteriores = paisesPermitidos;
    setPaisesPermitidos(paises);
    const success = await ContactsService.setPaisesPermitidos(paises);
    if (!success) {
      setPaisesPermitidos(anteriores);
      Alert.alert('❌ Error', 'No se pudieron guardar los países permitidos');
    }
  };

  const filtros = [
    {
      titulo: 'Comerciales (400)',
      texto: 'Las llamadas de venta deben llegar desde números 400.',
      valor: bloquear400,
      onCambio: toggleBloquear400,
    },
    {
      titulo: 'Extranjeros desconocidos',
      texto: 'No suenan ni dejan aviso, para que no devuelvas la llamada a un número de pago. Quedan en el Historial.',
      valor: bloquearExtranjeros,
      onCambio: toggleBloquearExtranjeros,
    },
    {
      titulo: 'Solo contactos (Modo Radical)',
      texto: 'Bloquea todo lo que no esté en tus contactos.',
      valor: modoRadical,
      onCambio: toggleModoRadical,
    },
  ];

  if (loading) {
    return (
      <View style={styles.cargando}>
        <ActivityIndicator size="large" color={c.acento} />
        <Text style={styles.texto}>Cargando filtros…</Text>
      </View>
    );
  }

  const pasos = ordenFiltros({
    prefijo400: bloquear400,
    extranjeros: bloquearExtranjeros,
    soloContactos: modoRadical,
  });

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contenido}>
      {hasContactsPermission ? (
        <View style={styles.tarjeta}>
          <Text style={styles.titulo}>✓ Tus contactos suenan</Text>
          <Text style={styles.texto}>Salvo los que bloquees a mano y los que llamen desde un 80x o 90x.</Text>
        </View>
      ) : (
        <View style={styles.aviso}>
          <Text style={styles.textoAviso}>
            ⚠️ Sin permiso para leer tus contactos, la app no puede reconocerlos.
          </Text>
          <TouchableOpacity style={styles.boton} onPress={requestContactsPermission}>
            <Text style={styles.textoBoton}>Conceder permiso</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.seccion}>Bloquear</Text>
      {filtros.map(f => (
        <View key={f.titulo} style={styles.tarjeta}>
          <View style={styles.fila}>
            <View style={styles.crece}>
              <Text style={styles.titulo}>{f.titulo}</Text>
              <Text style={styles.texto}>{f.texto}</Text>
            </View>
            <Interruptor valor={f.valor} onCambio={f.onCambio} etiqueta={f.titulo} />
          </View>
          {f.onCambio === toggleBloquearExtranjeros && bloquearExtranjeros && (
            <>
              <Text style={styles.advertencia}>
                ⚠️ También bloquea hoteles, mensajeros o empresas legítimas de fuera. Si esperas una llamada, permite su país.
              </Text>
              {paisesPermitidos ? (
                <PaisesPermitidos permitidos={paisesPermitidos} onCambio={cambiarPaises} />
              ) : (
                <Text style={styles.advertencia}>No se pudieron leer los países permitidos.</Text>
              )}
            </>
          )}
          {f.onCambio === toggleModoRadical && modoRadical && (
            <Text style={styles.advertencia}>
              ⚠️ También bloquea números legítimos que no tengas guardados: repartidores, médicos, bancos…
            </Text>
          )}
        </View>
      ))}

      <Text style={styles.seccion}>En qué orden se decide</Text>
      <View style={styles.tarjeta}>
        {pasos.map((p, i) => (
          <View key={p.regla} style={styles.paso}>
            <Text style={styles.numero}>{i + 1}</Text>
            <Text style={[styles.regla, styles.crece]}>{p.regla}</Text>
            <Text style={p.resultado === 'Suena' ? styles.suena : styles.bloquea}>{p.resultado}</Text>
          </View>
        ))}
        <Text style={styles.pie}>Gana la primera que se cumpla.</Text>
      </View>
    </ScrollView>
  );
}

const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.fondo },
  contenido: { padding: 16, paddingBottom: 48 },
  cargando: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10, backgroundColor: c.fondo },
  seccion: { fontSize: 14, fontWeight: 'bold', color: c.textoTenue, marginTop: 12, marginBottom: 8 },
  tarjeta: { backgroundColor: c.tarjeta, borderRadius: 12, padding: 14, marginBottom: 10 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  crece: { flex: 1 },
  titulo: { fontSize: 16, fontWeight: 'bold', color: c.texto, marginBottom: 2 },
  texto: { fontSize: 14, color: c.textoTenue, lineHeight: 20 },
  aviso: {
    backgroundColor: c.avisoFondo, borderRadius: 12, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: c.aviso,
  },
  textoAviso: { fontSize: 14, color: c.avisoTexto, lineHeight: 20 },
  boton: { backgroundColor: c.primario, borderRadius: 8, padding: 12, marginTop: 10, alignItems: 'center' },
  textoBoton: { color: c.sobreColor, fontSize: 15, fontWeight: 'bold' },
  advertencia: { fontSize: 13, color: c.avisoTexto, lineHeight: 18, marginTop: 10 },
  paso: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  numero: { width: 18, fontSize: 14, color: c.textoTenue, textAlign: 'center' },
  regla: { fontSize: 14, color: c.texto },
  suena: { fontSize: 13, color: c.exitoTexto, maxWidth: '35%', textAlign: 'right' },
  bloquea: { fontSize: 13, color: c.peligroTexto, maxWidth: '35%', textAlign: 'right' },
  pie: { fontSize: 13, color: c.textoTenue, marginTop: 6 },
});
