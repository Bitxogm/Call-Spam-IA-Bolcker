import { describe, expect, it } from 'vitest';
import { Situacion, estadoProteccion } from './estadoProteccion';

const BIEN: Situacion = {
  respuestaActiva: true, modo: 'BACKEND_AI', permisoTelefono: true, permisoContactos: true,
  permisoLlamar: true, accesibilidad: true, servidor: { tipo: 'ok', modo: 'AI' },
};
const con = (x: Partial<Situacion>) => estadoProteccion({ ...BIEN, ...x });

describe('estadoProteccion', () => {
  it('todo en orden en los tres modos', () => {
    expect(con({}).nivel).toBe('bien');
    expect(con({ modo: 'BACKEND_FIXED', servidor: { tipo: 'ok', modo: 'FIXED' } }).nivel).toBe('bien');
    expect(con({ modo: 'HANGUP_IMMEDIATELY' }).nivel).toBe('bien');
  });

  it('el Modo 1 no depende del servidor ni del permiso de llamar, pero sí de Accesibilidad', () => {
    const m1 = { modo: 'HANGUP_IMMEDIATELY' as const, servidor: { tipo: 'sin_red' as const }, permisoLlamar: false };
    expect(con(m1).nivel).toBe('bien');
    expect(con({ ...m1, accesibilidad: false })).toMatchObject({ nivel: 'mal', destino: 'Ajustes' });
  });

  it('los modos 2 y 3 no necesitan Accesibilidad', () => {
    expect(con({ accesibilidad: false }).nivel).toBe('bien');
  });

  it('nunca "bien" sin confirmar el servidor', () => {
    expect(con({ servidor: { tipo: 'comprobando' } }).nivel).toBe('comprobando');
    for (const servidor of [{ tipo: 'sin_red' }, { tipo: 'token' }, { tipo: 'error', detalle: 'HTTP 500' }] as const) {
      expect(con({ servidor }).nivel).toBe('aviso');
    }
  });

  it('avisa si el servidor se quedó con otro modo', () => {
    const e = con({ servidor: { tipo: 'ok', modo: 'FIXED' } });
    expect(e.nivel).toBe('aviso');
    expect(e.detalle).toContain('Mensaje');
    expect(e.detalle).toContain('Pulsa IA');
  });

  it('respuesta apagada, sin teléfono, sin llamar y sin contactos', () => {
    expect(con({ respuestaActiva: false }).destino).toBe('AnswerHangupSettings');
    expect(con({ permisoTelefono: false }).nivel).toBe('mal');
    expect(con({ permisoLlamar: false }).nivel).toBe('aviso');
    expect(con({ permisoContactos: false }).titulo).toContain('contactos');
  });
});
