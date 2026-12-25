import { describe, expect, it } from 'vitest';
import { ordenFiltros } from './ordenFiltros';

const TODO = { prefijo400: true, extranjeros: true, soloContactos: true };
const indice = (texto: string) => ordenFiltros(TODO).findIndex(p => p.regla.includes(texto));

describe('ordenFiltros', () => {
  it('mismo orden que FiltroLlamadas.decidir()', () => {
    const orden = ['Emergencias', 'bloqueados', 'oculto', '90x', 'contactos', '400', 'Extranjero', 'Cualquier otra'];
    expect(orden.map(indice)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('las reglas apagadas no salen', () => {
    const reglas = ordenFiltros({ prefijo400: false, extranjeros: false, soloContactos: false }).map(p => p.regla);
    expect(reglas).toHaveLength(6);
    expect(reglas.join()).not.toMatch(/comercial|Extranjero/);
  });

  it('"Solo contactos" decide qué pasa con el resto', () => {
    expect(ordenFiltros(TODO).at(-1)?.resultado).toBe('Se trata como spam');
    expect(ordenFiltros({ ...TODO, soloContactos: false }).at(-1)?.resultado).toBe('Suena');
  });
});
