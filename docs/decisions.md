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
