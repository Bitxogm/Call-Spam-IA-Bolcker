import { beforeAll, describe, expect, it } from 'vitest';
import type { ResultadoConversacion, TurnoConversacion } from '../services/BackendSyncService';
import { fusionarHistorial } from './historial';
import { MOTIVO_EXTRANJERO } from './paises';
import { adelantoDe, cuando, filaInicio, tieneConversacion } from './ultimasLlamadas';

beforeAll(() => { process.env.TZ = 'Europe/Madrid'; });

const turno = (quien: string, tipo: TurnoConversacion['tipo'], texto: string): TurnoConversacion =>
  ({ quien, tipo, texto, hora: '', segundo: 0 });
const conv = (...turnos: TurnoConversacion[]): ResultadoConversacion => ({
  ok: true,
  datos: {
    id: '1', numero: '600000000', modo: 'AI', personaje: 'paquita', inicio: null, fin: null,
    duracion_segundos: 5, plan_b: null, turnos,
  },
});

describe('adelantoDe', () => {
  it('la primera frase del llamante, no la del personaje', () => {
    expect(adelantoDe(conv(
      turno('paquita', 'saludo', '¿Diga?'), turno('llamante', 'silencio', '(silencio)'),
      turno('llamante', 'voz', 'Hola, le llamo de'), turno('llamante', 'voz', 'otra'),
    ))).toBe('«Hola, le llamo de»');
  });

  it('recorta las frases largas', () => {
    const texto = adelantoDe(conv(turno('llamante', 'voz', 'a'.repeat(200))))!;
    expect(texto).toHaveLength(63);
    expect(texto.endsWith('…»')).toBe(true);
  });

  it('distingue no hablar, no entenderse y no saberlo', () => {
    expect(adelantoDe(conv(turno('paquita', 'saludo', '¿Diga?')))).toBe('Colgó sin hablar');
    expect(adelantoDe(conv(turno('llamante', 'no_transcrito', '(no se entendió)')))).toBe('Habló, pero no se entendió');
    expect(adelantoDe({ ok: false, motivo: 'sin_red' })).toBeNull();
  });
});

describe('cuando', () => {
  const ahora = new Date('2026-12-25T00:30:00+01:00');
  it('hoy la hora, ayer "Ayer" y antes la fecha, por día y no por horas', () => {
    expect(cuando(Date.parse('2026-12-25T00:05:00+01:00'), ahora)).toBe('00:05');
    expect(cuando(Date.parse('2026-12-24T23:59:00+01:00'), ahora)).toBe('Ayer');
    expect(cuando(Date.parse('2026-12-23T23:59:00+01:00'), ahora)).toBe('23/12');
  });
});

describe('filaInicio', () => {
  const ahora = new Date('2026-12-25T12:00:00+01:00');
  const servidor = (x: object) => fusionarHistorial([], [{
    id: '7', numero: '600000000', timestamp_inicio: '2026-12-25T09:42:00+00:00', timestamp_fin: null,
    duracion_segundos: 5, estado: 'finalizada', modo: 'AI', personaje: 'paquita', ...x,
  }])[0];
  const local = (x: object) => fusionarHistorial([{
    number: '900111222', timestamp: '2026-12-25 10:00:00', reason: 'Spam', action: 'Answer+Hangup', ...x,
  }], [])[0];

  it('la de la IA lleva el adelanto y abre su conversación', () => {
    expect(filaInicio(servidor({}), '«Hola»', ahora)).toMatchObject({
      texto: 'Paquita · «Hola»', cuando: '10:42', conversacion: { id: '7', numero: '600000000' },
    });
    expect(filaInicio(servidor({}), null, ahora).texto).toBe('Paquita · 5 s');
  });

  it('en curso y mensaje fijo no abren conversación', () => {
    for (const r of [servidor({ estado: 'activa' }), servidor({ modo: 'FIXED', personaje: null })]) {
      expect(tieneConversacion(r)).toBe(false);
      expect(filaInicio(r, null, ahora).conversacion).toBeUndefined();
    }
  });

  it('las locales dicen qué pasó', () => {
    expect(filaInicio(local({}), null, ahora).texto).toBe('La app contestó y colgó');
    expect(filaInicio(local({ action: 'Notification' }), null, ahora).texto).toBe('Sonó y te avisó');
    const ext = filaInicio(local({ number: '+31600000000', reason: MOTIVO_EXTRANJERO, action: 'Bloqueada sin aviso' }), null, ahora);
    expect(ext.icono).toBe('extranjero');
    expect(ext.texto).toContain('Países Bajos');
  });
});
