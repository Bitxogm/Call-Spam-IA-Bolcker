import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETAS, Paleta, leerPreferencia, resolverTema } from './paleta';

const luminancia = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [texto, fondo] que las pantallas usan juntos
const PAREJAS: [keyof Paleta, keyof Paleta][] = [
  ...(['texto', 'textoSuave', 'textoTenue', 'acento', 'marca', 'exitoTexto', 'peligroTexto'] as const)
    .flatMap(t => [[t, 'fondo'], [t, 'tarjeta']] as [keyof Paleta, keyof Paleta][]),
  ['texto', 'hundido'], ['textoTenue', 'hundido'],
  ['texto', 'infoFondo'], ['textoSuave', 'infoFondo'], ['acento', 'infoFondo'], ['exitoTexto', 'infoFondo'],
  ['avisoTexto', 'avisoFondo'], ['avisoTexto', 'tarjeta'], ['textoSuave', 'avisoFondo'],
  ['peligroTexto', 'peligroFondo'], ['exitoTexto', 'exitoFondo'],
  ['sobreColor', 'primario'], ['sobreColor', 'peligro'], ['sobreColor', 'exito'],
  ['sobreColor', 'naranja'], ['sobreColor', 'neutro'],
];

describe('paletas', () => {
  for (const tema of ['dia', 'noche'] as const) {
    it.each(PAREJAS)(`${tema}: %s se lee sobre %s`, (texto, fondo) => {
      expect(contraste(PALETAS[tema][texto], PALETAS[tema][fondo])).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('ninguna pantalla escribe colores a mano: no cambiarían con el tema', () => {
    for (const carpeta of ['src/screens', 'src/components']) {
      for (const fichero of readdirSync(carpeta)) {
        const codigo = readFileSync(join(carpeta, fichero), 'utf8');
        expect(codigo.match(/['"](#[0-9a-fA-F]{3,8}|rgba?\(.*?\)|white|black)['"]/g), fichero).toBeNull();
      }
    }
  });
});

describe('preferencia', () => {
  it('sin guardar o con un valor inválido, noche', () => {
    expect(leerPreferencia(null)).toBe('noche');
    expect(leerPreferencia('azul')).toBe('noche');
    expect(leerPreferencia('auto')).toBe('auto');
  });

  it('automático sigue al móvil; día y noche no le hacen caso', () => {
    expect(resolverTema('auto', 'light')).toBe('dia');
    expect(resolverTema('auto', 'dark')).toBe('noche');
    expect(resolverTema('auto', null)).toBe('noche');
    expect(resolverTema('dia', 'dark')).toBe('dia');
    expect(resolverTema('noche', 'light')).toBe('noche');
  });
});
