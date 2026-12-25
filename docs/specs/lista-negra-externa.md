# Spec — Lista negra externa (TelefonoSpam + datos propios)

> Estado: **revisada el 29/11/2026**; fase 1 en producción.
> **Estado real (06/12/2026):** fase 1 en producción.
> - Las denuncias recientes (`/ultimos-comentarios`) se recogen cada día.
> - El ranking (`/top-spam`) devuelve 0 números desde el 05/12: un bloqueo o un cambio de formato, con la causa sin determinar. Es fuente secundaria y su fallo no aborta nada.
> - **0 activos nuevos:** casi todos los números recientes tienen 1-3 denuncias, frente al umbral de 10.
> - **Fase 2 pendiente de revisar tras una semana de datos.** El scraper detecta los bloqueos y los respeta; nunca los evade (ADR-002).
> Datos de la fuente comprobados ese día con `curl` (sección 2). ADR: `docs/decisions.md`, ADR-001.

## 1. Objetivo

Alimentar el bloqueo del teléfono con números de spam que todavía no le han llamado, sacados de:

- **TelefonoSpam.com**, con un scraper en el VPS que corre una vez al día.
- **Datos propios**: los "Pasar y bloquear" del teléfono y los números que atienden los personajes.

Los números externos llegan al teléfono por `GET /blacklist`. Allí van a una lista **separada** de la lista negra manual: se ven como "📡 Fuente externa", se pueden quitar y caducan solos. **Un contacto siempre gana a la lista externa.**

### Fases

| Fase | Qué | Cuándo |
| --- | --- | --- |
| **1 — servidor** | Scraper, `listas.db`, `GET /blacklist` (con `estado`), `POST /blacklist/propios`, timer de systemd, check en el healthcheck y emails | Ahora. Se deja **una semana** recogiendo números **sin bloquear nada**: la app no la consulta todavía |
| **2 — app** | Sincronización, lista separada, "Gestionar números", avisos en pantalla y el nuevo orden de decisión en Java | **Pendiente:** se decide tras revisar una semana de datos (umbrales y si la fuente da números útiles) |

### Fuera de alcance

- ListaSpam y QuiénLlama. QuiénLlama prohíbe el scraping en el punto 9 de sus condiciones; ListaSpam pone un CAPTCHA a cualquier cliente que no sea un navegador.
- Guardar el texto de las denuncias, nombres o cualquier dato de quien denuncia.
- Sincronizar en segundo plano sin abrir la app (WorkManager). Queda para después de la fase 2, si hace falta.
- Compartir la lista con otros usuarios o publicarla.
- Escribir a TelefonoSpam para pedir permiso. Uso mínimo y respetuoso; si bloquean o piden CAPTCHA, se para (sección 3).

## 2. La fuente: qué da TelefonoSpam

| Página | Qué trae | Uso |
| --- | --- | --- |
| `/ultimos-comentarios` | Últimas denuncias: número, nº de comentarios, "hace N horas/días", tipo (Estafa, Posible timo, Comercial, Cobro de deudas…) | **Fuente principal de candidatos:** es lo reciente |
| `/top-spam` (página 1) | Lista de números ordenada **por búsquedas**, sin contadores. Mezcla números viejos (uno de los primeros tiene la última denuncia de hace 6 años) y servicios legítimos (`11887`, `11827`, `11885`) | Candidatos secundarios, solo si pasan el filtro de la ficha. **Fuente secundaria:** si falla, la ejecución sigue con los comentarios |
| `/<numero>` (ficha) | **Denuncias** (total), Búsquedas, **Última denuncia** ("hace 6 años"), tipo de número, reparto por tipo de llamada (incluido **"Fiable"**) y cada denuncia con su fecha exacta (`<time datetime="…">`) | Lo que decide si el número entra |
| `/ultimos` | Últimos **buscados**, no denunciados | No se usa: buscar un número no indica que sea spam |

Hay una trampa: el contador del lateral "Más denunciados hoy" son búsquedas, no denuncias. En un número del ranking, el 970 del lateral coincidía con sus "Búsquedas 970"; sus denuncias eran 187. **Las denuncias solo se sacan de la ficha.**

**Legal y técnico:**

- El `robots.txt` (gestionado por Cloudflare) permite todo a `User-agent: *` salvo `/secure/`, y no pone `Crawl-delay`.
- El aviso legal solo habla de cookies y no menciona el acceso automatizado. No hay condiciones de uso que lo prohíban.
- La ley protege las bases de datos frente a la extracción de una parte sustancial (Directiva 96/9/CE). Aquí se leen unas decenas de fichas al día, no la base de datos.
- **Las páginas normales ya llevan un script de Cloudflare** (`/cdn-cgi/challenge-platform/scripts/jsd/…`). La palabra "challenge" sola no indica un bloqueo (sección 3).

## 3. Respeto a la web

- **Timer de systemd** `manolo-listas.timer`, como el del healthcheck: `OnCalendar=*-*-* 04:30:00`, `RandomizedDelaySec=30min`, `Persistent=true`. Una ejecución al día y ninguna más.
- **Peticiones por ejecución:**
  - 1 a `robots.txt`;
  - 1 a `/ultimos-comentarios`;
  - 1 a `/top-spam`, solo la primera página;
  - un máximo de **30 fichas**: primero los candidatos nuevos, luego los que llevan más de 7 días sin revisar.
  - Unas 33 peticiones al día en total.
- **Pausa de 10 s** entre peticiones (unos 5-6 minutos por ejecución) y un timeout de 15 s por petición.
- **User-Agent genérico, sin email ni datos personales:** `Mozilla/5.0 (compatible; SpamBlockerListas/1.0)`. Es honesto: no se hace pasar por un navegador.
- **`robots.txt`:** se descarga al empezar cada ejecución y se comprueba cada URL con `urllib.robotparser` y ese User-Agent. Si no se puede descargar (red o 5xx), la ejecución no sigue. Un 404 significa "sin restricciones", según el estándar.
- **Parada ante un rechazo, sin reintentos.** La ejecución se corta en la primera petición que falle, sin reintentar. La excepción es `/top-spam`, la fuente secundaria (abajo).
- **Nunca se evade un bloqueo:**
  - ni otro User-Agent ni cabeceras de navegador;
  - ni `cloudscraper`, navegadores sin cabeza o proxies.
  - Si el sitio dice que no, es que no. Hay un test que lo vigila.

| Respuesta | Estado | Qué hace |
| --- | --- | --- |
| **Bloqueo del sitio:** 403, 429 o 503; cabecera `cf-mitigated: challenge`; página de verificación o CAPTCHA (`cf-chl-`, `_cf_chl_opt`, `challenges.cloudflare.com`, `/cdn-cgi/challenge-platform/h/`, `g-recaptcha`, `h-captcha`, `cf-turnstile`, o título "Just a moment" / "Un momento" / "Attention Required"); o un 200 cuya página no es de TelefonoSpam (no lleva su nombre) | `bloqueada` | No hace ni una petición más ese día. Guarda `pausado_hasta = hoy + 7 días` y manda email. Hasta esa fecha el timer arranca y sale sin hacer nada. **Sale con código 0**: es una decisión del sitio, no un fallo, y la unit no queda en `failed` |
| HTML de TelefonoSpam que el parser no entiende (0 números en `/ultimos-comentarios`, o una ficha sin el bloque de datos) | `web_cambiada` | Manda email. **No caduca nada** (sección 5). Lo vuelve a intentar al día siguiente. Sale con código 1 |
| 500, timeout o error de red | `error_red` | Sin email. Lo vuelve a intentar al día siguiente. Sale con código 1 |
| 3 días o más sin una ejecución buena (o ninguna todavía) | `sin_datos` | Lo detecta y avisa el **healthcheck**, porque si el timer no corre, el scraper no puede avisar de sí mismo. Con `bloqueada` no salta: gana el estado más grave |

- **`/top-spam` es secundaria:**
  - si falla por error, timeout o página sin números, se sigue solo con `/ultimos-comentarios`;
  - si lo que da es un **bloqueo**, se guardan los comentarios ya leídos y no se hace ni una petición más (`bloqueada`).
- **Por qué "la página no es de TelefonoSpam" cuenta como bloqueo:**
  - Cloudflare traduce su verificación según `Accept-Language`, y con `es` el título es "Un momento…";
  - con las marcas de antes, una verificación servida con 200 se leía como `web_cambiada`;
  - todas las páginas reales llevan el nombre del sitio (título y pie).
- **Emails:** usan `send_email()` del healthcheck y las mismas variables `ALERT_EMAIL_*`.
  - **El scraper avisa** al entrar en `bloqueada` o `web_cambiada`, y al volver a `ok` después de uno de los dos.
  - **Texto de `bloqueada`:** "TelefonoSpam bloquea el acceso automático (Cloudflare). Pausado 7 días. No es un fallo de la app.", con el detalle y la fecha de la pausa.
  - Si al volver sigue bloqueada, no se repite el email: el estado no ha cambiado.
  - **El healthcheck avisa** de `sin_datos`, con un check nuevo, "Lista externa".
  - El estado del scraper vive en `listas_state.json`. Cada estado se avisa una sola vez, no en cada ejecución.

## 4. Filtro contra falsos positivos

Un número de TelefonoSpam pasa a `activo` solo si cumple **todo**:

1. **Formato:** 9 dígitos y empieza por 6, 7, 8 o 9. Quedan fuera los números cortos (`11887`, `26262`, `118xx`) y los de otros países.
2. **Denuncias ≥ 10** en la ficha.
3. **Última denuncia hace ≤ 30 días.**
   - Se toma la fecha más reciente de las denuncias de la ficha (`<time datetime>`).
   - Si no la hay, se usa "Última denuncia: hace N horas/días/semanas/meses/años", pasado a días **por exceso**: una hora cuenta como 1 día, un mes como 30 y un año como 365.
4. **"Fiable" < 10 %** de las denuncias. Si un 10 % de la gente dice que es fiable, no se bloquea.
5. **No está en la lista "nunca bloquear".**

Los umbrales están en el `.env`, con estos valores por defecto: `LISTAS_MIN_DENUNCIAS=10`, `LISTAS_MAX_DIAS=30`, `LISTAS_MAX_FIABLE=0.10`.

**Lista "nunca bloquear":** está en `vps_backend/nunca_bloquear.txt`, versionada (no lleva datos privados). En la fase 2 el teléfono trae la misma lista en Java, para que valga aunque el VPS falle.

| Grupo | Números |
| --- | --- |
| Emergencias | 112, 091, 092, 062, 080, 085, 061 |
| Atención que no puede fallar | 016 (violencia de género), 024 (conducta suicida), 017 (INCIBE), 116111 (infancia), 116000 (menores desaparecidos) |
| Administración | 060, 010, 012 |
| Los tuyos | El número de Zadarma al que se desvía. Bloquearlo rompería los modos 2 y 3 |

- La regla de formato de 9 dígitos ya deja fuera los números cortos. La lista sirve además para las fuentes propias y como red de seguridad en el teléfono.
- Tus otros teléfonos (los de casa o la familia) van en `/root/ai_bridge/nunca_bloquear.local.txt`, **sin versionar**.
- **Añadir un número a "nunca bloquear" lo saca aunque ya esté activo**, venga de la fuente que venga (TelefonoSpam, "atendida" o "Pasar y bloquear"):
  - `GET /blacklist` lo deja de devolver **al momento**: lee las dos listas en cada petición;
  - la siguiente ejecución del scraper lo marca `estado = 'descartado'`, `motivo = 'nunca bloquear'`. Lo hace también durante una pausa, porque no necesita la web;
  - si se quita de "nunca bloquear", vuelve a entrar cuando cumpla otra vez la regla de su fuente.
  - Caso real (29/11): el Pixel de pruebas entró por "atendida" y se añadió a `nunca_bloquear.local.txt`.

## 5. Caducidad

**60 días.** Un número de TelefonoSpam o "atendido" sale de la lista cuando lleva 60 días sin **verse**:

- **TelefonoSpam:** se ve cuando aparece en `/ultimos-comentarios` o su ficha tiene una denuncia de los últimos 30 días. Aparecer en `/top-spam` **no cuenta**: ese ranking es de siempre, y un número de hace 6 años no caducaría nunca.
- **Atendido:** se ve cada vez que vuelve a llamar.

Además:

- Los activos se revisan cada 7 días (entran en el cupo de 30 fichas). Mientras sigan recibiendo denuncias, no caducan.
- **La caducidad solo corre después de una ejecución buena.** Si la web cambia o bloquea, la lista se queda como está y no se vacía.
- Al caducar, el número no se borra: pasa a `estado = 'caducado'`. Vuelve a `activo` si reaparece y pasa el filtro.
- Los "Pasar y bloquear" no caducan: los decidiste tú.
- La caducidad la gestiona el VPS. En la fase 2 el teléfono la hereda: lo que no viene en `GET /blacklist` sale de su lista externa en la siguiente sincronización.

## 6. Almacenamiento en el VPS

SQLite (`sqlite3`, de la librería estándar de Python) en `/root/ai_bridge/listas.db`, con WAL para que `control_api.py` lea mientras el scraper escribe. No hace falta ningún servicio de base de datos.

```
numeros_externos
  numero            TEXT     -- forma canónica, como normalizarNumero() de la app: 9 cifras, o + y prefijo si es extranjero
  fuente            TEXT     -- 'telefonospam' | 'pasar_y_bloquear' | 'atendida'
  denuncias         INTEGER  -- de la ficha; en 'atendida', los días distintos que llamó
  fiable            INTEGER  -- votos "Fiable" de la ficha
  tipo              TEXT     -- tipo mayoritario: 'Estafa', 'Comercial'…
  ultima_denuncia   TEXT     -- fecha (ISO) de la denuncia más reciente
  primera_vez_visto TEXT     -- ISO UTC
  ultima_vez_visto  TEXT     -- ISO UTC; de aquí sale la caducidad
  ficha_revisada    TEXT     -- última vez que se pidió la ficha (para no repetir en 7 días)
  estado            TEXT     -- 'candidato' | 'activo' | 'caducado' | 'descartado'
  motivo            TEXT     -- por qué no está activo: 'pocas denuncias', 'fiable', …
  PRIMARY KEY (numero, fuente)
```

- **Estados:**
  - `candidato`: visto, pero no pasa el filtro por pocas denuncias o por antigüedad.
  - `descartado`: "Fiable" ≥ 10 %, o está en "nunca bloquear".
  - Un activo que deja de pasar solo por antigüedad sigue activo hasta caducar.
- No se guardan el texto de los comentarios, los nombres ("pertenece a José…") ni quién denuncia: solo el número y los contadores.

## 7. API

Las rutas van por el mismo camino que el resto: `manolo.bitxodev.com` detrás de Cloudflare (nube naranja), con su rate limit de 10 peticiones por minuto. El uso queda muy por debajo:

- La app pide la lista como mucho una vez cada 12 h, más un botón (fase 2).
- La respuesta es pequeña (unos cientos de números, pocos KB).
- **Durante los bloqueos de LaLiga** (los operadores bloquean IPs de Cloudflare), la sincronización falla y la app sigue con la lista anterior (sección 8).

`GET /blacklist`, con el decorador `requiere_token` (cabecera `X-API-Key`) como el resto de rutas:

```json
{
  "estado": "bloqueada",
  "pausado_hasta": "2026-12-06",
  "detalle": "403 en /ultimos-comentarios",
  "ultima_ejecucion_ok": "2026-11-29T04:36:12+00:00",
  "generado": "2026-11-30T09:12:00+00:00",
  "numeros": [
    { "numero": "600000565", "fuentes": ["telefonospam"], "denuncias": 14,
      "tipo": "Estafa", "ultima_vez_visto": "2026-11-29T04:31:02+00:00" }
  ]
}
```

- **`estado`:** `ok`, `bloqueada` (con `pausado_hasta`), `web_cambiada`, `sin_datos` (3 días o más sin una ejecución buena) o `error_red`. Hasta el 06/12/2026 `bloqueada` se llamaba `pausado`; un `listas_state.json` viejo se lee igual.
  - Si coinciden varios, gana el más grave: `bloqueada` > `web_cambiada` > `sin_datos` > `error_red`.
  - Habla **solo del scraper**. Si la app no llega al servidor, no hay JSON, y eso lo detecta la app (sección 8).
- **`numeros`:** solo los activos, uno por número aunque venga de varias fuentes. **Siempre trae la última lista buena**, aunque el estado no sea `ok`.
- Devuelve la lista entera, sin paginar ni dar solo los cambios.
- Sin token: 401, como el resto de rutas.

`POST /blacklist/propios`, con el mismo token y el cuerpo `{ "numero": "...", "origen": "pasar_y_bloquear" }`:

- La app lo usará en la fase 2, al pulsar "Pasar y bloquear".
- Admite cualquier número de 9 dígitos, o extranjero con su prefijo, que no esté en "nunca bloquear": a diferencia del filtro de la fuente externa, esto lo has decidido tú.
- Errores: 400 si el número o el origen no valen; 409 si está en "nunca bloquear".

## 8. App (fase 2)

### Sincronización

- **Cuándo:**
  - al abrir la app (foco del Dashboard), si han pasado más de 12 h desde la última sincronización buena;
  - al abrir "Gestionar números";
  - con un botón "Actualizar lista externa" en esa pantalla.
- **Cómo:** un `ListaExternaService.ts` con el mismo cliente de `BackendSyncService` (token, timeout de 5 s).
  - Si responde, se sustituye la lista externa entera. Los números que ya no vienen salen, y así se aplica la caducidad del VPS.
  - Si no responde, **la lista anterior se queda**. Es lo que pasa durante los bloqueos de LaLiga: la sincronización falla esos días y se usa la lista anterior hasta que vuelva a responder.

### Dónde vive en el teléfono

Va **separada de la lista negra manual**, y por diseño (ADR-001):

- **SharedPreferences, clave nueva `external_blacklist`:** es lo que lee la capa nativa.
- **SQLite `spam_numbers`, con `source = 'external'`:** un valor nuevo, que es lo que se ve en "Gestionar números".
- **`planSincronizacion()` (la lista negra única) no mueve los externos a la lista manual.** Si lo hiciera, se comprobarían antes que los contactos y no caducarían nunca. Es el principal riesgo de la implementación, y hay un test para eso.

### Orden de decisión

```
nunca bloquear → lista negra manual → oculto → premium → contactos → LISTA EXTERNA → prefijo 400 → Modo Radical
```

- **"Nunca bloquear" va lo primero, incluso antes de la lista manual.** Hoy las emergencias son lo primero (`isEmergencyNumber()` va por delante de todo) y eso no puede empeorar. Esta lista sustituye a `isEmergencyNumber()`, que hoy comprueba 112, 911, 091, 080 y 061:
  - se añaden los que faltan;
  - se quita el 911, que es de EE. UU.
- **La app respeta "nunca bloquear" en todos los números externos, también los de la fuente "atendida".** Hay dos capas:
  - la lista versionada (emergencias, servicios públicos, Zadarma) va también en Java, y gana a cualquier lista aunque el servidor falle;
  - los teléfonos de `nunca_bloquear.local.txt` solo están en el servidor. `GET /blacklist` ya no los devuelve, y la sincronización sustituye la lista entera, así que salen del teléfono en la siguiente sincronización.
  - Test (Vitest/JUnit): un número de la fuente "atendida" que está en "nunca bloquear" no se bloquea.
- **La lista externa va después de contactos.** La comprobación de contactos se hace en el momento de la llamada: un contacto añadido hoy gana ya, sin sincronizar.
- **La lista manual sigue por delante de los contactos**, como hasta ahora.
- La decisión se saca a una función pura en Java (como `CommercialPrefixRule`) para probarla con JUnit.
- Hay que comprobar qué otras clases usan `isInBlacklist()` (el Modo 1) y aplicarles el mismo orden.
- Esto **toca `/android/` y el núcleo de decisión**: se prueba en el dispositivo (regla 5).

### Avisos en pantalla

- En **"Gestionar números"**, un aviso arriba; en el **Dashboard**, una línea discreta abajo. Solo salen cuando hay algo que contar.
- **Mientras haya un problema, se sigue usando la lista anterior**, y el texto lo dice.
- Se distinguen dos casos:

| Caso | Ejemplo de texto |
| --- | --- |
| **El scraper tiene un problema** (`estado` ≠ `ok`) | "⚠️ Lista externa en pausa hasta el 6/12: TelefonoSpam ha pedido CAPTCHA. Se usa la lista del 29/11." · "⚠️ Lista externa sin actualizar: TelefonoSpam ha cambiado su web." · "⚠️ Lista externa sin actualizar desde hace 4 días." · "⚠️ Lista externa: el servidor no pudo conectar con TelefonoSpam hoy." |
| **La app no llega al servidor** (sin respuesta, 401, timeout) | "📵 No se pudo contactar con el servidor (¿bloqueo de LaLiga?). Se usa la lista del 29/11." |

### "Gestionar números"

- Cada externo lleva la etiqueta **"📡 Fuente externa"**, con el tipo y las denuncias ("Estafa · 14 denuncias").
- Los atendidos por un personaje llevan **"🤖 Atendida por un personaje"**.
- **Quitar** un externo lo saca de `external_blacklist` y lo apunta en `external_excluidos` (SharedPreferences). Las sincronizaciones siguientes lo saltan. Si no, volvería al día siguiente.
- Un filtro arriba: Todos / Míos / Externos.
- Un número que está a la vez en la lista manual y en la externa sale una sola vez, como manual: lo tuyo manda.

## 9. Datos propios como segunda fuente

| Origen | Cómo llega | Regla |
| --- | --- | --- |
| **"Pasar y bloquear"** | `POST /blacklist/propios` desde la app (fase 2), y si falla, en la siguiente sincronización | Entra directo con `fuente = 'pasar_y_bloquear'`, sin caducidad. En el teléfono ya está en la lista manual, así que esto sirve de copia en el VPS |
| **Atendidas por un personaje** | El scraper lee `call_log.json` en su ejecución diaria: registros con `modo = 'AI'` | **Entra sola** si el número llegó al servidor **2 o más días distintos en los últimos 30**, tiene formato de 9 dígitos y no está en "nunca bloquear". Va con `fuente = 'atendida'` y caduca a los 60 días sin volver a llamar |

**Riesgo asumido:** el desvío es "si está ocupado". A Manolo también llega cualquier llamada que rechaces a mano o que entre mientras hablas. Si no es un contacto, puede acabar en la lista. Lo mitigan:

- el umbral de 2 días;
- la etiqueta propia y el botón de quitar;
- la semana de prueba de la fase 1, sin bloquear nada.

## 10. Criterios de aceptación

**Fase 1:**

1. **Dado** un número con 14 denuncias, la última hace 2 días y 0 votos "Fiable", **cuando** corre el scraper, **entonces** aparece en `GET /blacklist` con `fuentes: ["telefonospam"]`.
2. **Dado** que la web responde con un CAPTCHA, **cuando** corre el scraper, **entonces** para en esa petición, no reintenta, llega un email y no vuelve a intentarlo en 7 días; `GET /blacklist` dice `estado: "bloqueada"` y sigue devolviendo la lista anterior; la unit sale con código 0.
3. **Dado** un número que lleva 60 días sin verse, **cuando** termina una ejecución buena, **entonces** desaparece de `GET /blacklist`.
4. **Dado** que el timer lleva 3 días sin una ejecución buena, **cuando** corre el healthcheck, **entonces** "Lista externa" falla y llega un email.
5. **Dado** un número que me ha llamado y ha atendido un personaje en 2 días distintos de los últimos 30, **cuando** corre el scraper, **entonces** aparece con `fuentes: ["atendida"]`.

**Fase 2:**

6. **Dado** un número activo en la lista externa, **cuando** llama tras sincronizar, **entonces** el teléfono lo rechaza y lo atiende un personaje.
7. **Dado** ese mismo número guardado en mis contactos, **cuando** llama, **entonces** el teléfono suena.
8. **Dado** el 112 metido a mano en la lista negra, **cuando** llama, **entonces** el teléfono suena.
9. **Dado** un externo que quito en "Gestionar números", **cuando** la app vuelve a sincronizar, **entonces** no vuelve a aparecer.

## 11. Tests previstos

**Fase 1, Python (`unittest`, sin red):**

- Parser de `/ultimos-comentarios`, `/top-spam` y la ficha, sobre **HTML sintético** con la misma estructura. No se guardan páginas reales: el repo es público y llevan comentarios con nombres.
- Paso de "hace N horas/días/semanas/meses/años" a días, y la fecha más reciente de `<time datetime>`.
- Detección de bloqueo: 403, 429, 503, `cf-mitigated`, la verificación en español y en inglés, y un 200 que no es de TelefonoSpam. Una página normal con el script `jsd` de Cloudflare **no** cuenta como bloqueo, y una página suya sin números es `web_cambiada`.
- Un fallo de `/top-spam` no aborta la ejecución; un bloqueo en `/top-spam` guarda los comentarios y para.
- Sin evasión: siempre el mismo User-Agent y ninguna cabecera de navegador; el código no usa herramientas de evasión.
- Filtro: formato, denuncias, recencia, porcentaje de "Fiable" y "nunca bloquear".
- Caducidad: sale a los 60 días, vuelve si reaparece, **no corre si la ejecución falló** y no afecta a "Pasar y bloquear".
- Ejecución completa con la red simulada:
  - parada sin reintentos y `pausado_hasta`; durante la pausa, cero peticiones y ningún email más;
  - el timer sale sin hacer nada mientras dura la pausa;
  - `robots.txt` que prohíbe y que no se puede leer;
  - tope de 30 fichas y pausa de 10 s entre peticiones (reloj simulado).
- Emails: uno por cambio de estado; `error_red` no avisa.
- Fuente "atendida": 2 días distintos en 30 sí; 2 llamadas el mismo día no; Modo 2 no.
- "Nunca bloquear" añadido después: un activo de cualquier fuente pasa a `descartado` en la siguiente ejecución (también en pausa), `GET /blacklist` lo quita al momento, y vuelve si sale de la lista.
- `control_api.py`:
  - `GET /blacklist` sin token da 401, devuelve el `estado` y solo los activos, y une las fuentes de un número;
  - `POST /blacklist/propios` valida el número y el origen, y rechaza "nunca bloquear".
- Healthcheck: "Lista externa" falla con `sin_datos` y no con `bloqueada`, de la que ya avisa el scraper.

**Fase 2:**

- **Vitest:**
  - plan de sincronización externa: sustituye la lista, respeta `external_excluidos` y **no pasa nada a la lista manual**;
  - textos de aviso por estado, y "sin servidor" frente a "scraper con problemas".
- **JUnit**, función pura de decisión:
  - "nunca bloquear" gana a la lista manual;
  - el contacto gana a la externa;
  - la manual gana al contacto.
- **En el dispositivo:** un número externo de prueba se rechaza, como contacto suena, y tras quitarlo suena.

## 12. Riesgos

| Riesgo | Mitigación |
| --- | --- |
| **Números suplantados:** el spam usa números de personas reales | 10 denuncias recientes, caducidad de 60 días, los contactos ganan, botón de quitar |
| **La web cambia el HTML** y el parser devuelve basura o nada | `web_cambiada` con email; la caducidad no corre ese día |
| **TelefonoSpam bloquea o cambia una página** | Desde el 05/12/2026 `/top-spam` devuelve 0 números (causa sin determinar). Es secundaria: su fallo no aborta. Ante un bloqueo, `bloqueada` 7 días con email, **sin disfrazarse de navegador** (ADR-002) |
| **Derecho sobre la base de datos** | Extracción pequeña y no sustancial, sin republicar |
| **Datos personales** (números de particulares, nombres en comentarios) | Solo el número y los contadores; la lista solo sale por la API con token |
| **Desvío "si está ocupado"** mete llamadas legítimas en "atendidas" | Umbral de 2 días, etiqueta propia; riesgo asumido (sección 9) |
| **La lista externa se cuela en la manual** por la sincronización única | Lista separada (ADR-001) y un test específico |
| **Bloqueo de LaLiga:** los operadores bloquean IPs de Cloudflare y la app no llega a la API | La sincronización falla, se usa la lista anterior y el aviso lo distingue de un fallo del scraper |
| **Se toca el orden de decisión** (núcleo del bloqueo) | Función pura con JUnit y prueba en el dispositivo; relacionado con "Orden del flujo de verificación" del roadmap |

## 13. Decisiones tomadas (revisión del 29/11/2026)

1. Umbrales: 10 denuncias, la última de hace 30 días como mucho y menos de un 10 % de "Fiable".
2. Caducidad: 60 días.
3. Fuente "atendida": entra sola con 2 días distintos en 30.
4. No se escribe a TelefonoSpam. Uso mínimo y respetuoso, y se para ante un bloqueo.
5. ADR-001 en `docs/decisions.md`: la lista externa va separada de la manual y por detrás de los contactos.
6. "Nunca bloquear" va lo primero del orden de decisión, antes de la lista manual.
7. `manolo.bitxodev.com` sigue detrás de Cloudflare. Durante los bloqueos de LaLiga la sincronización falla y se usa la lista anterior.
8. Dos fases. La fase 1 solo recoge datos durante una semana.

## Prueba manual

**Fase 1:**

1. Desplegar el scraper, la API y el timer (`docs/runbooks/despliegue-vps.md`).
2. Lanzar una ejecución a mano y revisar el log, `GET /blacklist` y `listas.db`.
3. Durante la semana: revisar a diario qué números entran y por qué.

**Fase 2:**

1. Sincronizar en la app, comprobar el sello en Ajustes ("JS del APK") y ver los "📡 Fuente externa".
2. Llamadas de prueba del Pixel: como número externo, como contacto y después de quitarlo.
