// src/components/Interruptor.tsx
import React from 'react';
import { Switch } from 'react-native';
import { useTema } from '../theme/TemaContext';

type Props = { valor: boolean; onCambio: (valor: boolean) => void; etiqueta: string };

/** Switch con los colores del tema. `etiqueta` la lee el lector de pantalla. */
const Interruptor: React.FC<Props> = ({ valor, onCambio, etiqueta }) => {
  const { c } = useTema();
  return (
    <Switch
      value={valor}
      onValueChange={onCambio}
      accessibilityLabel={etiqueta}
      trackColor={{ false: c.neutro, true: c.exito }}
      thumbColor={c.sobreColor}
    />
  );
};

export default Interruptor;
