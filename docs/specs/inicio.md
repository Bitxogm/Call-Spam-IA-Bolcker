# Spec — Pantalla de inicio

> Estado: **implementado y probado en el Note 20 y el Pixel** (25/12/2026). Paso 3 del rediseño; el 2 es `ajustes-y-tema.md`.

## 1. Objetivo

Ver de un vistazo si la app está haciendo su trabajo, qué hace con el spam y quién ha llamado.

### Fuera de alcance

- Cambios en el servidor o en la capa nativa.
- Confirmar el desvío del operador: solo se ve marcando `*#67#`.
- Comprobar que Android usa la app como filtro de llamadas: hoy ningún módulo nativo lo dice. Por eso la tarjeta pone "Todo en orden" y no "Protegido".

## 2. Qué tiene

1. **Estado** (sección 3). Si se arregla en otra pantalla, al pulsarla se abre.
2. **Colgar / Mensaje / IA:** pide confirmación, porque cambiar de modo hace una llamada al operador. Con la respuesta automática apagada, abre "Respuesta al spam".
3. **Últimas llamadas** (sección 4).
4. **Accesos:** Historial, Números bloqueados, Filtros y Respuesta al spam. Ajustes, en el engranaje.

## 3. Estado

`src/utils/estadoProteccion.ts`. Se enseña lo primero que falle:

| # | Comprueba | Si falla |
| --- | --- | --- |
| 1 | Respuesta automática activa | Ámbar: solo avisa |
| 2 | Permisos de teléfono | Rojo |
| 3 | Modo 1: Servicio de Accesibilidad | Rojo |
| 3 | Modos 2 y 3: permiso para llamar, servidor accesible y con el mismo modo que la app | Ámbar |
| 4 | Permiso de contactos | Ámbar |

- **Verde solo si todo está comprobado.** Sin respuesta del servidor nunca sale verde en los modos 2 y 3.
- **Cambio de modo:** `CambioModo.ts` lo usan Inicio y "Respuesta al spam". Dice si el desvío o el servidor no recibieron el cambio; antes fallaba en silencio.

## 4. Últimas llamadas

Las 3 más recientes del teléfono y del servidor. Si la atendió la IA, sale lo primero que dijo quien llamó, y al pulsarla se abre la conversación. Las demás abren el Historial.

- Sin nada que leer: "Colgó sin hablar" o "Habló, pero no se entendió". Si la conversación no se pudo pedir, sale la duración.
- **Caché** (`DatosServidor.ts`): Cloudflare corta a las 10 peticiones por minuto. El modo y las llamadas se reutilizan un minuto, y cada conversación leída no se vuelve a pedir. Deslizar hacia abajo fuerza la recarga.

## 5. Iconos

Material Icons (Google, Apache 2.0), en `datos-compartidos/fonts/MaterialIcons.ttf`. Va ahí porque Gradle mete esa carpeta en los assets del APK. Con `@expo/vector-icons` saldrían en blanco: `build-fresh.sh` solo copia el bundle, no las fuentes.

## 6. Criterios de aceptación

- **Dado** el Modo 3 con el servidor accesible, **cuando** abro la app, **entonces** sale "Todo en orden".
- **Dado** el móvil sin conexión, **cuando** abro la app en Modo 3, **entonces** en 5 s sale "El servidor no responde" y las llamadas del teléfono se ven igual.
- **Dado** el Modo 1 sin Accesibilidad, **cuando** abro la app, **entonces** sale en rojo y lleva a Ajustes.
- **Dado** que la IA atendió una llamada, **cuando** la pulso en Inicio, **entonces** se abre su conversación.

## 7. Prueba manual

1. Los iconos se ven (no cuadrados vacíos), de día y de noche.
2. Los cuatro criterios de arriba.
3. Cambiar de modo desde Inicio y marcar `*#67#`: el desvío coincide.
4. Cambiar de modo sin conexión de datos: avisa de que el servidor no lo recibió.
5. Una llamada desde el Pixel en cada modo.
