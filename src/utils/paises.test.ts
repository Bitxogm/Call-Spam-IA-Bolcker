import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { MOTIVO_EXTRANJERO, PAISES, bandera, buscarPaises, guardarPermitidos, leerPermitidos, paisDe,
         paisDelHistorial } from './paises';

const nombres = (texto: string) => buscarPaises(texto).map(p => p.nombre);

describe('paisDe', () => {
  it('por el prefijo, en cualquier formato', () => {
    for (const n of ['+31619500457', '0031 6 19500457', '31619500457']) {
      expect(paisDe(n)).toEqual({ prefijo: '31', iso: 'NL', nombre: 'Países Bajos' });
    }
  });

  it('gana el prefijo más largo: el Caribe no es Estados Unidos', () => {
    expect(paisDe('+18765550143')?.nombre).toBe('Jamaica');
    expect(paisDe('+12025550143')?.nombre).toBe('Estados Unidos y Canadá');
    expect(paisDe('+77010000000')?.nombre).toBe('Kazajistán');
    expect(paisDe('+79010000000')?.nombre).toBe('Rusia');
  });

  it('un español no tiene país, ni uno sin asignar', () => {
    for (const n of ['+34600000000', '34600000000', '600000000', '+346000000001', 'Desconocido', '+88213000000']) {
      expect(paisDe(n)).toBeNull();
    }
  });
});

describe('historial', () => {
  it('la bloqueada por extranjera lleva bandera y país', () => {
    expect(paisDelHistorial({ number: '+31619500457', reason: MOTIVO_EXTRANJERO }))
      .toBe('🇳🇱 Países Bajos (+31)');
    expect(paisDelHistorial({ number: '+88213000000', reason: MOTIVO_EXTRANJERO })).toBe('País desconocido');
  });

  it('las demás filas no cambian', () => {
    expect(paisDelHistorial({ number: '+31619500457', reason: 'Spam' })).toBeNull();
  });

  it('el motivo es el mismo texto que guarda Java', () => {
    const java = readFileSync(
      'android/app/src/main/java/com/anonymous/SpamBlockerApp/FiltroLlamadas.java', 'utf8');
    expect(java).toContain(`MOTIVO_EXTRANJERO = "${MOTIVO_EXTRANJERO}"`);
  });
});

describe('países permitidos', () => {
  it('se guardan como prefijos y se leen igual', () => {
    const paises = leerPermitidos('44,31');
    expect(paises.map(p => p.prefijo).sort()).toEqual(['31', '44']);
    expect(leerPermitidos(guardarPermitidos(paises))).toEqual(paises);
  });

  it('vacío o con basura, ninguno', () => {
    expect(leerPermitidos('')).toEqual([]);
    expect(leerPermitidos('abc,,999')).toEqual([]);
    expect(guardarPermitidos([])).toBe('');
  });

  it('se buscan por nombre sin tildes o por prefijo', () => {
    expect(nombres('paises bajos')).toEqual(['Países Bajos']);
    expect(nombres('+31')).toEqual(['Países Bajos']);
    expect(nombres('0031')).toEqual(['Países Bajos']);
    expect(nombres('')).toHaveLength(PAISES.length);
    expect(nombres('zzz')).toEqual([]);
  });
});

describe('tabla', () => {
  it('prefijos únicos, sin España, y códigos de dos letras', () => {
    expect(new Set(PAISES.map(p => p.prefijo)).size).toBe(PAISES.length);
    expect(PAISES.some(p => p.prefijo.startsWith('34'))).toBe(false);
    for (const p of PAISES) {
      expect(p.prefijo).toMatch(/^[1-9]\d{0,3}$/);
      expect(p.iso).toMatch(/^[A-Z]{2}$/);
      expect(p.nombre).not.toBe('');
    }
    expect(bandera('NL')).toBe('🇳🇱');
  });
});
