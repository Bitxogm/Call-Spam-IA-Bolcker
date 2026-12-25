// src/screens/DashboardScreen.tsx
// Inicio: si la app protege, qué hace con el spam y las últimas llamadas (docs/specs/inicio.md).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, AppState, Permission, PermissionsAndroid, RefreshControl, ScrollView, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icono, { NombreIcono } from '../components/Icono';
import { answerHangupService } from '../services/AnswerHangupService';
import CallHistoryService from '../services/CallHistoryService';
import { cambiarModo, textoCambio } from '../services/CambioModo';
import ContactsService from '../services/ContactsService';
import { databaseService } from '../services/DataBaseService';
import { adelanto, datosServidor } from '../services/DatosServidor';
import { Paleta } from '../theme/paleta';
import { useEstilos, useTema } from '../theme/TemaContext';
import { EstadoServidor, Modo, NOMBRE_MODO, Situacion, estadoProteccion } from '../utils/estadoProteccion';
import { HistoryRow, fusionarHistorial } from '../utils/historial';
import { filaInicio, tieneConversacion } from '../utils/ultimasLlamadas';

const LLAMADAS = 3;

const MODOS: { modo: Modo; icono: NombreIcono; confirma: string }[] = [
  { modo: 'HANGUP_IMMEDIATELY', icono: 'colgar', confirma: 'La app contestará el spam y colgará. Se quitará el desvío del operador.' },
  { modo: 'BACKEND_FIXED', icono: 'mensaje', confirma: 'El spam oirá un mensaje fijo. Se activará el desvío del operador.' },
  { modo: 'BACKEND_AI', icono: 'ia', confirma: 'Manolo, Paquita o Patxi hablarán con el spam. Se activará el desvío del operador.' },
];

const ICONO_NIVEL: Record<string, NombreIcono> = {
  bien: 'protegido', aviso: 'aviso', mal: 'sinProteccion', comprobando: 'comprobando',
};

type Local = { situacion: Omit<Situacion, 'servidor'>; bloqueados: number; filtros: number };

const P = PermissionsAndroid.PERMISSIONS;
const tiene = (permiso: Permission) => PermissionsAndroid.check(permiso).catch(() => false);

async function leerLocal(): Promise<Local> {
  const [ajustes, telefono, accesibilidad, contactos, llamar, numeros, ...filtros] = await Promise.all([
    answerHangupService.getConfiguration(),
    answerHangupService.checkCallLogPermission(),
    answerHangupService.isAccessibilityServiceEnabled(),
    tiene(P.READ_CONTACTS),
    tiene(P.CALL_PHONE),
    databaseService.getSpamNumbers(),
    ContactsService.isBloquearPrefijo400Enabled(),
    ContactsService.isBloquearExtranjerosEnabled(),
    ContactsService.isModoRadicalEnabled(),
  ]);
  return {
    situacion: {
      respuestaActiva: ajustes.enabled,
      modo: ajustes.mode,
      permisoTelefono: telefono.allGranted,
      permisoContactos: contactos,
      permisoLlamar: llamar,
      accesibilidad,
    },
    bloqueados: numeros.length,
    filtros: filtros.filter(Boolean).length,
  };
}

type Props = { navigation: any };

export default function DashboardScreen({ navigation }: Props) {
  const styles = useEstilos(crearEstilos);
  const { c } = useTema();
  const [local, setLocal] = useState<Local | null>(null);
  const [servidor, setServidor] = useState<EstadoServidor>({ tipo: 'comprobando' });
  const [llamadas, setLlamadas] = useState<HistoryRow[] | null>(null);
  const [adelantos, setAdelantos] = useState<Record<string, string | null>>({});
  const [refrescando, setRefrescando] = useState(false);
  const [cambiando, setCambiando] = useState<Modo | null>(null);
  // Si se solapan dos cargas, solo pinta la última
  const carga = useRef(0);

  const cargar = useCallback(async (forzar = false) => {
    const esta = ++carga.current;
    const vigente = () => esta === carga.current;
    try {
      const [datosLocales, historial] = await Promise.all([leerLocal(), CallHistoryService.getHistory()]);
      if (!vigente()) return;
      setLocal(datosLocales);
      // Lo del teléfono se pinta ya: el servidor puede tardar 5 s en no contestar
      setLlamadas(previas => previas ?? fusionarHistorial(historial, []).slice(0, LLAMADAS));

      const remoto = await datosServidor(forzar);
      if (!vigente()) return;
      setServidor(remoto.estado);
      const ultimas = fusionarHistorial(historial, remoto.llamadas).slice(0, LLAMADAS);
      setLlamadas(ultimas);

      const pares = await Promise.all(ultimas.filter(tieneConversacion).map(
        async r => [r.servidor!.id, await adelanto(r.servidor!.id)] as const));
      if (vigente()) setAdelantos(Object.fromEntries(pares));
    } catch (error) {
      console.error('❌ Error cargando Inicio:', error);
      if (vigente()) Alert.alert('Error', 'No se pudo cargar el estado de la app');
    }
  }, []);

  useFocusEffect(useCallback(() => { cargar(); }, [cargar]));

  // Al volver a la app puede haber llamadas o permisos nuevos
  useEffect(() => {
    const suscripcion = AppState.addEventListener('change', estado => {
      if (estado === 'active' && navigation.isFocused()) cargar();
    });
    return () => suscripcion.remove();
  }, [cargar, navigation]);

  const refrescar = async () => {
    setRefrescando(true);
    await cargar(true);
    setRefrescando(false);
  };

  const aplicarModo = async (modo: Modo) => {
    setCambiando(modo);
    try {
      const { titulo, texto } = textoCambio(modo, await cambiarModo(modo));
      Alert.alert(titulo, texto);
    } catch (error) {
      console.error('❌ Error cambiando de modo:', error);
      Alert.alert('Error', 'No se pudo cambiar el modo');
    }
    setCambiando(null);
    cargar(true);
  };

  // Pregunta antes: cambiar de modo hace una llamada al operador para tocar el desvío
  const pulsarModo = (modo: Modo, confirma: string) => {
    if (cambiando || !local) return;
    if (!local.situacion.respuestaActiva) {
      navigation.navigate('AnswerHangupSettings');
      return;
    }
    Alert.alert(`¿Poner ${NOMBRE_MODO[modo]}?`, confirma, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Poner', onPress: () => aplicarModo(modo) },
    ]);
  };

  if (!local) {
    return (
      <View style={[styles.container, styles.centrado]}>
        <Text style={styles.suave}>Cargando…</Text>
      </View>
    );
  }

  const estado = estadoProteccion({ ...local.situacion, servidor });
  const colorEstado = estado.nivel === 'bien' ? c.exitoTexto
    : estado.nivel === 'aviso' ? c.avisoTexto
      : estado.nivel === 'mal' ? c.peligroTexto : c.textoSuave;
  const fondoEstado = estado.nivel === 'bien' ? c.exitoFondo
    : estado.nivel === 'aviso' ? c.avisoFondo
      : estado.nivel === 'mal' ? c.peligroFondo : c.tarjeta;
  const ahora = new Date();

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contenido}
      refreshControl={<RefreshControl refreshing={refrescando} onRefresh={refrescar} />}
    >
      <TouchableOpacity
        style={[styles.estado, { backgroundColor: fondoEstado, borderColor: colorEstado }]}
        disabled={!estado.destino}
        onPress={() => navigation.navigate(estado.destino)}
      >
        <Icono nombre={ICONO_NIVEL[estado.nivel]} color={colorEstado} tamano={32} />
        <View style={styles.crece}>
          <Text style={[styles.tituloEstado, { color: colorEstado }]}>{estado.titulo}</Text>
          <Text style={[styles.detalleEstado, { color: colorEstado }]}>{estado.detalle}</Text>
        </View>
        {estado.destino && <Icono nombre="abrir" color={colorEstado} />}
      </TouchableOpacity>

      <View style={styles.modos}>
        {MODOS.map(({ modo, icono, confirma }) => {
          const elegido = local.situacion.respuestaActiva && local.situacion.modo === modo;
          return (
            <TouchableOpacity
              key={modo}
              style={[styles.modo, elegido && styles.modoElegido]}
              onPress={() => pulsarModo(modo, confirma)}
              accessibilityRole="radio"
              accessibilityState={{ checked: elegido, busy: cambiando === modo }}
            >
              <Icono nombre={icono} color={elegido ? c.acento : c.textoTenue} />
              <Text style={[styles.textoModo, elegido && styles.textoElegido]}>
                {cambiando === modo ? 'Cambiando…' : NOMBRE_MODO[modo]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.tarjeta}>
        <Text style={styles.cabecera}>Últimas llamadas</Text>
        {llamadas?.length === 0 && <Text style={styles.vacio}>Todavía no hay llamadas spam.</Text>}
        {llamadas?.map(r => {
          const fila = filaInicio(r, r.servidor && adelantos[r.servidor.id], ahora);
          return (
            <TouchableOpacity
              key={fila.clave}
              style={styles.fila}
              onPress={() => fila.conversacion
                ? navigation.navigate('Conversacion', fila.conversacion)
                : navigation.navigate('CallHistory')}
            >
              <Icono nombre={fila.icono} color={c.textoTenue} />
              <View style={styles.crece}>
                <Text style={styles.texto}>{fila.titulo}</Text>
                <Text style={styles.suave} numberOfLines={2}>{fila.texto}</Text>
              </View>
              <Text style={styles.suave}>{fila.cuando}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.tarjeta}>
        <Acceso icono="historial" titulo="Historial y conversaciones" onPress={() => navigation.navigate('CallHistory')} />
        <Acceso
          icono="bloqueados" titulo="Números bloqueados" dato={`${local.bloqueados}`}
          onPress={() => navigation.navigate('SpamNumbers')}
        />
        <Acceso
          icono="filtros" titulo="Filtros"
          dato={local.filtros === 1 ? '1 activo' : `${local.filtros} activos`}
          onPress={() => navigation.navigate('Filtros')}
        />
        <Acceso
          icono="colgar" titulo="Respuesta al spam" dato={local.situacion.respuestaActiva ? 'Activa' : 'Apagada'}
          onPress={() => navigation.navigate('AnswerHangupSettings')}
        />
      </View>
    </ScrollView>
  );
}

const Acceso: React.FC<{ icono: NombreIcono; titulo: string; dato?: string; onPress: () => void }> =
  ({ icono, titulo, dato, onPress }) => {
    const styles = useEstilos(crearEstilos);
    const { c } = useTema();
    return (
      <TouchableOpacity style={styles.fila} onPress={onPress} accessibilityRole="button">
        <Icono nombre={icono} color={c.textoTenue} />
        <Text style={[styles.texto, styles.crece]}>{titulo}</Text>
        {dato !== undefined && <Text style={styles.suave}>{dato}</Text>}
        <Icono nombre="abrir" color={c.textoTenue} />
      </TouchableOpacity>
    );
  };

const crearEstilos = (c: Paleta) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.fondo },
  centrado: { justifyContent: 'center', alignItems: 'center' },
  contenido: { padding: 16, paddingBottom: 48, gap: 12 },
  crece: { flex: 1 },
  estado: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1,
  },
  tituloEstado: { fontSize: 18, fontWeight: 'bold' },
  detalleEstado: { fontSize: 14, marginTop: 2 },
  modos: { flexDirection: 'row', gap: 8 },
  modo: {
    flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: 12,
    backgroundColor: c.tarjeta, borderWidth: 2, borderColor: c.tarjeta,
  },
  modoElegido: { backgroundColor: c.infoFondo, borderColor: c.acento },
  textoModo: { fontSize: 14, color: c.textoSuave },
  textoElegido: { color: c.texto, fontWeight: 'bold' },
  tarjeta: { backgroundColor: c.tarjeta, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 4 },
  cabecera: { fontSize: 15, fontWeight: 'bold', color: c.texto, paddingTop: 10, paddingBottom: 4 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  texto: { fontSize: 15, color: c.texto },
  suave: { fontSize: 13, color: c.textoTenue },
  vacio: { fontSize: 14, color: c.textoTenue, paddingBottom: 12 },
});
