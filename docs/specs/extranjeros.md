# Spec — Bloquear extranjeros que no estén en contactos

> Estado: **implementado** (25/12/2026). El APK está probado en el Note 20 y el Pixel sin incidencias; de la sección 8 no consta aún la llamada desde un número extranjero (pasos 1 a 5).

## 1. Objetivo

Cortar el *wangiri*: una llamada perdida desde un número extranjero para que la devuelvas a uno de pago.

Un interruptor bloquea **todo** número extranjero desconocido, sin dejar aviso de llamada perdida, que es el cebo. No se usa una lista de prefijos peligrosos porque cambian: el caso real fue un móvil de Países Bajos.

### Fuera de alcance

- Pasar estas llamadas a Manolo.
- Impedir que devuelvas la llamada: eso es una restricción de llamadas salientes del operador.
- Detectar un número español falsificado desde el extranjero.
- Cambios en el servidor.

## 2. Qué es un extranjero

El número en forma canónica (`NumeroTelefono.canonico()` en Java, `normalizarNumero()` en la app) empieza por `+` y su prefijo no es el 34. Los españoles quedan en 9 cifras, sin `+`:

- `+34600000000`, `0034600000000`, `34600000000` y `600000000` son el mismo número español.
- Sin `+` ni `00`, un número de más de 9 cifras que no empieza por 0 lleva prefijo de país: `31619500457` → `+31619500457`.
- Un número con prefijo 34 y una longitud que no cuadra (`+346000000001`) no es un extranjero: esta regla no lo toca.

## 3. Ajustes

En la pantalla "Filtros", guardados en SharedPreferences (`spam_blocker_settings`), que es lo que lee el filtro nativo:

| Clave | Valor | Por defecto |
| --- | --- | --- |
| `bloquear_extranjeros` | booleano | `false`: también bloquearía hoteles, mensajeros o empresas legítimas |
| `paises_permitidos` | prefijos separados por comas (`31,44`) | vacío |

- Activarlo exige el permiso de contactos, como el Modo Radical.
- **Países:** la tabla `datos-compartidos/paises.json` (prefijo, código ISO, nombre) la usan la app y el filtro nativo. Va dentro del APK.
- El país es el del **prefijo más largo** que encaja. Permitir `+1` (Estados Unidos y Canadá) no permite Jamaica (`+1 876`) ni el resto del Caribe, de donde vienen muchos wangiri.

## 4. Orden de decisión

Orden final, en `FiltroLlamadas.decidir()` (las emergencias, antes, en `CallScreeningServiceImpl`). Gana la primera que se cumple. La pantalla Filtros enseña este mismo orden desde `src/utils/ordenFiltros.ts`: si cambia uno, cambia el otro.

| # | Regla | Resultado |
| --- | --- | --- |
| 0 | Emergencia (112, 091…) | Suena |
| 1 | Lista negra manual | Spam, según el modo |
| 2 | Oculto o privado | Spam, según el modo |
| 3 | Prefijo español premium o de call center | Spam, según el modo |
| 4 | **Contacto** | **Suena** |
| 5 | Prefijo 400 (si está activado) | Spam, según el modo |
| 6 | **Extranjero, con el interruptor activado y país no permitido** | **Bloqueada sin aviso** |
| 7 | Modo Radical | Spam, según el modo |
| 8 | Todo lo demás | Suena |

Cómo encaja con lo demás:

- **Contactos:** un contacto extranjero siempre pasa esta regla. Si no se pueden leer los contactos (sin permiso o con un error), la regla **no se aplica**: ante la duda, suena.
- **Lista negra manual:** gana a todo, también a contactos y a países permitidos. Es una decisión tuya sobre ese número. Un extranjero de esa lista sigue el camino de siempre: en los modos 2 y 3 va al servidor.
- **Prefijos españoles y 400:** solo miran números españoles, así que nunca coinciden con esta regla.
- **Modo Radical:** un extranjero desconocido se bloquea sin aviso y no pasa a Manolo, porque la regla 6 va antes. Un país permitido se libra de la regla 6, **pero no del Modo Radical**, que solo deja pasar contactos.
- **"Nunca bloquear" y lista externa:** hoy viven solo en el servidor y el teléfono no las consulta. En la fase 2 de la lista externa, "nunca bloquear" irá lo primero, antes de la lista manual, y la lista externa detrás de contactos (`lista-negra-externa.md`, ADR-001).
- **Interruptor apagado:** la regla 6 no existe y el orden es el de antes.

## 5. Cómo se bloquea

Siempre sin sonar y con `setSkipNotification(true)`. Android la apunta igualmente en su registro como bloqueada.

| Modo guardado | Respuesta | Quien llama oye |
| --- | --- | --- |
| 1 | `setDisallowCall(true)` + `setRejectCall(true)` | Que se corta |
| 2 y 3 | `setDisallowCall(true)`, **sin rechazar** | Tonos hasta que cuelgue o los corte la red |

**Por qué no se rechaza en los modos 2 y 3:** el desvío `*67*` del operador salta con "ocupado", y rechazar es dar "ocupado". La llamada acabaría en Manolo. En AOSP (`CallsManager.onCallFilteringComplete`), una llamada bloqueada sin rechazar no suena ni se muestra, y Telecom no llama a `reject()`.

- Se mira el modo guardado y no si Answer+Hangup está activado: el desvío vive en el operador y puede seguir puesto.
- **Riesgo por comprobar en el Note 20:** que One UI se comporte como AOSP y que el operador no desvíe también por "no contesta".

## 6. Historial

Se guarda como "Extranjero desconocido, no devuelvas la llamada" y la app pinta 🌍, la bandera y el país: "🇳🇱 Países Bajos (+31)". Un prefijo que no está en la tabla sale como "País desconocido".

## 7. Criterios de aceptación

- **Dado** el interruptor activado, **cuando** llama `+31619500457` y no es contacto, **entonces** no suena, no queda aviso de llamada perdida, no llega a Manolo y aparece en el Historial con su país.
- **Dado** el interruptor activado, **cuando** llama un contacto extranjero o un número de un país permitido, **entonces** suena.
- **Dado** el interruptor activado, **cuando** llama un español desconocido (`+34…`), **entonces** todo es como antes.
- **Dado** el interruptor apagado, **cuando** llama cualquiera, **entonces** todo es como antes.

## 8. Prueba manual

Hace falta una llamada desde un número extranjero (un conocido o un número VoIP):

1. Interruptor apagado: suena.
2. Activado, en Modo 1: no suena y no hay aviso. Sale en el Historial con el país.
3. Activado, en Modo 3: lo mismo, y **en el Historial no aparece una llamada del servidor**.
4. Con el país permitido: suena.
5. Sin el país, pero con el número en contactos: suena.
6. Desde el Pixel, con número español: se comporta como siempre.
