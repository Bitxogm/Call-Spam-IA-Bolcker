import { describe, it, expect, beforeAll } from 'vitest';
import { prepararConversacion, textoSinConversacion, sePuedeReintentar } from './conversacion';
import type { Conversacion, TurnoConversacion } from '../services/BackendSyncService';

beforeAll(() => {
  process.env.TZ = 'Europe/Madrid';
});

const turno = (quien: string, tipo: TurnoConversacion['tipo'], texto: string,
               extra: Partial<TurnoConversacion> = {}): TurnoConversacion =>
  ({ quien, tipo, texto, hora: '2026-12-03T10:00:00+00:00', segundo: 0, ...extra });

const conversacion = (over: Partial<Conversacion> = {}): Conversacion => ({
  id: '1764670503.42',
  numero: '600000565',
  modo: 'AI',
  personaje: 'patxi',
  inicio: '2026-12-03T10:00:00.123456+00:00',
  fin: '2026-12-03T10:01:08+00:00',
  duracion_segundos: 68,
  plan_b: null,
  turnos: [
    turno('patxi', 'saludo', '¿Sí? ¿Quién es?', { interrumpido: false }),
    turno('llamante', 'voz', 'Le llamo de Iberdrola'),
    turno('patxi', 'respuesta', '¿Iberdrola? Aupa.', { interrumpido: true }),
    turno('llamante', 'silencio', '(silencio)'),
    turno('sistema', 'voz_reserva', 'Voz de reserva (ElevenLabs falló)'),
  ],
  ...over,
});

describe('prepararConversacion', () => {
  it('burbujas por quién habla, con el personaje a la izquierda y su nombre', () => {
    const p = prepararConversacion(conversacion());
    expect(p.burbujas.map(b => [b.lado, b.autor, b.estilo, b.cortado])).toEqual([
      ['izquierda', 'Patxi', 'normal', false],
      ['derecha', null, 'normal', false],
      ['izquierda', 'Patxi', 'normal', true],
      ['derecha', null, 'apagado', false],
      ['centro', null, 'sistema', false],
    ]);
    expect(p.pie).toBeNull();   // habló: no hay "colgaron sin decir nada"
  });

  it('cabecera: personaje, número, hora local, duración y plan B', () => {
    const p = prepararConversacion(conversacion({ plan_b: 'ElevenLabs → TTS' }));
    expect(p).toMatchObject({
      titulo: 'Patxi', numero: '600000565', fecha: '2026-12-03 11:00:00',
      duracion: '68 s', planB: 'mensaje fijo',
    });
    expect(prepararConversacion(conversacion({ plan_b: 'ElevenLabs' })).planB).toBe('voz de reserva');
  });

  it('si no habló: el saludo y "Colgaron sin decir nada (N s)"', () => {
    const p = prepararConversacion(conversacion({
      duracion_segundos: 7,
      turnos: [turno('patxi', 'saludo', '¿Sí?'), turno('llamante', 'silencio', '(silencio)')],
    }));
    expect(p.burbujas[0].texto).toBe('¿Sí?');
    expect(p.pie).toBe('Colgaron sin decir nada (7 s)');
  });

  it('no transcrito no cuenta como haber hablado', () => {
    const p = prepararConversacion(conversacion({
      turnos: [turno('manolo', 'saludo', '¿Dígame?'), turno('llamante', 'no_transcrito', '(no se pudo transcribir)')],
    }));
    expect(p.pie).toMatch(/^Colgaron sin decir nada/);
    expect(p.burbujas[1].estilo).toBe('apagado');
  });

  it('Modo 2: sin burbujas y el aviso del mensaje fijo', () => {
    const p = prepararConversacion(conversacion({ modo: 'FIXED', personaje: null, turnos: [] }));
    expect(p.burbujas).toEqual([]);
    expect(p.pie).toBe('Mensaje fijo del Modo 2: no hay conversación.');
  });

  it('llamadas antiguas sin personaje: Manolo; sin fecha válida: sin fecha', () => {
    const p = prepararConversacion(conversacion({ personaje: null, inicio: 'basura' }));
    expect(p.titulo).toBe('Manolo');
    expect(p.fecha).toBeNull();
  });
});

describe('textoSinConversacion', () => {
  it('distingue "no llego al servidor" del resto, y nombra LaLiga', () => {
    expect(textoSinConversacion('sin_red')).toMatch(/No se pudo contactar con el servidor.*LaLiga/);
    expect(textoSinConversacion('token')).toMatch(/token/);
    expect(textoSinConversacion('en_curso')).toMatch(/en curso/);
    expect(textoSinConversacion('sin_conversacion')).toMatch(/No hay conversación guardada/);
    expect(textoSinConversacion('caducada')).toMatch(/30 días/);
    expect(textoSinConversacion('error', 'HTTP 500')).toMatch(/HTTP 500/);
  });

  it('nunca devuelve un texto vacío', () => {
    for (const m of ['sin_red', 'token', 'en_curso', 'sin_conversacion', 'caducada', 'error'] as const) {
      expect(textoSinConversacion(m).length).toBeGreaterThan(10);
    }
  });
});

describe('sePuedeReintentar', () => {
  it('solo si el problema puede ser pasajero', () => {
    expect(sePuedeReintentar('sin_red')).toBe(true);
    expect(sePuedeReintentar('en_curso')).toBe(true);
    expect(sePuedeReintentar('caducada')).toBe(false);
    expect(sePuedeReintentar('token')).toBe(false);
  });
});
