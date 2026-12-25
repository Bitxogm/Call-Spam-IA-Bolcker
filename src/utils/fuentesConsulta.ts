// src/utils/fuentesConsulta.ts
//
// Fuentes que "Consultar" abre en el navegador del usuario (docs/specs/consultar.md).
// Las consulta el propio usuario: Spam Blocker no les envía nada ni hace scraping.
// Para añadir o quitar una, se cambia esta lista y nada más.
//
// Fuera, a propósito: TelefonoSpam y QuiénLlama publican los números más buscados,
// y una consulta de buena fe (tu médico, un vecino) podría acabar ahí.
import { esExtranjero, normalizarNumero } from './listaNegra';

export { esExtranjero };

export type FuenteNavegador = {
  id: string;
  nombre: string;
  /** Lo que se enseña en el botón: a dónde lleva */
  dominio: string;
  url: (numero: string) => string;
  /** Su URL admite números de otros países (con el prefijo) */
  extranjeros?: boolean;
};

export const FUENTES_NAVEGADOR: FuenteNavegador[] = [
  { id: 'tellows', nombre: 'tellows', dominio: 'tellows.es',
    url: n => `https://www.tellows.es/num/${n}` },
  // Verificada en el móvil el 06/12/2026 (desde fuera no se pudo: bloquea a los no navegadores)
  { id: 'listaspam', nombre: 'ListaSpam', dominio: 'listaspam.com',
    url: n => `https://www.listaspam.com/busca.php?Telefono=${n}` },
  // Verificada en el móvil el 06/12/2026, con el 34 delante
  { id: 'spamcalls', nombre: 'spamcalls', dominio: 'spamcalls.net', extranjeros: true,
    url: n => `https://spamcalls.net/es/num/${esExtranjero(n) ? n.slice(1) : `34${n}`}` },
  { id: 'google', nombre: 'Google', dominio: 'google.com', extranjeros: true,
    url: n => `https://www.google.com/search?q=${encodeURIComponent(`"${n}"`)}` },
];

/** Las fuentes que sirven para ese número (ya canónico). */
export const fuentesPara = (numero: string): FuenteNavegador[] =>
  FUENTES_NAVEGADOR.filter(f => f.extranjeros || !esExtranjero(numero));

export const AVISO_PRIVACIDAD =
  'Al pulsar una fuente, se abre su web en tu navegador con este número. Ese sitio ' +
  'sabrá que lo has buscado, y verá tu IP. Spam Blocker no envía el número a ninguna de ellas.';

/** Clave en app_settings: el aviso de privacidad sale solo la primera vez. */
export const CLAVE_AVISO_VISTO = 'aviso_consultar_visto';

/** El número canónico, si se puede consultar; null si no (oculto, corto…). */
export const numeroConsultable = (numero: string | null | undefined): string | null => {
  const n = normalizarNumero(numero ?? '');
  return /^(\d{9}|\+(?!34)\d{8,15})$/.test(n) ? n : null;
};

/** "600000565" → "600 00 05 65", para la cabecera de la hoja. */
export const formatearNumero = (n: string): string =>
  n.length === 9 ? `${n.slice(0, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7)}` : n;
