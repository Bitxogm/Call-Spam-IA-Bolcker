import { describe, it, expect } from 'vitest';
import { FUENTES_NAVEGADOR, esExtranjero, fuentesPara, numeroConsultable, formatearNumero, AVISO_PRIVACIDAD } from './fuentesConsulta';

const url = (id: string, n: string) => FUENTES_NAVEGADOR.find(f => f.id === id)!.url(n);

describe('FUENTES_NAVEGADOR', () => {
  it('son las cuatro decididas, cada una con su dominio', () => {
    expect(FUENTES_NAVEGADOR.map(f => [f.nombre, f.dominio])).toEqual([
      ['tellows', 'tellows.es'], ['ListaSpam', 'listaspam.com'],
      ['spamcalls', 'spamcalls.net'], ['Google', 'google.com'],
    ]);
  });

  it('fuera las que publican los números buscados', () => {
    const dominios = FUENTES_NAVEGADOR.map(f => f.dominio).join(' ');
    expect(dominios).not.toMatch(/telefonospam|quien-llama/);
  });

  it('cada URL lleva el número y va a su dominio', () => {
    for (const f of FUENTES_NAVEGADOR) {
      const u = new URL(f.url('600000565'));
      expect(u.protocol).toBe('https:');
      expect(u.hostname.endsWith(f.dominio)).toBe(true);
      expect(decodeURIComponent(u.href)).toContain('600000565');
    }
  });

  it('formatos de cada fuente', () => {
    expect(url('tellows', '600000565')).toBe('https://www.tellows.es/num/600000565');
    expect(url('listaspam', '600000565')).toBe('https://www.listaspam.com/busca.php?Telefono=600000565');
    expect(url('spamcalls', '600000565')).toBe('https://spamcalls.net/es/num/34600000565');
    expect(url('google', '600000565')).toBe('https://www.google.com/search?q=%22600000565%22');
  });
});

describe('numeroConsultable', () => {
  it('normaliza a 9 dígitos', () => {
    expect(numeroConsultable('+34 600 00 05 65')).toBe('600000565');
    expect(numeroConsultable('0034600000565')).toBe('600000565');
  });

  it('no lo son los ocultos ni los cortos', () => {
    for (const malo of ['Desconocido', 'Privado', '', null, undefined, '11887', '1004']) {
      expect(numeroConsultable(malo as any)).toBeNull();
    }
  });
});

describe('números extranjeros', () => {
  it('se consultan con su prefijo, no como un español', () => {
    expect(numeroConsultable('+31 6 19500457')).toBe('+31619500457');
    expect(numeroConsultable('0031619500457')).toBe('+31619500457');
  });

  it('esExtranjero', () => {
    expect(esExtranjero('+31619500457')).toBe(true);
    expect(esExtranjero('619500457')).toBe(false);
  });

  it('solo las webs que admiten otro país, con el prefijo de ese país', () => {
    expect(fuentesPara('+31619500457').map(f => [f.id, f.url('+31619500457')])).toEqual([
      ['spamcalls', 'https://spamcalls.net/es/num/31619500457'],
      ['google', 'https://www.google.com/search?q=%22%2B31619500457%22'],
    ]);
  });

  it('un español, las cuatro de siempre', () => {
    expect(fuentesPara('600000565')).toEqual(FUENTES_NAVEGADOR);
  });
});

describe('textos', () => {
  it('formatea el número para la cabecera', () => {
    expect(formatearNumero('600000565')).toBe('600 00 05 65');
  });

  it('el aviso de privacidad es el texto aprobado', () => {
    expect(AVISO_PRIVACIDAD).toBe('Al pulsar una fuente, se abre su web en tu navegador con este número. ' +
      'Ese sitio sabrá que lo has buscado, y verá tu IP. Spam Blocker no envía el número a ninguna de ellas.');
  });
});
