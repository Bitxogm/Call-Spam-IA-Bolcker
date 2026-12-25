// src/screens/AjustesScreen.tsx
// Apariencia, permisos, segundos antes de colgar y diagnóstico (docs/specs/ajustes-y-tema.md).
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, AppState, Linking, NativeModules, Permission, PermissionsAndroid, Platform, ScrollView,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { answerHangupService } from '../services/AnswerHangupService';
import { BuildInfo, getBuildInfo, mostrarHerramientasDebug, textoSello } from '../services/BuildInfoService';
import { Paleta, PreferenciaTema } from '../theme/paleta';
import { useEstilos, useTema } from '../theme/TemaContext';

const { CallInterceptorModule } = NativeModules;

const TEMAS: { valor: PreferenciaTema; texto: string }[] = [
  { valor: 'dia', texto: '☀️ Día' },
  { valor: 'noche', texto: '🌙 Noche' },
  { valor: 'auto', texto: '📱 Automático' },
];

const P = PermissionsAndroid.PERMISSIONS;

type GrupoPermisos = { id: string; nombre: string; para: string; permisos: Permission[] };

const GRUPOS: GrupoPermisos[] = [
  {
    id: 'telefono', nombre: 'Teléfono y registro de llamadas', para: 'Detectar y contestar el spam',
    permisos: [P.READ_PHONE_STATE, P.READ_CALL_LOG, P.ANSWER_PHONE_CALLS],
  },
  { id: 'contactos', nombre: 'Contactos', para: 'Saber quién es de los tuyos', permisos: [P.READ_CONTACTS] },
  { id: 'llamar', nombre: 'Hacer llamadas', para: 'Activar y quitar el desvío del operador', permisos: [P.CALL_PHONE] },
  // Antes de Android 13 no existe este permiso: siempre se puede notificar
  ...(Number(Platform.Version) >= 33
    ? [{ id: 'avisos', nombre: 'Notificaciones', para: 'Avisarte de las llamadas spam', permisos: [P.POST_NOTIFICATIONS] }]
    : []),
];

type Props = { navigation: any };

export default function AjustesScreen({ navigation }: Props) {
  const styles = useEstilos(crearEstilos);
  const { preferencia, cambiarPreferencia } = useTema();
  const [concedidos, setConcedidos] = useState<Record<string, boolean>>({});
  const [accesibilidad, setAccesibilidad] = useState<boolean | null>(null);
  const [segundos, setSegundos] = useState<number | null>(null);
  const [buildInfo, setBuildInfo] = useState<BuildInfo | null>(null);

  const cargar = useCallback(async () => {
    const estados = await Promise.all(GRUPOS.map(async g => {
      const oks = await Promise.all(g.permisos.map(p => PermissionsAndroid.check(p).catch(() => false)));
      return [g.id, oks.every(Boolean)] as const;
    }));
    setConcedidos(Object.fromEntries(estados));
    setAccesibilidad(await answerHangupService.isAccessibilityServiceEnabled());
    setSegundos(await answerHangupService.getHangupDelay());
  }, []);

  useFocusEffect(useCallback(() => { cargar(); }, [cargar]));

  useEffect(() => {
    getBuildInfo().then(setBuildInfo);
    // Al volver de los ajustes de Android, los permisos pueden haber cambiado
    const suscripcion = AppState.addEventListener('change', estado => {
      if (estado === 'active') cargar();
    });
    return () => suscripcion.remove();
  }, [cargar]);

  const elegirTema = async (nueva: PreferenciaTema) => {
    if (!(await cambiarPreferencia(nueva))) {
      Alert.alert('No se pudo guardar', 'El cambio durará hasta que cierres la app.');
    }
  };

  const pedir = async (grupo: GrupoPermisos) => {
    try {
      const resultados = Object.values(await PermissionsAndroid.requestMultiple(grupo.permisos));
      // Android ya no vuelve a preguntar: solo se puede conceder desde sus ajustes
      if (resultados.includes(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) Linking.openSettings();
    } catch {
      Alert.alert('Error', 'No se pudo pedir el permiso');
    }
    cargar();
  };

  const elegirSegundos = async (n: number) => {
    if (await answerHangupService.setHangupDelay(n)) {
      setSegundos(n);
    } else {
      Alert.alert('Error', 'No se pudo cambiar el tiempo de espera');
    }
  };

  const probarNotificacion = async () => {
    try {
      Alert.alert('✅ Enviada', await CallInterceptorModule.testSpamNotification());
    } catch (error: any) {
      Alert.alert('❌ Error', error?.message || 'No se pudo enviar la notificación de prueba');
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contenido}>
      <Text style={styles.seccion}>Apariencia</Text>
      <View style={styles.opciones}>
        {TEMAS.map(({ valor, texto }) => (
          <Opcion key={valor} texto={texto} elegida={preferencia === valor} onPress={() => elegirTema(valor)} />
        ))}
      </View>
      {preferencia === 'auto' && <Text style={styles.nota}>Sigue el modo claro u oscuro del móvil.</Text>}

      <Text style={styles.seccion}>Permisos</Text>
      <View style={styles.tarjeta}>
        {GRUPOS.map(g => (
          <FilaPermiso key={g.id} nombre={g.nombre} para={g.para} ok={concedidos[g.id]} onPedir={() => pedir(g)} />
        ))}
        <FilaPermiso
          nombre="Servicio de Accesibilidad"
          para="Colgar en el Modo 1. Los modos 2 y 3 no lo necesitan"
          ok={accesibilidad ?? undefined}
          onPedir={() => answerHangupService.openAccessibilitySettings()}
        />
      </View>

      <Text style={styles.seccion}>Segundos antes de colgar</Text>
      <View style={styles.opciones}>
        {[1, 2, 3, 4, 5].map(n => (
          <Opcion key={n} texto={`${n}`} elegida={segundos === n} onPress={() => elegirSegundos(n)} />
        ))}
      </View>
      <Text style={styles.nota}>Solo en el Modo 1, cuando la app contesta y cuelga.</Text>

      <Text style={styles.seccion}>Diagnóstico</Text>
      <View style={styles.tarjeta}>
        {mostrarHerramientasDebug(buildInfo, __DEV__) && (
          <TouchableOpacity style={styles.fila} onPress={() => navigation.navigate('Logs')}>
            <Text style={[styles.nombre, styles.crece]}>📋 Logs de Debug</Text>
            <Text style={styles.para}>›</Text>
          </TouchableOpacity>
        )}
        {__DEV__ && CallInterceptorModule && (
          <TouchableOpacity style={styles.fila} onPress={probarNotificacion}>
            <Text style={[styles.nombre, styles.crece]}>🔔 Probar notificación</Text>
          </TouchableOpacity>
        )}
        <Text style={styles.sello} selectable>{textoSello(buildInfo, __DEV__)}</Text>
      </View>
    </ScrollView>
  );
}

const Opcion: React.FC<{ texto: string; elegida: boolean; onPress: () => void }> = ({ texto, elegida, onPress }) => {
  const styles = useEstilos(crearEstilos);
  return (
    <TouchableOpacity
      style={[styles.opcion, elegida && styles.opcionElegida]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: elegida }}
    >
      <Text style={[styles.textoOpcion, elegida && styles.textoElegida]}>{texto}</Text>
    </TouchableOpacity>
  );
};

/** `ok` undefined = aún sin comprobar */
const FilaPermiso: React.FC<{ nombre: string; para: string; ok?: boolean; onPedir: () => void }> =
  ({ nombre, para, ok, onPedir }) => {
    const styles = useEstilos(crearEstilos);
    return (
      <View style={styles.fila}>
        <View style={styles.crece}>
          <Text style={styles.nombre}>{nombre}</Text>
          <Text style={styles.para}>{para}</Text>
        </View>
        {ok === true && <Text style={styles.concedido}>✓ Concedido</Text>}
        {ok === false && (
          <TouchableOpacity style={styles.activar} onPress={onPedir} accessibilityLabel={`Activar ${nombre}`}>
            <Text style={styles.textoActivar}>Activar</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.fondo },
  contenido: { padding: 16, paddingBottom: 48 },
  seccion: { fontSize: 14, fontWeight: 'bold', color: c.textoTenue, marginTop: 16, marginBottom: 8 },
  nota: { fontSize: 13, color: c.textoTenue, marginTop: 6 },
  tarjeta: { backgroundColor: c.tarjeta, borderRadius: 12, paddingHorizontal: 14 },
  fila: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borde,
  },
  crece: { flex: 1 },
  nombre: { fontSize: 15, color: c.texto },
  para: { fontSize: 13, color: c.textoTenue, marginTop: 2 },
  concedido: { fontSize: 13, color: c.exitoTexto },
  activar: { backgroundColor: c.primario, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  textoActivar: { color: c.sobreColor, fontWeight: 'bold', fontSize: 13 },
  opciones: { flexDirection: 'row', gap: 8 },
  opcion: {
    flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 10,
    backgroundColor: c.tarjeta, borderWidth: 2, borderColor: c.tarjeta,
  },
  opcionElegida: { backgroundColor: c.infoFondo, borderColor: c.acento },
  textoOpcion: { fontSize: 14, color: c.textoSuave },
  textoElegida: { color: c.texto, fontWeight: 'bold' },
  sello: { fontSize: 12, color: c.textoTenue, paddingVertical: 12 },
});
