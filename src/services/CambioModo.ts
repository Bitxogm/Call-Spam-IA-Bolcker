// src/services/CambioModo.ts
import { Modo, modoServidorDe } from '../utils/estadoProteccion';
import { pedirPermisoNotificaciones } from '../utils/permisoNotificaciones';
import { answerHangupService } from './AnswerHangupService';
import backendSyncService from './BackendSyncService';
import callForwardingService from './CallForwardingService';

/** `servidor` null en el Modo 1, que no lo usa. */
export type ResultadoCambio = { desvio: boolean; servidor: boolean | null };

/**
 * Cambia el modo en los tres sitios donde vive: la app, el desvío del operador (USSD) y el
 * servidor. Lanza si no se pudo guardar en la app; lo demás se cuenta en el resultado.
 */
export async function cambiarModo(modo: Modo): Promise<ResultadoCambio> {
  if (!(await answerHangupService.setMode(modo))) throw new Error('no se pudo guardar el modo');
  // Android 13+: sin este permiso no se ve ninguna notificación de spam
  await pedirPermisoNotificaciones();
  const desvio = await callForwardingService.configureForMode(modo);
  const enServidor = modoServidorDe(modo);
  return { desvio, servidor: enServidor && (await backendSyncService.syncMode(enServidor)) };
}

const HECHO: Record<Modo, string> = {
  HANGUP_IMMEDIATELY: 'La app contestará las llamadas spam y colgará.\n\nDesvío desactivado (##67#).',
  BACKEND_FIXED: 'El servidor contestará el spam con el mensaje fijo.\n\nDesvío activado (*67*919933065#).',
  BACKEND_AI: 'Manolo, Paquita o Patxi hablarán con los spammers.\n\nDesvío activado (*67*919933065#).',
};

/** Título y texto del aviso final. Lo que no llegó se dice: antes fallaba en silencio. */
export function textoCambio(modo: Modo, r: ResultadoCambio): { titulo: string; texto: string } {
  const fallos: string[] = [];
  if (!r.desvio) {
    const codigo = modo === 'HANGUP_IMMEDIATELY' ? '##67#' : '*67*919933065#';
    fallos.push(`El desvío no se cambió. Márcalo tú en el teclado: ${codigo}`);
  }
  if (r.servidor === false) {
    fallos.push('El servidor no recibió el cambio y sigue con el modo anterior. Vuelve a pulsar el modo más tarde o con VPN.');
  }
  return fallos.length
    ? { titulo: '⚠️ Cambiado a medias', texto: fallos.join('\n\n') }
    : { titulo: '✅ Modo cambiado', texto: HECHO[modo] };
}
