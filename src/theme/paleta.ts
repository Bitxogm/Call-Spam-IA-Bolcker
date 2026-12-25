// src/theme/paleta.ts
// Colores de la app en modo día y noche (docs/specs/ajustes-y-tema.md).

export type Tema = 'dia' | 'noche';
export type PreferenciaTema = Tema | 'auto';

/** Los fondos de color (primario, peligro, exito, naranja, neutro) llevan texto `sobreColor`. */
export type Paleta = {
  fondo: string;
  tarjeta: string;
  hundido: string;
  borde: string;
  texto: string;
  textoSuave: string;
  textoTenue: string;
  sobreColor: string;
  marca: string;
  acento: string;
  primario: string;
  peligro: string;
  exito: string;
  naranja: string;
  neutro: string;
  aviso: string;
  infoFondo: string;
  avisoFondo: string;
  avisoTexto: string;
  peligroFondo: string;
  peligroTexto: string;
  exitoFondo: string;
  exitoTexto: string;
  velo: string;
  sombra: string;
};

const COMUNES = {
  sobreColor: '#ffffff',
  peligro: '#c9303e',
  exito: '#1e7e34',
  naranja: '#b45309',
  neutro: '#5c636a',
  velo: 'rgba(0,0,0,0.5)',
  sombra: '#000000',
};

export const PALETAS: Record<Tema, Paleta> = {
  noche: {
    ...COMUNES,
    fondo: '#1a1a1a',
    tarjeta: '#2a2a2a',
    hundido: '#1a1a1a',
    borde: '#444444',
    texto: '#f2f2f2',
    textoSuave: '#cccccc',
    textoTenue: '#a6a6a6',
    marca: '#ff6b6b',
    acento: '#7cbcff',
    primario: '#1a66d6',
    aviso: '#ff9900',
    infoFondo: '#1a3a5a',
    avisoFondo: '#3a2a1a',
    avisoTexto: '#ffcc88',
    peligroFondo: '#3d2226',
    peligroTexto: '#ff8f8f',
    exitoFondo: '#1a3a2a',
    exitoTexto: '#4ade80',
  },
  dia: {
    ...COMUNES,
    fondo: '#f5f5f5',
    tarjeta: '#ffffff',
    hundido: '#f0f0f0',
    borde: '#d9d9d9',
    texto: '#222222',
    textoSuave: '#555555',
    textoTenue: '#666666',
    marca: '#c9303e',
    acento: '#0b5cc0',
    primario: '#0b63ce',
    aviso: '#e08600',
    infoFondo: '#e3f0ff',
    avisoFondo: '#fff3cd',
    avisoTexto: '#7a5a00',
    peligroFondo: '#fff0f0',
    peligroTexto: '#b3202e',
    exitoFondo: '#eafaf0',
    exitoTexto: '#1b7430',
  },
};

/** Clave en la tabla app_settings (SQLite). */
export const CLAVE_TEMA = 'tema';
export const PREFERENCIA_POR_DEFECTO: PreferenciaTema = 'noche';

/** Lo guardado puede faltar o no ser válido: entonces, noche. */
export function leerPreferencia(valor: string | null): PreferenciaTema {
  return valor === 'dia' || valor === 'noche' || valor === 'auto' ? valor : PREFERENCIA_POR_DEFECTO;
}

/** Tema que se pinta. `sistema` es lo que devuelve useColorScheme(). */
export function resolverTema(preferencia: PreferenciaTema, sistema: string | null | undefined): Tema {
  if (preferencia !== 'auto') return preferencia;
  return sistema === 'light' ? 'dia' : 'noche';
}
