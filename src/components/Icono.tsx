// src/components/Icono.tsx
// Iconos de Material (Google, licencia Apache 2.0). La fuente va en datos-compartidos/fonts, que Gradle
// mete en los assets del APK; React Native la carga por su nombre de fichero.
import React from 'react';
import { ColorValue, Text } from 'react-native';

const GLIFOS = {
  protegido: 0xe8e8,
  sinProteccion: 0xf012,
  aviso: 0xe002,
  comprobando: 0xe627,
  colgar: 0xe9cc,
  mensaje: 0xe050,
  ia: 0xf06c,
  bloqueados: 0xe14b,
  filtros: 0xe429,
  ajustes: 0xe8b8,
  abrir: 0xe5cc,
  extranjero: 0xe80b,
  historial: 0xe889,
  notificacion: 0xe7f4,
};

export type NombreIcono = keyof typeof GLIFOS;

type Props = { nombre: NombreIcono; color: ColorValue; tamano?: number };

/** Decorativo: el lector de pantalla lo ignora, así que el texto de al lado tiene que bastar. */
const Icono: React.FC<Props> = ({ nombre, color, tamano = 24 }) => (
  <Text
    style={{ fontFamily: 'MaterialIcons', fontSize: tamano, lineHeight: tamano, color }}
    allowFontScaling={false}
    importantForAccessibility="no"
    accessibilityElementsHidden
  >
    {String.fromCodePoint(GLIFOS[nombre])}
  </Text>
);

export default Icono;
