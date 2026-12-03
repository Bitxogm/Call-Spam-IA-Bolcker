// Importaciones de React Native y navegación
import React from 'react';
import { NavigationContainer, LinkingOptions } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';

// Importar nuestras pantallas (las vamos a crear)
import DashboardScreen from './src/screens/DashboardScreen';
import SpamNumbersScreen from './src/screens/SpamNumbersScreen';
import WhitelistScreen from './src/screens/WhitelistScreen';
import LogsScreen from './src/screens/LogsScreen';
import CallHistoryScreen from './src/screens/CallHistoryScreen';
import AnswerHangupSettingsScreen from './src/screens/AnswerHangupSettingsScreen'; 
import ConversacionScreen from './src/screens/ConversacionScreen';
// Crear el navegador tipo Stack (pantallas apiladas)
const Stack = createStackNavigator();

// La notificación de los modos 2 y 3 abre spamblocker://historial (SpamNotificationManager).
// initialRouteName deja el Dashboard debajo: Atrás vuelve a la app en vez de cerrarla.
type Rutas = {
  Dashboard: undefined;
  SpamNumbers: undefined;
  Whitelist: undefined;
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
    // NavigationContainer = contenedor de todas las pantallas
    <NavigationContainer linking={linking}>
      {/* Stack.Navigator = navegador de pantallas apiladas */}
      <Stack.Navigator 
        initialRouteName="Dashboard" // Pantalla inicial
        screenOptions={{
          headerStyle: {
            backgroundColor: '#1a1a1a', // Header oscuro
          },
          headerTintColor: '#ff4444', // Texto rojo
          headerTitleStyle: {
            fontWeight: 'bold',
          },
        }}
      >
        {/* Pantalla 1: Dashboard */}
        <Stack.Screen 
          name="Dashboard" 
          component={DashboardScreen}
          options={{ title: '🚫 Spam Blocker' }}
        />
        
        {/* Pantalla 2: Gestión de números */}
        <Stack.Screen 
          name="SpamNumbers" 
          component={SpamNumbersScreen}
          options={{ title: '📋 Gestionar Números' }}
        />

        {/* Pantalla 4: Whitelist de Contactos */}
        <Stack.Screen
          name="Whitelist"
          component={WhitelistScreen}
          options={{ title: '👥 Whitelist' }}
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

        {/* Pantalla 7: Configuración Answer+Hangup */}
        <Stack.Screen
          name="AnswerHangupSettings"
          component={AnswerHangupSettingsScreen}
          options={{ title: '⚙️ Answer+Hangup' }}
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