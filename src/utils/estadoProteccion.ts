// src/utils/estadoProteccion.ts
// Qué dice la tarjeta de estado de Inicio (docs/specs/inicio.md, sección 3). Sin React Native.

export type Modo = 'HANGUP_IMMEDIATELY' | 'BACKEND_FIXED' | 'BACKEND_AI';
export type ModoServidor = 'FIXED' | 'AI';

export type EstadoServidor =
  | { tipo: 'comprobando' }
  | { tipo: 'ok'; modo: ModoServidor }
  | { tipo: 'sin_red' }
  | { tipo: 'token' }
  | { tipo: 'error'; detalle?: string };

export type Situacion = {
  respuestaActiva: boolean;
  modo: Modo;
  permisoTelefono: boolean;
  permisoContactos: boolean;
  permisoLlamar: boolean;
  accesibilidad: boolean;
  /** Solo cuenta en los modos 2 y 3 */
  servidor: EstadoServidor;
};

export type Estado = {
  nivel: 'bien' | 'aviso' | 'mal' | 'comprobando';
  titulo: string;
  detalle: string;
  /** Pantalla donde se arregla */
  destino?: 'Ajustes' | 'AnswerHangupSettings';
};

export const NOMBRE_MODO: Record<Modo, string> = {
  HANGUP_IMMEDIATELY: 'Colgar',
  BACKEND_FIXED: 'Mensaje',
  BACKEND_AI: 'IA',
};

/** El modo que debe tener el servidor; null en el Modo 1, que no lo usa. */
export const modoServidorDe = (modo: Modo): ModoServidor | null =>
  modo === 'BACKEND_AI' ? 'AI' : modo === 'BACKEND_FIXED' ? 'FIXED' : null;

/** De lo más grave a lo más leve: se enseña solo lo primero que falle. */
export function estadoProteccion(s: Situacion): Estado {
  if (!s.respuestaActiva) {
    return {
      nivel: 'aviso', titulo: 'Solo te avisa',
      detalle: 'El spam suena con una notificación. Activa la respuesta automática.',
      destino: 'AnswerHangupSettings',
    };
  }
  if (!s.permisoTelefono) {
    return { nivel: 'mal', titulo: 'Sin protección', detalle: 'Falta el permiso de teléfono.', destino: 'Ajustes' };
  }

  const esperado = modoServidorDe(s.modo);
  if (esperado === null) {
    if (!s.accesibilidad) {
      return {
        nivel: 'mal', titulo: 'El spam no se cuelga',
        detalle: 'Falta activar el Servicio de Accesibilidad.', destino: 'Ajustes',
      };
    }
  } else {
    if (!s.permisoLlamar) {
      return {
        nivel: 'aviso', titulo: 'El desvío puede no estar activo',
        detalle: 'Falta el permiso para hacer llamadas, con el que se activa.', destino: 'Ajustes',
      };
    }
    const servidor = avisoServidor(s.servidor, esperado, NOMBRE_MODO[s.modo]);
    if (servidor) return servidor;
  }

  if (!s.permisoContactos) {
    return {
      nivel: 'aviso', titulo: 'No reconoce a tus contactos',
      detalle: 'Falta el permiso de contactos.', destino: 'Ajustes',
    };
  }
  return {
    nivel: 'bien', titulo: 'Todo en orden',
    detalle: esperado === null ? 'La app contesta el spam y cuelga'
      : esperado === 'AI' ? 'Contesta la IA · servidor conectado'
        : 'Contesta el mensaje fijo · servidor conectado',
  };
}

function avisoServidor(servidor: EstadoServidor, esperado: ModoServidor, boton: string): Estado | null {
  switch (servidor.tipo) {
    case 'comprobando':
      return { nivel: 'comprobando', titulo: 'Comprobando…', detalle: 'Preguntando al servidor' };
    case 'sin_red':
      return {
        nivel: 'aviso', titulo: 'El servidor no responde',
        detalle: 'Puede ser tu conexión o el bloqueo de LaLiga. No se puede saber qué modo tiene.',
      };
    case 'token':
      return { nivel: 'aviso', titulo: 'El servidor rechaza la app', detalle: 'La clave de la app no coincide con la suya.' };
    case 'error':
      return {
        nivel: 'aviso', titulo: 'El servidor da un error',
        detalle: servidor.detalle ?? 'Prueba de nuevo en un rato.',
      };
    case 'ok':
      return servidor.modo === esperado ? null : {
        nivel: 'aviso', titulo: 'El servidor tiene otro modo',
        detalle: `Allí está puesto ${servidor.modo === 'AI' ? 'IA' : 'Mensaje'}. Pulsa ${boton} para enviarlo otra vez.`,
      };
  }
}
