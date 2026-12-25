// src/utils/ultimasLlamadas.ts
// Las filas de "Últimas llamadas" de Inicio (docs/specs/inicio.md, sección 4). Sin React Native.
import type { ResultadoConversacion } from '../services/BackendSyncService';
import { HistoryRow, formatearLocal, nombrePersonaje } from './historial';
import { MOTIVO_EXTRANJERO, paisDelHistorial } from './paises';

const MAX_ADELANTO = 60;

export type FilaInicio = {
  clave: string;
  icono: 'ia' | 'mensaje' | 'extranjero' | 'colgar' | 'notificacion';
  titulo: string;
  texto: string;
  cuando: string;
  /** Se abre al pulsar; sin ella, se abre el Historial */
  conversacion?: { id: string; numero: string };
};

/** true si la llamada tiene una conversación que leer: la atendió la IA y ya terminó. */
export const tieneConversacion = (r: HistoryRow): boolean =>
  r.servidor?.modo === 'AI' && r.action !== 'En curso';

/** Lo primero que dijo quien llamó. null si no se sabe: mejor nada que un "no habló" falso. */
export function adelantoDe(r: ResultadoConversacion): string | null {
  if (!r.ok) return null;
  const suyos = r.datos.turnos.filter(t => t.quien === 'llamante');
  const voz = suyos.find(t => t.tipo === 'voz' && t.texto.trim());
  if (voz) {
    const texto = voz.texto.trim();
    return `«${texto.length > MAX_ADELANTO ? `${texto.slice(0, MAX_ADELANTO).trimEnd()}…` : texto}»`;
  }
  return suyos.some(t => t.tipo === 'no_transcrito') ? 'Habló, pero no se entendió' : 'Colgó sin hablar';
}

/** "10:42" si es de hoy, "Ayer", o "24/12". */
export function cuando(epoch: number, ahora: Date): string {
  const d = new Date(epoch);
  const dia = (x: Date) => formatearLocal(x).slice(0, 10);
  if (dia(d) === dia(ahora)) return formatearLocal(d).slice(11, 16);
  if (dia(d) === dia(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1))) return 'Ayer';
  const [, mes, num] = dia(d).split('-');
  return `${num}/${mes}`;
}

export function filaInicio(r: HistoryRow, adelanto: string | null | undefined, ahora: Date): FilaInicio {
  const base = {
    clave: r.servidor ? `s${r.servidor.id}` : `l${r.epoch}-${r.number}`,
    titulo: r.number,
    cuando: cuando(r.epoch, ahora),
  };
  if (r.servidor) {
    if (r.action === 'En curso') return { ...base, icono: 'ia', texto: 'En curso' };
    if (r.servidor.modo === 'AI') {
      const quien = nombrePersonaje(r.servidor.personaje);
      return {
        ...base, icono: 'ia', texto: `${quien} · ${adelanto ?? `${r.servidor.duracion} s`}`,
        conversacion: { id: r.servidor.id, numero: r.number },
      };
    }
    return { ...base, icono: 'mensaje', texto: `Atendida en el servidor · ${r.servidor.duracion} s` };
  }
  if (r.reason === MOTIVO_EXTRANJERO) {
    return { ...base, icono: 'extranjero', texto: `${paisDelHistorial(r) ?? 'Extranjero'} · no la devuelvas` };
  }
  if (r.action === 'Notification') return { ...base, icono: 'notificacion', texto: 'Sonó y te avisó' };
  return { ...base, icono: 'colgar', texto: r.action === 'Answer+Hangup' ? 'La app contestó y colgó' : r.reason };
}
