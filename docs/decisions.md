# Decisiones de arquitectura (ADR)

## ADR-001 — La lista externa va separada de la manual y por detrás de los contactos

**Fecha:** 29/11/2026 · **Estado:** aceptada · **Spec:** `docs/specs/lista-negra-externa.md`

### Contexto

- La app ya tiene una lista negra manual, sincronizada entre SharedPreferences y SQLite.
- En `CallScreeningServiceImpl.shouldShowNotification()` esa lista se comprueba **antes que los contactos**: si la bloqueas, bloqueada queda, aunque sea un contacto.
- Vamos a recibir números de una fuente externa (TelefonoSpam) y de los propios datos del servidor. Son números que **no has elegido tú**: pueden ser falsos positivos (números suplantados, reasignados o legítimos que alguien denunció) y tienen que caducar.
- Si entraran en la lista manual:
  - se comprobarían antes que los contactos, y un contacto suplantado quedaría bloqueado;
  - no se podrían distinguir de los tuyos al caducarlos ni al quitarlos;
  - la sincronización de la lista única los haría permanentes.

### Decisión

- La lista externa vive **aparte**:
  - en SharedPreferences, la clave `external_blacklist`;
  - en SQLite, `source = 'external'`;
  - en el servidor, `listas.db`.
- La sincronización de la lista manual no la toca.
- El orden de decisión pasa a ser:

```
nunca bloquear → lista negra manual → oculto → premium → contactos → LISTA EXTERNA → prefijo 400 → Modo Radical
```

- "Nunca bloquear" (emergencias, servicios públicos, el número del desvío) va lo primero, por delante incluso de la lista manual, para que un error al bloquear nunca afecte a una emergencia.

### Consecuencias

- Un contacto siempre gana a la lista externa, y la comprobación se hace en el momento de la llamada.
- La lista externa se puede sustituir entera en cada sincronización, y así hereda la caducidad del servidor.
- Quitar un número externo exige recordar la exclusión (`external_excluidos`), o volvería en la siguiente sincronización.
- Hay dos listas que mantener, y un test tiene que garantizar que la externa nunca se cuela en la manual.
- Toca el núcleo de decisión en Java: función pura con JUnit y prueba en el dispositivo.

## ADR-002 — Los bloqueos de una fuente se detectan y se respetan; nunca se evaden

**Fecha:** 06/12/2026 (corregida el mismo día) · **Estado:** aceptada · **Spec:** `docs/specs/lista-negra-externa.md`

### Contexto

- Desde el **05/12/2026** el ranking de TelefonoSpam (`/top-spam`) devuelve 0 números al scraper.
  - **La causa no está determinada:** puede ser un bloqueo (Cloudflare respondió con su verificación en una prueba manual) o un cambio de formato de la página.
- **`/ultimos-comentarios`, la fuente principal, sigue funcionando.** El scraper recoge las denuncias recientes cada día.
- Antes de este cambio, un fallo de `/top-spam` abortaba toda la ejecución. Una verificación de Cloudflare servida con 200 y en español ("Un momento…") se leía como `web_cambiada` y no como bloqueo.

### Decisión

- **Nunca se evade un bloqueo:** ni otro User-Agent, ni cabeceras falsas, ni `cloudscraper`, navegadores sin cabeza o proxies. Un test lo vigila.
- **El scraper detecta los bloqueos y los respeta:**
  - 403, 429 o 503; la cabecera `cf-mitigated`; la verificación de Cloudflare o un CAPTCHA, en inglés o en español; o un 200 cuya página no es de TelefonoSpam.
  - Ante un bloqueo, estado `bloqueada`: no hace ni una petición más ese día, se pausa 7 días y avisa por email una sola vez. La unit sale con código 0.
- **`/top-spam` pasa a ser fuente secundaria:**
  - si falla por error o porque la página llega sin números, la ejecución sigue con los comentarios;
  - si lo que da es un bloqueo, se guarda lo ya leído y se para.
- **La misma política vale para cualquier otra fuente automática,** como el Registro de la CNMC de "Consultar" (`numeracion.py`).

### Consecuencias

- La lista externa sigue creciendo con las denuncias recientes. El ranking no aporta mientras falle.
- **La fase 2 (la app) no se pospone por esto.** Sigue pendiente de revisar tras una semana de datos.
  - A 06/12/2026 hay 0 activos nuevos: casi todos los números de las denuncias recientes tienen 1-3 denuncias, frente al umbral de 10.
  - Esa revisión decidirá si el umbral o la fuente sirven.
- Si TelefonoSpam bloquea también los comentarios, la lista deja de crecer y lo dice: estado `bloqueada` en `GET /blacklist` y un email. Las fuentes propias (`atendida`, `pasar_y_bloquear`) siguen.
