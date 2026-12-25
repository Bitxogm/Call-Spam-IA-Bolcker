// src/services/DatosServidor.ts
// Lo que Inicio pide al servidor, con caché: Cloudflare corta a las 10 peticiones por minuto,
// e Inicio se recarga cada vez que se vuelve a ella.
import { EstadoServidor } from '../utils/estadoProteccion';
import { adelantoDe } from '../utils/ultimasLlamadas';
import backendSyncService, { ServerCallRecord } from './BackendSyncService';

const VALIDEZ_MS = 60_000;

export type DatosServidor = { estado: EstadoServidor; llamadas: ServerCallRecord[] };

let guardado: { cuando: number; datos: Promise<DatosServidor> } | null = null;
const adelantos = new Map<string, string>();

/** Modo y llamadas del servidor. Reutiliza la última respuesta durante un minuto salvo `forzar`. */
export function datosServidor(forzar = false): Promise<DatosServidor> {
  if (!forzar && guardado && Date.now() - guardado.cuando < VALIDEZ_MS) return guardado.datos;
  const datos = Promise.all([backendSyncService.getModo(), backendSyncService.getCallLog()])
    .then(([estado, llamadas]) => ({ estado, llamadas }));
  guardado = { cuando: Date.now(), datos };
  return datos;
}

/** Primera frase de quien llamó. Una conversación terminada no cambia: se pide una sola vez. */
export async function adelanto(id: string): Promise<string | null> {
  const previo = adelantos.get(id);
  if (previo !== undefined) return previo;
  const texto = adelantoDe(await backendSyncService.getConversacion(id));
  if (texto !== null) adelantos.set(id, texto);
  return texto;
}
