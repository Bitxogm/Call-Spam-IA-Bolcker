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

## ADR-002 — TelefonoSpam bloquea el acceso automático: no se evade y la fase 2 se pospone

**Fecha:** 06/12/2026 · **Estado:** aceptada · **Spec:** `docs/specs/lista-negra-externa.md`

### Contexto

- Desde el **05/12/2026** TelefonoSpam responde a las peticiones del scraper con la verificación de Cloudflare (403 y "Just a moment…" / "Un momento…") en `/ultimos-comentarios` y `/top-spam`.
- Es su decisión sobre el acceso automático: el `robots.txt` lo permitía, pero el sitio ha decidido filtrarlo.
- La lista externa era la única fuente de la fase 2 (la app), y el objetivo de la semana de prueba era ver qué números recogía.

### Decisión

- **No se evade el bloqueo.** Ni otro User-Agent, ni cabeceras falsas, ni `cloudscraper`, navegadores sin cabeza o proxies. Un test lo vigila.
- El scraper queda en el estado `bloqueada`:
  - no hace ni una petición más ese día;
  - se pausa 7 días y avisa por email una sola vez;
  - pasada la pausa, hace **una** petición (`robots.txt`) para ver si sigue igual.
- Los números ya guardados se quedan, pero no caducan mientras no haya una ejecución buena. `GET /blacklist` los sigue devolviendo con `estado: "bloqueada"`.
- **La fase 2 (la app) se pospone** hasta tener otra fuente gratuita con acceso automático permitido de forma expresa: una API pública, una exportación o un permiso del operador.

### Consecuencias

- La lista externa deja de crecer. Las fuentes propias (`atendida` y `pasar_y_bloquear`) siguen funcionando, porque no dependen de la web.
- El timer y el código se quedan en el VPS. Si TelefonoSpam levanta el bloqueo, el scraper vuelve solo y manda el email de "vuelve a funcionar".
- Cada semana hay una petición a TelefonoSpam. Si se quiere cero, se desactiva el timer: `systemctl disable --now manolo-listas.timer`.
- Antes de retomar la fase 2 hay que revisar esta spec con la fuente nueva: sus condiciones, su `robots.txt` y los datos que da.
