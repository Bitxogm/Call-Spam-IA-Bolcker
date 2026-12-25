// src/utils/ordenFiltros.ts
// El orden de FiltroLlamadas.decidir() (Java), para enseñarlo en Filtros. Si cambia allí, cambia aquí
// (docs/specs/extranjeros.md, sección 4).

export type AjustesFiltros = { prefijo400: boolean; extranjeros: boolean; soloContactos: boolean };
export type PasoFiltro = { regla: string; resultado: string };

const SPAM = 'Se trata como spam';

/** Reglas activas en orden: gana la primera que se cumple. */
export function ordenFiltros(a: AjustesFiltros): PasoFiltro[] {
  return [
    { regla: 'Emergencias (112, 091…)', resultado: 'Suena' },
    { regla: 'Tu lista de números bloqueados', resultado: SPAM },
    { regla: 'Número oculto o privado', resultado: SPAM },
    { regla: 'Tarificación especial o call center (80x, 90x)', resultado: SPAM },
    { regla: 'Está en tus contactos', resultado: 'Suena' },
    ...(a.prefijo400 ? [{ regla: 'Llamada comercial (400)', resultado: SPAM }] : []),
    ...(a.extranjeros
      ? [{ regla: 'Extranjero de un país no permitido', resultado: 'Bloqueada sin aviso' }]
      : []),
    { regla: 'Cualquier otra', resultado: a.soloContactos ? SPAM : 'Suena' },
  ];
}
