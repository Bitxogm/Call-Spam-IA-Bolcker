# Spec — Filtros, Ajustes y modo día/noche

> Estado: **implementado y probado en el Note 20 y el Pixel** (25/12/2026). Es el paso 2 del rediseño; el paso 3 es la pantalla de inicio.

## 1. Objetivo

Que se entienda dónde está cada cosa, y poder usar la app con fondo claro u oscuro.

### Fuera de alcance

- Cambiar cómo se bloquea: la capa nativa no se toca.
- La pantalla de inicio con el modo, las últimas llamadas y el adelanto de la conversación (paso 3).
- Los diálogos de Android (`Alert`) y el teclado: siguen el tema del móvil, no el de la app.

## 2. Pantallas

| Pantalla | Qué tiene | Antes |
| --- | --- | --- |
| **Filtros** | 400, extranjeros y sus países, "Solo contactos" (Modo Radical) y el orden real en que se decide | "Whitelist" |
| **Ajustes** | Tema, permisos, segundos antes de colgar, logs y sello de compilación | Repartido por el Dashboard y "Answer+Hangup" |
| **Respuesta al spam** | Interruptor y los tres modos | "Answer+Hangup" |

- El orden que enseña Filtros sale de `src/utils/ordenFiltros.ts` y repite el de `FiltroLlamadas.decidir()`. Si cambia uno, cambia el otro.
- "Solo contactos" se puede **apagar** aunque falte el permiso de contactos; encenderlo sigue exigiéndolo.

## 3. Tema

- Opciones: **Día**, **Noche** (por defecto) y **Automático**, que sigue al móvil.
- Se guarda en la tabla `app_settings` de SQLite, clave `tema`.
- Los colores viven en `src/theme/paleta.ts`. Las pantallas usan `useEstilos(crearEstilos)` y **no escriben colores a mano**: un test lo comprueba, y otro que cada texto se lee sobre su fondo (contraste de 4,5 o más).
- La app espera a leer la preferencia antes de pintar, 2 s como mucho.

## 4. Criterios de aceptación

- **Dado** el tema Día, **cuando** cierro y abro la app, **entonces** sigue en Día.
- **Dado** el tema Automático, **cuando** cambio el modo oscuro del móvil, **entonces** la app cambia con él.
- **Dado** un permiso sin conceder, **cuando** pulso "Activar" en Ajustes, **entonces** Android lo pide, o se abren sus ajustes si ya no deja preguntar.
- **Dado** un filtro cambiado en Filtros, **cuando** salgo y vuelvo a entrar, **entonces** sigue como lo dejé.

## 5. Prueba manual

1. Tras actualizar, los filtros, los países y el modo siguen como estaban.
2. Recorrer todas las pantallas en Día y en Noche, incluida la barra de estado.
3. Los cuatro criterios de arriba.
4. Una llamada desde el Pixel: se comporta como siempre.
