// src/utils/conversacion.ts
//
// Lógica pura de la pantalla Conversacion (docs/specs/conversaciones.md, sección 5),
// sin React Native: se prueba con Vitest. `import type` por lo mismo que historial.ts.
import type {
  Conversacion,
  MotivoSinConversacion,
  TurnoConversacion,
} from '../services/BackendSyncService';
import { describirPlanB, formatearLocal, nombrePersonaje, parseServidor } from './historial';

export type Burbuja = {
  clave: string;
  lado: 'izquierda' | 'derecha' | 'centro';
  /** Nombre del personaje encima de su burbuja; null en el llamante y el sistema */
  autor: string | null;
  texto: string;
  estilo: 'normal' | 'apagado' | 'sistema';
  cortado: boolean;
};

export type PantallaConversacion = {
  titulo: string;
  numero: string | null;
  fecha: string | null;
  duracion: string;
  planB: string | null;
  burbujas: Burbuja[];
  /** Debajo de las burbujas: "Colgaron sin decir nada (N s)" o el aviso del Modo 2 */
  pie: string | null;
};

const TIPOS_APAGADOS: TurnoConversacion['tipo'][] = ['silencio', 'no_transcrito'];

export const burbujaDe = (t: TurnoConversacion, i: number): Burbuja => {
  if (t.quien === 'sistema') {
    return { clave: `${i}`, lado: 'centro', autor: null, texto: t.texto, estilo: 'sistema', cortado: false };
  }
  if (t.quien === 'llamante') {
    return {
      clave: `${i}`, lado: 'derecha', autor: null, texto: t.texto,
      estilo: TIPOS_APAGADOS.includes(t.tipo) ? 'apagado' : 'normal', cortado: false,
    };
  }
  return {
    clave: `${i}`, lado: 'izquierda', autor: nombrePersonaje(t.quien), texto: t.texto,
    estilo: 'normal', cortado: t.interrumpido === true,
  };
};

export const prepararConversacion = (c: Conversacion): PantallaConversacion => {
  const inicio = c.inicio ? parseServidor(c.inicio) : null;
  const fecha = inicio && !Number.isNaN(inicio.getTime()) ? formatearLocal(inicio) : null;
  const duracion = `${c.duracion_segundos ?? 0} s`;

  if (c.modo === 'FIXED') {
    return {
      titulo: 'Mensaje fijo (Modo 2)', numero: c.numero, fecha, duracion, planB: null,
      burbujas: [], pie: 'Mensaje fijo del Modo 2: no hay conversación.',
    };
  }

  const turnos = Array.isArray(c.turnos) ? c.turnos : [];
  const hablo = turnos.some(t => t.quien === 'llamante' && t.tipo === 'voz');
  return {
    titulo: nombrePersonaje(c.personaje),
    numero: c.numero,
    fecha,
    duracion,
    planB: describirPlanB(c.plan_b),
    burbujas: turnos.map(burbujaDe),
    pie: hablo ? null : `Colgaron sin decir nada (${c.duracion_segundos ?? 0} s)`,
  };
};

/** Texto de cada caso sin conversación (spec, sección 5). Nunca pantalla vacía. */
export const textoSinConversacion = (motivo: MotivoSinConversacion, detalle?: string): string => {
  switch (motivo) {
    case 'sin_red':
      return '📵 No se pudo contactar con el servidor (¿bloqueo de LaLiga?). ' +
             'La conversación sigue guardada; prueba más tarde o con VPN.';
    case 'token':
      return '🔑 El servidor rechazó el token de la app.';
    case 'en_curso':
      return 'La llamada sigue en curso: la conversación aparece al colgar.';
    case 'sin_conversacion':
      return 'No hay conversación guardada: la llamada es anterior a esta función, ' +
             'o el servidor se reinició durante la llamada.';
    case 'caducada':
      return 'Las conversaciones se borran a los 30 días.';
    default:
      return `No se pudo cargar la conversación${detalle ? ` (${detalle})` : ''}.`;
  }
};

/** Reintentar solo tiene sentido si el problema puede ser pasajero. */
export const sePuedeReintentar = (motivo: MotivoSinConversacion): boolean =>
  motivo === 'sin_red' || motivo === 'en_curso' || motivo === 'error';
