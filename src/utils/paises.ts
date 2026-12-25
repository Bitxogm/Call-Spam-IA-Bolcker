// src/utils/paises.ts
//
// Prefijos de país para el bloqueo de extranjeros (docs/specs/extranjeros.md). La tabla
// es la misma que lee el filtro nativo (Paises.java). Lógica pura, sin RN.
import tabla from '../../datos-compartidos/paises.json';
import { esExtranjero, normalizarNumero } from './listaNegra';

export type Pais = {
  /** Sin el +: "31" */
  prefijo: string;
  /** ISO 3166-1 de dos letras, para la bandera */
  iso: string;
  nombre: string;
};

export const PAISES: Pais[] = (tabla as string[][])
  .map(([prefijo, iso, nombre]) => ({ prefijo, iso, nombre }))
  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.prefijo.localeCompare(b.prefijo));

const POR_PREFIJO = new Map(PAISES.map(p => [p.prefijo, p]));

/** Lo que guarda FiltroLlamadas.java en el historial: tienen que ser iguales. */
export const MOTIVO_EXTRANJERO = 'Extranjero desconocido, no devuelvas la llamada';

/** "NL" → 🇳🇱 (dos letras de indicador regional) */
export const bandera = (iso: string): string =>
  String.fromCodePoint(...[...iso].map(l => 0x1f1e6 + l.charCodeAt(0) - 65));

/** "+1 876" es Jamaica, no Estados Unidos: gana el prefijo más largo. */
export const paisDe = (numero: string): Pais | null => {
  const canonico = normalizarNumero(numero);
  if (!esExtranjero(canonico)) return null;
  for (let n = 4; n > 0; n--) {
    const pais = POR_PREFIJO.get(canonico.slice(1, 1 + n));
    if (pais) return pais;
  }
  return null;
};

/** "🇳🇱 Países Bajos (+31)" */
export const etiquetaPais = (p: Pais): string => `${bandera(p.iso)} ${p.nombre} (+${p.prefijo})`;

/** El país de una fila del historial bloqueada por extranjera; null en las demás. */
export const paisDelHistorial = (fila: { number: string; reason: string }): string | null => {
  if (fila.reason !== MOTIVO_EXTRANJERO) return null;
  const pais = paisDe(fila.number);
  return pais ? etiquetaPais(pais) : 'País desconocido';
};

const sinTildes = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Por nombre (sin tildes) o por prefijo, con o sin +. */
export const buscarPaises = (texto: string): Pais[] => {
  const t = sinTildes(texto.trim());
  if (!t) return PAISES;
  const prefijo = t.replace(/^(\+|00)/, '').replace(/\s/g, '');
  if (/^\d+$/.test(prefijo)) return PAISES.filter(p => p.prefijo.startsWith(prefijo));
  return PAISES.filter(p => sinTildes(p.nombre).includes(t));
};

/** "31,44" (como se guarda) → países; lo que no esté en la tabla se ignora. */
export const leerPermitidos = (guardado: string): Pais[] => {
  const prefijos = new Set(guardado.split(',').map(p => p.trim()));
  return PAISES.filter(p => prefijos.has(p.prefijo));
};

export const guardarPermitidos = (paises: Pais[]): string => paises.map(p => p.prefijo).join(',');
