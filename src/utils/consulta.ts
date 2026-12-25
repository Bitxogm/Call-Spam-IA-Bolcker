// src/utils/consulta.ts
//
// Textos de la hoja "Consultar" para cada fuente del servidor (spec consultar, sección 4).
// Lógica pura, sin RN: se prueba con Vitest.
import type { FuenteConsulta, MotivoSinConsulta } from '../services/BackendSyncService';

export type TarjetaFuente = {
  nombre: string;
  /** La línea principal: "Móvil · asignado a…", o por qué no hay dato */
  texto: string;
  /** Línea de aviso (⚠️), si la hay */
  aviso: string | null;
  /** "Datos del 04/12/2026" */
  pie: string | null;
};

const fechaCorta = (iso: string | null): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `Datos del ${m[3]}/${m[2]}/${m[1]}` : null;
};

/** El nombre del operador tal como lo da el registro (en mayúsculas), sin espacios de sobra. */
const operador = (nombre: string | null | undefined): string => (nombre ?? '').trim();

export const tarjetaDe = (f: FuenteConsulta): TarjetaFuente => {
  const base = { nombre: f.nombre ?? f.fuente, pie: fechaCorta(f.fecha_datos ?? null) };
  switch (f.estado) {
    case 'ok': {
      const d = f.datos;
      if (!d) return { ...base, texto: 'Sin datos de este número', aviso: null };
      if (d.aviso === 'libre_con_portados') {
        return { ...base, texto: `${d.tipo} · rango liberado, con números portados a otros operadores`,
                 aviso: null };
      }
      const texto = d.operador ? `${d.tipo} · asignado a ${operador(d.operador)}` : d.tipo;
      const aviso = d.aviso === 'tarificacion_adicional' ? `⚠️ ${d.tipo}: de pago`
        : d.aviso === 'llamadas_comerciales' ? '⚠️ Numeración para llamadas comerciales (400)'
        : null;
      return { ...base, texto, aviso };
    }
    case 'no_consta':
      return { ...base, texto: 'No consta asignado en el registro de la CNMC',
               aviso: '⚠️ Probablemente es un número falsificado' };
    case 'bloqueada':
      return { ...base, texto: 'La CNMC no permite ahora la descarga automática', aviso: null };
    default:   // sin_datos, error o un estado que esta versión de la app no conoce
      return { ...base, texto: 'Datos de la CNMC no disponibles ahora', aviso: null };
  }
};

/** Un extranjero no se pregunta al servidor: la CNMC solo tiene la numeración española. */
export const TEXTO_EXTRANJERO =
  'Número extranjero: el registro de la CNMC solo tiene números españoles.';

/** Cuando la app no llega al servidor. Los enlaces siguen funcionando. */
export const textoSinServidor = (motivo: MotivoSinConsulta): string => {
  switch (motivo) {
    case 'sin_red':
      return '📵 No se pudo contactar con el servidor (¿bloqueo de LaLiga?). ' +
             'Los enlaces de abajo funcionan igual.';
    case 'token':
      return '🔑 El servidor rechazó el token de la app.';
    default:
      return 'El servidor no pudo responder ahora. Los enlaces de abajo funcionan igual.';
  }
};
