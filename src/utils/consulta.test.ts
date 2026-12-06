import { describe, it, expect } from 'vitest';
import { tarjetaDe, textoSinServidor } from './consulta';
import type { FuenteConsulta } from '../services/BackendSyncService';

const cnmc = (over: Partial<FuenteConsulta> = {}, datos: any = {}): FuenteConsulta => ({
  fuente: 'cnmc_registro', nombre: 'CNMC · Registro de numeración', estado: 'ok',
  fecha_datos: '2026-12-04',
  datos: { tipo: 'Móvil', operador: 'OPERADOR X, S.A.', situacion: 'Asignado', prefijo: '600', aviso: null, ...datos },
  ...over,
});

describe('tarjetaDe', () => {
  it('ok: tipo, operador y fecha', () => {
    expect(tarjetaDe(cnmc())).toEqual({
      nombre: 'CNMC · Registro de numeración', texto: 'Móvil · asignado a OPERADOR X, S.A.',
      aviso: null, pie: 'Datos del 04/12/2026',
    });
  });

  it('avisos de tarificación adicional y de llamadas comerciales', () => {
    expect(tarjetaDe(cnmc({}, { tipo: 'Tarificación adicional (806)', aviso: 'tarificacion_adicional' })).aviso)
      .toBe('⚠️ Tarificación adicional (806): de pago');
    expect(tarjetaDe(cnmc({}, { tipo: 'Llamadas comerciales (400)', aviso: 'llamadas_comerciales' })).aviso)
      .toBe('⚠️ Numeración para llamadas comerciales (400)');
  });

  it('libre con portados: sin aviso de falsificación', () => {
    const t = tarjetaDe(cnmc({}, { tipo: 'Fijo de Córdoba', aviso: 'libre_con_portados' }));
    expect(t.texto).toMatch(/rango liberado, con números portados/);
    expect(t.aviso).toBeNull();
  });

  it('no consta: probablemente falsificado', () => {
    const t = tarjetaDe(cnmc({ estado: 'no_consta', datos: null }));
    expect(t.texto).toMatch(/No consta asignado/);
    expect(t.aviso).toMatch(/falsificado/);
  });

  it('sin datos, error, bloqueada o un estado desconocido', () => {
    expect(tarjetaDe(cnmc({ estado: 'sin_datos', datos: null })).texto).toMatch(/no disponibles/);
    expect(tarjetaDe(cnmc({ estado: 'error', datos: null })).texto).toMatch(/no disponibles/);
    expect(tarjetaDe(cnmc({ estado: 'algo_nuevo', datos: null })).texto).toMatch(/no disponibles/);
    expect(tarjetaDe(cnmc({ estado: 'bloqueada', datos: null })).texto).toMatch(/no permite/);
  });

  it('sin fecha válida, sin pie', () => {
    expect(tarjetaDe(cnmc({ fecha_datos: null })).pie).toBeNull();
  });
});

describe('textoSinServidor', () => {
  it('distingue el bloqueo de LaLiga y dice que los enlaces siguen', () => {
    expect(textoSinServidor('sin_red')).toMatch(/LaLiga.*enlaces de abajo funcionan igual/);
    expect(textoSinServidor('token')).toMatch(/token/);
    expect(textoSinServidor('error')).toMatch(/enlaces de abajo funcionan igual/);
  });
});
