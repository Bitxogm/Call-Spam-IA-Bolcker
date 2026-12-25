// src/theme/TemaContext.tsx
// Reparte la paleta activa a las pantallas y guarda la preferencia (docs/specs/ajustes-y-tema.md).
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { databaseService } from '../services/DataBaseService';
import { CLAVE_TEMA, PALETAS, Paleta, PreferenciaTema, Tema, leerPreferencia, resolverTema } from './paleta';

type ValorTema = {
  tema: Tema;
  c: Paleta;
  preferencia: PreferenciaTema;
  /** false si no se pudo guardar: el cambio dura hasta cerrar la app */
  cambiarPreferencia: (nueva: PreferenciaTema) => Promise<boolean>;
};

const Contexto = createContext<ValorTema | null>(null);

/** No pinta nada hasta leer la preferencia, para no enseñar un instante el tema equivocado. */
export const ProveedorTema: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const sistema = useColorScheme();
  const [preferencia, setPreferencia] = useState<PreferenciaTema | null>(null);

  useEffect(() => {
    (async () => {
      // Con tope: si la base no abre, la app arranca con el tema por defecto y no en blanco
      await Promise.race([databaseService.preparada, new Promise(r => setTimeout(r, 2000))]);
      setPreferencia(leerPreferencia(await databaseService.getSetting(CLAVE_TEMA)));
    })();
  }, []);

  const valor = useMemo<ValorTema | null>(() => {
    if (preferencia === null) return null;
    const tema = resolverTema(preferencia, sistema);
    return {
      tema,
      c: PALETAS[tema],
      preferencia,
      cambiarPreferencia: async (nueva) => {
        setPreferencia(nueva);
        return databaseService.setSetting(CLAVE_TEMA, nueva);
      },
    };
  }, [preferencia, sistema]);

  return valor && <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
};

/** Paleta activa y preferencia de tema. */
export function useTema(): ValorTema {
  const valor = useContext(Contexto);
  if (!valor) throw new Error('useTema se usa dentro de ProveedorTema');
  return valor;
}

/** Estilos de una pantalla con la paleta activa. `crear` se define fuera del componente. */
export function useEstilos<T>(crear: (c: Paleta) => T): T {
  const { c } = useTema();
  return useMemo(() => crear(c), [crear, c]);
}
