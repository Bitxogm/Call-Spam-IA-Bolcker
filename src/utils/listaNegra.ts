// src/utils/listaNegra.ts
//
// La lista negra vive en dos sitios: SharedPreferences (lo que mira el filtro nativo
// para bloquear) y SQLite (lo que pinta "Gestionar números"). Para el usuario tiene
// que ser una sola: esto calcula lo que falta en cada lado. Lógica pura, sin RN.

const CIFRAS_ES = 9;

/**
 * La forma canónica de un número, la única que se guarda y se compara: españoles,
 * 9 cifras sin prefijo ("600000000"); extranjeros, E.164 completo ("+31619500457"),
 * que nunca se recortan. Sin cifras, "".
 *
 * Misma función que NumeroTelefono.canonico() (Java) y normalizar() (listas_externas.py).
 * Las tres se prueban con tests-compartidos/numeros_canonicos.tsv: si cambia una, cambian las tres.
 */
export const normalizarNumero = (numero: string): string => {
  const texto = numero ?? '';
  let cifras = texto.replace(/[^0-9]/g, '');
  let internacional = texto.replace(/[^0-9+]/g, '').startsWith('+');
  if (cifras.startsWith('00')) {
    cifras = cifras.slice(2);
    internacional = true;
  }
  if (!cifras) return '';

  if (cifras.startsWith('34')) {
    const resto = cifras.slice(2);
    if (resto.length === CIFRAS_ES || (internacional && resto.length < CIFRAS_ES)) return resto;
  }
  // Más cifras que un número español y sin 0 delante: lleva prefijo de país aunque falte el +
  if (internacional || (cifras.length > CIFRAS_ES && !cifras.startsWith('0'))) return `+${cifras}`;
  return cifras;
};

/** De un número ya canónico. Un +34 de longitud rara no es un extranjero. */
export const esExtranjero = (canonico: string): boolean =>
  canonico.startsWith('+') && !canonico.startsWith('+34');

export type PlanSincronizacion = {
  /** Bloqueados desde Java ("Pasar y bloquear"…) que no aparecen en la pantalla */
  aLaPantalla: string[];
  /** En la pantalla pero sin bloquear de verdad */
  alBloqueo: string[];
};

export const planSincronizacion = (
  enPrefs: string[],
  enPantalla: { number: string }[]
): PlanSincronizacion => {
  const prefs = new Set(enPrefs.map(normalizarNumero).filter(Boolean));
  const pantalla = new Set(enPantalla.map(r => normalizarNumero(r.number)).filter(Boolean));

  const alBloqueo: string[] = [];
  const vistos = new Set<string>();
  for (const r of enPantalla) {
    const n = normalizarNumero(r.number);
    if (n && !prefs.has(n) && !vistos.has(n)) {
      vistos.add(n);
      alBloqueo.push(r.number);
    }
  }

  return {
    aLaPantalla: [...prefs].filter(n => !pantalla.has(n)),
    alBloqueo,
  };
};

/**
 * Filas de la pantalla que corresponden a un número, en cualquier formato: al
 * desbloquear hay que quitarlas todas, o la siguiente sincronización lo volvería a
 * bloquear desde la que quedase.
 */
export const filasDelNumero = <T extends { id: number; number: string }>(
  enPantalla: T[],
  numero: string
): T[] => {
  const n = normalizarNumero(numero);
  return n ? enPantalla.filter(r => normalizarNumero(r.number) === n) : [];
};
