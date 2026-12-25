// Importaciones de React Native y navegación
import React from 'react';
import { StatusBar, TouchableOpacity } from 'react-native';
import { NavigationContainer, LinkingOptions, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';

// Importar nuestras pantallas (las vamos a crear)
import DashboardScreen from './src/screens/DashboardScreen';
import SpamNumbersScreen from './src/screens/SpamNumbersScreen';
import FiltrosScreen from './src/screens/FiltrosScreen';
import AjustesScreen from './src/screens/AjustesScreen';
import LogsScreen from './src/screens/LogsScreen';
import CallHistoryScreen from './src/screens/CallHistoryScreen';
import AnswerHangupSettingsScreen from './src/screens/AnswerHangupSettingsScreen'; 
import ConversacionScreen from './src/screens/ConversacionScreen';
import Icono from './src/components/Icono';
import { ProveedorTema, useTema } from './src/theme/TemaContext';
// Crear el navegador tipo Stack (pantallas apiladas)
const Stack = createStackNavigator();

// La notificación de los modos 2 y 3 abre spamblocker://historial (SpamNotificationManager).
// initialRouteName deja el Dashboard debajo: Atrás vuelve a la app en vez de cerrarla.
type Rutas = {
  Dashboard: undefined;
  SpamNumbers: undefined;
  Filtros: undefined;
  Ajustes: undefined;
  Logs: undefined;
  CallHistory: undefined;
  AnswerHangupSettings: undefined;
  Conversacion: { id: string; numero?: string };
};

const linking: LinkingOptions<Rutas> = {
  prefixes: ['spamblocker://'],
  config: {
    initialRouteName: 'Dashboard',
    screens: {
      CallHistory: 'historial',
    },
  },
};

// Componente principal de la app
export default function App() {
  return (
    <ProveedorTema>
      <Navegacion />
    </ProveedorTema>
  );
}

function Navegacion() {
  const { tema, c } = useTema();
  const base = tema === 'dia' ? DefaultTheme : DarkTheme;
  const colores = { ...base.colors, background: c.fondo, card: c.tarjeta, text: c.texto, border: c.borde, primary: c.marca };

  return (
    // NavigationContainer = contenedor de todas las pantallas
    <NavigationContainer linking={linking} theme={{ ...base, colors: colores }}>
      <StatusBar barStyle={tema === 'dia' ? 'dark-content' : 'light-content'} />
      {/* Stack.Navigator = navegador de pantallas apiladas */}
      <Stack.Navigator 
        initialRouteName="Dashboard" // Pantalla inicial
        screenOptions={{
          headerTintColor: c.marca,
          headerTitleStyle: {
            fontWeight: 'bold',
          },
        }}
      >
        {/* Pantalla 1: Dashboard */}
        <Stack.Screen 
          name="Dashboard" 
          component={DashboardScreen}
          options={({ navigation }) => ({
            title: 'Spam Blocker',
            headerRight: () => (
              <TouchableOpacity
                onPress={() => navigation.navigate('Ajustes')}
                style={{ padding: 12, marginRight: 4 }}
                accessibilityRole="button"
                accessibilityLabel="Ajustes"
              >
                <Icono nombre="ajustes" color={c.textoSuave} />
              </TouchableOpacity>
            ),
          })}
        />
        
        {/* Pantalla 2: Gestión de números */}
        <Stack.Screen 
          name="SpamNumbers" 
          component={SpamNumbersScreen}
          options={{ title: '📋 Gestionar Números' }}
        />

        {/* Pantalla 4: Filtros */}
        <Stack.Screen
          name="Filtros"
          component={FiltrosScreen}
          options={{ title: '🛡️ Filtros' }}
        />

        <Stack.Screen
          name="Ajustes"
          component={AjustesScreen}
          options={{ title: '⚙️ Ajustes' }}
        />

        {/* Pantalla 5: Logs de Debug */}
        <Stack.Screen
          name="Logs"
          component={LogsScreen}
          options={{ title: '📋 Logs de Debug' }}
        />

        {/* Pantalla 6: Historial de Llamadas Spam */}
        <Stack.Screen
          name="CallHistory"
          component={CallHistoryScreen}
          options={{ title: '📞 Historial de Spam' }}
        />

        {/* Pantalla 7: Respuesta al spam (modos 1, 2 y 3) */}
        <Stack.Screen
          name="AnswerHangupSettings"
          component={AnswerHangupSettingsScreen}
          options={{ title: '📵 Respuesta al spam' }}
        />

        {/* Pantalla 8: Conversación de una llamada del servidor */}
        <Stack.Screen
          name="Conversacion"
          component={ConversacionScreen as React.ComponentType<any>}
          options={{ title: '💬 Conversación' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}