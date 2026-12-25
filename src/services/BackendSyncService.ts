// src/services/BackendSyncService.ts
import type { EstadoServidor } from '../utils/estadoProteccion';

// URL completa, no IP + puerto: el servidor está detrás de Cloudflare → Nginx
// Proxy Manager, y en release Android bloquea el tráfico en claro
// (usesCleartextTraffic solo está en el manifest de debug). Tiene que ser https.
const BASE_URL = process.env.EXPO_PUBLIC_VPS_URL;
const TOKEN = process.env.EXPO_PUBLIC_CONTROL_API_TOKEN;

if (!BASE_URL || !TOKEN) {
  console.warn(
    '⚠️ Falta EXPO_PUBLIC_VPS_URL o EXPO_PUBLIC_CONTROL_API_TOKEN: los Modos 2 ' +
    'y 3 no podrán sincronizar. Añádelas al .env y recompila.'
  );
}

const headers = () => ({
  'Content-Type': 'application/json',
  'X-API-Key': TOKEN ?? '',
});

/** Un 401 no es "el VPS está caído": es token mal configurado. Que se vea. */
const avisarSi401 = (status: number, endpoint: string) => {
  if (status === 401) {
    console.error(
      `❌ 401 en ${endpoint}: el token de la app no coincide con el del VPS ` +
      '(revisa CONTROL_API_TOKEN en el servidor y EXPO_PUBLIC_CONTROL_API_TOKEN en el .env)'
    );
  }
};

/** Registro de llamada atendida por Manolo en el VPS (call_log.json) */
export interface ServerCallRecord {
  id: string;
  numero: string;
  timestamp_inicio: string;
  timestamp_fin: string | null;
  duracion_segundos: number;
  estado: 'activa' | 'finalizada';
  /** Desde el 24/10/2026. Los registros anteriores no lo traen. */
  modo?: 'FIXED' | 'AI';
  /** Piezas que fallaron, en orden: "Cartesia" (siguió con Edge), "Cartesia → TTS", "Deepgram"… o null. */
  plan_b?: string | null;
  /** Desde el 25/10/2026: 'manolo', 'paquita'… null en el Modo 2. */
  personaje?: string | null;
}

/** Un turno de la conversación (docs/specs/conversaciones.md, sección 2). */
export interface TurnoConversacion {
  /** 'llamante', 'sistema' o la clave del personaje ('manolo', 'paquita', 'patxi') */
  quien: string;
  tipo: 'saludo' | 'voz' | 'silencio' | 'no_transcrito' | 'respuesta' | 'emergencia'
    | 'despedida' | 'voz_reserva' | 'mensaje_fijo';
  texto: string;
  hora: string;
  segundo: number;
  /** Solo en las frases del personaje: se cortó mientras sonaba */
  interrumpido?: boolean;
}

export interface Conversacion {
  id: string;
  numero: string | null;
  modo: 'FIXED' | 'AI' | null;
  personaje: string | null;
  inicio: string | null;
  fin: string | null;
  duracion_segundos: number;
  plan_b: string | null;
  turnos: TurnoConversacion[];
}

export type MotivoSinConversacion =
  | 'sin_red' | 'token' | 'en_curso' | 'sin_conversacion' | 'caducada' | 'error';

/** Sin degradación silenciosa: la pantalla tiene que poder decir por qué no hay nada. */
export type ResultadoConversacion =
  | { ok: true; datos: Conversacion }
  | { ok: false; motivo: MotivoSinConversacion; detalle?: string };

const MOTIVOS_DEL_SERVIDOR: MotivoSinConversacion[] = ['en_curso', 'sin_conversacion', 'caducada'];

/** Una fuente de GET /consulta/<n> (docs/specs/consultar.md, sección 3.4). */
export interface FuenteConsulta {
  fuente: string;
  nombre?: string;
  estado: 'ok' | 'no_consta' | 'sin_datos' | 'bloqueada' | 'error' | string;
  datos?: {
    tipo: string;
    operador: string | null;
    situacion: string | null;
    prefijo: string;
    aviso: 'tarificacion_adicional' | 'llamadas_comerciales' | 'libre_con_portados' | null;
  } | null;
  fecha_datos?: string | null;
}

export type MotivoSinConsulta = 'sin_red' | 'token' | 'error';

export type ResultadoConsulta =
  | { ok: true; datos: { numero: string; fuentes: FuenteConsulta[] } }
  | { ok: false; motivo: MotivoSinConsulta; detalle?: string };

class BackendSyncService {
  /**
   * Sincroniza el modo activo con el servidor Asterisk. false si no le llegó.
   */
  syncMode = async (mode: 'FIXED' | 'AI'): Promise<boolean> => {
    try {
      console.log(`🔄 Sincronizando modo ${mode} con el servidor...`);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000); // 5s timeout

      const response = await fetch(`${BASE_URL}/set_mode`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ mode }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        console.log('✅ Modo sincronizado correctamente con el servidor');
      } else {
        avisarSi401(response.status, '/set_mode');
        console.error('❌ Error sincronizando con el servidor:', response.status);
      }
      return response.ok;
    } catch (error: any) {
      if (error.name === 'AbortError') {
        console.error('❌ Timeout sincronizando con el servidor (5s)');
      } else {
        console.error('❌ Error de red sincronizando con el servidor:', error);
      }
      return false;
    }
  };

  /** El modo que tiene puesto el servidor (GET /get_mode), o por qué no se sabe. */
  getModo = async (): Promise<Exclude<EstadoServidor, { tipo: 'comprobando' }>> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`${BASE_URL}/get_mode`, { headers: headers(), signal: controller.signal });
      clearTimeout(timeoutId);

      if (response.status === 401) {
        avisarSi401(response.status, '/get_mode');
        return { tipo: 'token' };
      }
      if (!response.ok) return { tipo: 'error', detalle: `HTTP ${response.status}` };
      const modo = (await response.json())?.mode;
      return modo === 'AI' || modo === 'FIXED'
        ? { tipo: 'ok', modo }
        : { tipo: 'error', detalle: 'Respuesta desconocida del servidor' };
    } catch {
      return { tipo: 'sin_red' };
    }
  };

  /**
   * Descarga el historial de llamadas atendidas por Manolo (Modos 2/3).
   * Devuelve [] si el VPS no responde: el historial local debe seguir viéndose.
   */
  /** Último fallo de getCallLog (null si fue bien): lo muestra el Historial. */
  ultimoErrorCallLog: string | null = null;

  getCallLog = async (): Promise<ServerCallRecord[]> => {
    this.ultimoErrorCallLog = null;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(`${BASE_URL}/call_log`, {
        headers: headers(),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        avisarSi401(response.status, '/call_log');
        console.error('❌ /call_log respondió', response.status);
        this.ultimoErrorCallLog = `HTTP ${response.status}`;
        return [];
      }

      const datos = await response.json();
      if (!Array.isArray(datos)) {
        this.ultimoErrorCallLog = 'la respuesta de /call_log no es una lista';
        return [];
      }
      return datos;
    } catch (error: any) {
      console.error('❌ Error obteniendo call_log:', error?.name ?? error);
      this.ultimoErrorCallLog = error?.name === 'AbortError'
        ? 'sin respuesta en 5 s'
        : String(error?.message ?? error);
      return [];
    }
  };

  /** La conversación de una llamada del servidor (GET /call_log/<id>/conversacion). */
  getConversacion = async (id: string): Promise<ResultadoConversacion> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(
        `${BASE_URL}/call_log/${encodeURIComponent(id)}/conversacion`,
        { headers: headers(), signal: controller.signal },
      );

      clearTimeout(timeoutId);

      if (response.status === 401) {
        avisarSi401(response.status, '/call_log/<id>/conversacion');
        return { ok: false, motivo: 'token' };
      }
      if (response.status === 404) {
        const cuerpo = await response.json().catch(() => ({}));
        const motivo = MOTIVOS_DEL_SERVIDOR.find(m => m === cuerpo?.motivo) ?? 'sin_conversacion';
        return { ok: false, motivo };
      }
      if (!response.ok) {
        return { ok: false, motivo: 'error', detalle: `HTTP ${response.status}` };
      }
      const datos = await response.json();
      if (!datos || !Array.isArray(datos.turnos)) {
        return { ok: false, motivo: 'error', detalle: 'la respuesta no trae los turnos' };
      }
      return { ok: true, datos };
    } catch (error: any) {
      // Timeout o sin red: lo normal durante los bloqueos de LaLiga
      console.error('❌ Error obteniendo la conversación:', error?.name ?? error);
      return { ok: false, motivo: 'sin_red', detalle: error?.name === 'AbortError' ? 'sin respuesta en 5 s' : undefined };
    }
  };

  /** Lo que dicen del número las fuentes del servidor (GET /consulta/<n>). Nunca lista vacía en silencio. */
  getConsulta = async (numero: string): Promise<ResultadoConsulta> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(`${BASE_URL}/consulta/${encodeURIComponent(numero)}`, {
        headers: headers(),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.status === 401) {
        avisarSi401(response.status, '/consulta/<n>');
        return { ok: false, motivo: 'token' };
      }
      if (!response.ok) {
        return { ok: false, motivo: 'error', detalle: `HTTP ${response.status}` };
      }
      const datos = await response.json();
      if (!datos || !Array.isArray(datos.fuentes)) {
        return { ok: false, motivo: 'error', detalle: 'la respuesta no trae las fuentes' };
      }
      return { ok: true, datos };
    } catch (error: any) {
      console.error('❌ Error en /consulta:', error?.name ?? error);
      return { ok: false, motivo: 'sin_red', detalle: error?.name === 'AbortError' ? 'sin respuesta en 5 s' : undefined };
    }
  };

  /**
   * Borra el historial de llamadas del servidor. Devuelve false si no se pudo:
   * el llamante necesita saberlo para no decirle al usuario que se borró todo.
   */
  clearCallLog = async (): Promise<boolean> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(`${BASE_URL}/call_log`, {
        method: 'DELETE',
        headers: headers(),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        avisarSi401(response.status, 'DELETE /call_log');
        console.error('❌ DELETE /call_log respondió', response.status);
        return false;
      }
      return true;
    } catch (error: any) {
      console.error('❌ Error borrando call_log:', error?.name ?? error);
      return false;
    }
  };
}

export const backendSyncService = new BackendSyncService();
export default backendSyncService;
