# HISTORIAL — Call-Spam-IA-Blocker

> Sesiones cerradas, limpiezas hechas y puntos del roadmap completados.
> Se separó de `CLAUDE.md` para que ese fichero solo lleve lo que sigue abierto.
>
> Nada de aquí es contexto necesario para trabajar. Se consulta cuando hace falta
> entender **por qué** algo se hizo de una manera concreta.

---

## Cronología

**Limpieza agosto 2026:** eliminados residuos de Twilio, DefaultDialer, IVR local y AGI
scripts obsoletos. Stack del servidor en ese momento: `manolo_agi.py` único AGI.

**Migración septiembre 2026:** `[from-zadarma]` pasa de `AGI(manolo_agi.py)` a
`Stasis(manolo-ari)`. Motor Modo 3 en producción: `manolo_ari.py` (ARI + ExternalMedia) +
Deepgram Nova-2 + Groq `qwen/qwen3.8-27b` + Edge TTS. `manolo_agi.py` y Whisper quedan
como backup/fallback, no eliminados. El cambio es a streaming bidireccional UDP/RTP: se
abandona el modelo graba→procesa→reproduce del AGI.

Scripts VPS eliminados en la limpieza de agosto 2026, sustituidos en su momento por
`manolo_agi.py`: `agi-bin/decision_agi.py`, `victor_agi.py` y `deploy.sh` (este último
sustituido por `deploy_modo3.sh`, hoy solo relevante para el backup AGI).

**Sesión 26 septiembre 2026:** `manolo_ari.py` asume también el Modo 2 (`run_fixed()`
leyendo `current_mode.json`). Limpieza de UI en `refactor/ui-cleanup-sept-2026`: fuera
`AITestsScreen`, `ElevenLabsService`, `GeminiServices`, `IVRGeneratorModule`,
`SpeechRecognitionModule`; historial del servidor fusionado en `CallHistoryScreen`.
Eliminado también `rebuild-clean.sh` (sept. 2026), redundante con `build-fresh.sh`.
Modos 1 y 2 verificados en dispositivo real. Documentadas las 4 lecciones de la
sección 15 de `CLAUDE.md`.

**Sesión 27 septiembre 2026:** desplegada la autenticación de `control_api.py` por HTTPS.
La app controla los tres modos desde el teléfono. Añadida la lección 5 (UFW y Docker).
Desde esta fecha la API está en producción en `https://manolo.bitxodev.com`.

**Sesión 18 octubre 2026:** plan B del Modo 3, healthcheck con email, voz por `.env`
(`gl-ES-RoiNeural`) y arreglo de `CALL_PHONE`; detalle en "Roadmap completado". Poda de
`CLAUDE.md` (324 → menos de 200 líneas): los procedimientos pasan a `docs/runbooks/`, la
tabla de ramas y las ideas descartadas a `docs/`, y la exposición de la API y la lección 4
a `.claude/rules/vps-backend.md`. Desde esta sesión la app se prueba en el Samsung Galaxy
Note 20 y el Pixel 8 hace de spammer (antes era al revés).

**Sesión 25 diciembre 2026:** números en forma canónica, interruptor de extranjeros,
rediseño de la app y despliegue del servidor (`DEPLOY-20261225.md`, verificado). APK probado
en el Note 20 y el Pixel; detalle en "Roadmap completado". El panel de NPM (puerto 81), que
figuraba como deuda crítica, está cerrado: comprobado desde fuera, no responde.

Sobre el origen de `CLAUDE.md`: llegar al Modo 2 funcional costó mucho trabajo, y el
documento nació para que ese conocimiento no se perdiera.

---

## Resueltos en la sesión de septiembre 2026

- [x] **La app ya controla los tres modos desde el teléfono.** `control_api.py` con `X-API-Key` expuesto por HTTPS (Cloudflare → NPM → Flask en el bridge Docker), sin abrir el 5000. Verificado en dispositivo el 27 sept. 2026: cambio de modo, historial del servidor y Manolo conversando en 200-400 ms por turno.
- [x] **`asterisk-control-api.service` no cargaba el `.env`.** Le faltaba `EnvironmentFile`, así que Flask arrancaba sin `CONTROL_API_TOKEN` (todo 401) y en `127.0.0.1` (NPM no lo alcanzaba). Corregido en el repo.
- [x] **Modo 2 reproducía a Manolo en lugar del mensaje fijo.** `manolo_ari.py` no leía `current_mode.json`: la rama FIXED nunca se había portado del AGI. Añadidos `get_current_mode()`, `elegir_sonido_fijo()` y `run_fixed()`.
- [x] **El mensaje fijo no se encontraba** — ruta y idioma equivocados. Ver lección 1 en `.claude/rules/vps-backend.md`.
- [x] **Modo FIXED no colgaba hasta el timeout** — interbloqueo del bucle de eventos ARI. Ver lección 3 en `.claude/rules/vps-backend.md`.
- [x] **Referencias a `IVRAudioPlayer` documentadas y acotadas** — dejan de ser un riesgo ciego para refactorizar.
- [x] **Modo 3 funcional con ARI.** Groq `qwen/qwen3.8-27b` con historial real (antes no se enviaba a la API), Edge TTS `es-ES-AlvaroNeural`, Deepgram Nova-2 con Whisper de fallback, barge-in con 800 ms de gracia + 3 frames consecutivos.
- [x] **Builds rotos por cachés CMake obsoletas.** `build-fresh.sh` borra los `.cxx` de `android/app` y de `node_modules/*/android/`.

---

## Roadmap completado

- ~~**Rediseño de la app**~~ ✅ **25 dic. 2026.** Inicio con el estado, el modo y las últimas llamadas; Filtros y Ajustes separados; tema de día, de noche y automático.
  - **Cambio de modo:** avisa si no llega al operador o al servidor (`CambioModo.ts`). Antes fallaba en silencio.
  - **Limpieza:** fuera `ContactService.ts` (duplicado de `ContactsService.ts`) y el botón de desarrollo "Simular bloqueo". `WhitelistScreen` pasa a ser `FiltrosScreen`.
  - Specs `docs/specs/inicio.md` y `docs/specs/ajustes-y-tema.md`.

- ~~**Bloquear extranjeros**~~ ✅ **25 dic. 2026.** Interruptor contra el *wangiri*, con países permitidos. En los modos 2 y 3 bloquea sin rechazar: rechazar da "ocupado", el desvío `*67*` salta y la llamada acabaría en Manolo. Queda la prueba con una llamada extranjera real. Spec `docs/specs/extranjeros.md`.

- ~~**Números en forma canónica**~~ ✅ **25 dic. 2026.** Todo número se recortaba a sus 9 últimas cifras, y `+31619500457` pasaba a ser el móvil español `619500457`. Ahora los extranjeros conservan `+` y prefijo en la app, el filtro nativo y el servidor, y `/consulta` devuelve 400 con ellos.

- ~~**Aviso de la CNMC a los 3 días**~~ ✅ **25 dic. 2026.** El healthcheck avisa a los 3 días sin una comprobación buena; "Consultar" sigue dando los datos hasta los 7.

- ~~**"Consultar" con varias fuentes**~~ ✅ **6 dic. 2026.** El botón del historial abre una hoja con dos partes:
  - **una tarjeta con el Registro de Numeración de la CNMC:** datos abiertos que el servidor descarga una vez al día, si han cambiado (`numeracion.py`, `manolo-numeracion.timer`, `GET /consulta/<n>`). Dice el tipo (móvil, fijo con provincia, 806, 400, VoIP 51) y el operador asignado, y avisa si el rango no consta asignado. El número no sale del servidor;
  - **cuatro enlaces que se abren en el navegador del usuario:** tellows, ListaSpam, spamcalls y Google.
  
  Aviso de privacidad la primera vez. TelefonoSpam y QuiénLlama se dejaron fuera, también como enlace, porque publican los números buscados. Fuentes descartadas y motivo: `docs/ideas-descartadas.md`. Spec `docs/specs/consultar.md`.

- ~~**Lista negra externa, fase 1 (solo servidor)**~~ ✅ **29 nov. 2026**, ajustes hasta el 6 dic.
  - **Qué hace:** el scraper diario de TelefonoSpam (`listas_externas.py`), los números atendidos por los personajes y `GET /blacklist`, sin que la app la use todavía.
  - **Ajustes:**
    - lo que se añade a "nunca bloquear" sale de la lista aunque ya estuviera activo (29/11);
    - los bloqueos se detectan y se respetan, sin evadirlos (ADR-002);
    - un fallo de `/top-spam` ya no aborta la ejecución (6/12).
  - **Estado a 6/12:** las denuncias recientes funcionan, pero el ranking devuelve 0 números. Hay 0 activos nuevos por el umbral de 10 denuncias. La fase 2 sigue pendiente de revisar (roadmap de `CLAUDE.md`).

- ~~**Conversación de cada llamada en la app**~~ ✅ **3 dic. 2026.** El servidor guarda en texto lo que oyó y dijo quien llamó (saludo, respuestas, despedida, silencios y saltos del plan B), un JSON por llamada que se borra a los 30 días; la app lo enseña en burbujas desde el botón "💬 Conversación" del historial. journald limitado a 30 días, porque el log guarda lo que dice el llamante. Probado en el Note 20. Spec `docs/specs/conversaciones.md`.

  Ajustes de la prueba: con una radio de fondo la escucha tardaba 40 s en cerrarse y el personaje no colgaba (el ruido supera el umbral de voz y casi nunca cuenta un silencio): tope de 15 s por escucha y despedida a los 20 s sin palabras reales. La despedida se repetía si la interrumpías: ahora suena una vez, sin barge-in, y cuelga al terminar. Y una línea `STT Deepgram` por turno en vez de dos.

- ~~**Patxi, "Pasar a Manolo", lista negra única y sello de compilación**~~ ✅ **27 oct.–8 nov. 2026.** Tercer personaje, Patxi, con voz de ElevenLabs (misma cuenta que Paquita) y su propia reserva de Edge (`PATXI_VOZ_RESERVA`); el healthcheck prueba cada voz en uso. Notificación con "Pasar a Manolo" / "Pasar y bloquear" para las llamadas no filtradas de los modos 2 y 3; probada en el Note 20 (se va a los ~3 tonos: mejora menor en el roadmap). Lista negra de SharedPreferences y SQLite sincronizada en los dos sentidos: antes los números de "Pasar y bloquear" no salían en "Gestionar números". El historial dice "Atendida por <personaje>". Logs de Debug arreglado: `LogsHelper` sustituía la línea 0 en vez de anteponer, así que solo quedaba una; la pantalla no recargaba al volver y escondía los errores de lectura.

  **Lección: el móvil podía enseñar pantallas viejas con un APK nuevo.** El APK de diagnóstico llevaba el código nuevo (comprobado dentro del fichero), pero en el teléfono no aparecía "Probar registro". El JS que se ve no tiene por qué ser el del APK: un build debug puede cargarlo de Metro o de una caché. Desde entonces todo APK sale de `./build-fresh.sh`, y el Dashboard lleva un sello con la hora de compilación (la pone Gradle en cada build) y si el JS es el del APK. Probar sin mirar el sello primero es probar a ciegas.

- ~~**Personajes, Paquita con ElevenLabs y notificaciones**~~ ✅ **25 oct. 2026.** Personaje al azar por llamada (`personas/*.txt`): Manolo con Cartesia y Paquita con ElevenLabs, cada uno con su voz de Edge de reserva. Los dos niegan ser una IA y no aceptan ni dan datos. La app avisa en el móvil de cada llamada desviada (modos 2 y 3) y abre el Historial al pulsar. Ese día el Historial salió vacío: eran los bloqueos de IPs de Cloudflare que hacen los operadores durante los partidos de LaLiga (con VPN cargaba). La pantalla lo escondía; desde entonces cada registro va por separado y los errores salen en pantalla (roadmap, punto 9). Commits `467b336`, `4ef72b3`, `6d219be`.

- ~~**Cartesia, modo en el historial y prefijo 400**~~ ✅ **24 oct. 2026.** Cartesia como voz principal con Roi (Edge) de reserva y el mensaje fijo al final; un intento por llamada, 3 s de espera, sin créditos hasta el día de renovación. Probado en producción: ~800 ms por respuesta con Cartesia, 67 ms en saltar a Roi con Cartesia caído. El call log guarda `modo` y `plan_b`, y el historial ya no dice siempre "Modo 2" (era "Modo 2/3" cortado por la tarjeta). La app bloquea el prefijo 400 de las llamadas comerciales. Commits `a027b7c`, `79b86ac`, `da6e72f`, `b7cbd7b`.

- ~~**Plan B del Modo 3 y healthcheck**~~ ✅ **18 oct. 2026.** Origen: el 17/10 Edge TTS devolvió 403 y Manolo contestó mudo sin que nada avisara (se arregló con `pip install -U edge-tts`). TTS caído → mensaje fijo; Groq caído → frase de emergencia; Deepgram con 2 errores seguidos → mensaje fijo. `healthcheck.py` cada 6 h con email solo al cambiar de estado. Voz configurable por `.env` (en producción `gl-ES-RoiNeural`). Probado en producción provocando cada fallo con `/etc/hosts`. Era la idea "Degradar a Modo 2 si cae Deepgram o Groq", descartada antes por riesgo. Commits `c1b421a`, `6aba46a`, `2e922bd`.

- ~~**"Permiso de llamadas requerido" en Modo 2/3**~~ ✅ **18 oct. 2026** (`a4dd8ba`). `CALL_PHONE` estaba en el manifest pero ninguna pantalla lo pedía en tiempo de ejecución; una reinstalación lo dejó denegado y `placeCall()` lanzaba `SecurityException`. Ahora lo pide `CallForwardingService.configureForMode()`.

- ~~**Autenticar `control_api.py` y exponerlo por HTTPS**~~ ✅ **27 sept. 2026.** `X-API-Key` en los tres endpoints, `https://manolo.bitxodev.com` vía Cloudflare → NPM (Let's Encrypt) → Flask en `172.18.0.1:5000`. El 5000 nunca se abrió. Detalles en la sección 6 y la lección 5 de `CLAUDE.md`.

- ~~**Modo 3 — Agente IA conversacional**~~ ✅ **15 sept. 2026.** Primero con `manolo_agi.py`, y desde esa fecha con `manolo_ari.py` (ARI + ExternalMedia, streaming).

- ~~**Resolver coordinación Modo 2**~~ ✅ **26 sept. 2026** (commit `1a6dd0b`). Resuelto de facto al eliminar `IVRGeneratorModule`: el teléfono ya no puede reproducir audio en Modo 2.

- ~~**Documentar configuración Zadarma**~~ ✅ **26 sept. 2026** (commit `2fee4f5`). Está en `CLAUDE.local.md`, fuera de git porque el repo es público.

---

## Ramas borradas

Limpieza de ramas (sept. 2026): borradas `refactor/ui-cleanup-sept-2026`,
`refactor/cleanup-agosto-2026`, `claude/fix-call-permissions-…` y
`claude/ivr-bcp-method-…`, todas mergeadas en `dev` y sin commits propios.

`claude/modo1-optimized-…` **no** se borró y sigue documentada en la sección 13 de
`CLAUDE.md`: tiene 17 commits sin mergear con features rescatables.

---

## Retirado del CLAUDE.md en la limpieza del 30 sept. 2026

- **`POST /set_message` eliminado (sept. 2026).** Generaba `custom_fixed_message.wav` con gTTS para la UI de mensajes personalizados, que ya no existe. El Modo 2 reproduce siempre `fixed_spam_message`.
- **Gemini ya no se usa.** Era el fallback de `manolo_agi.py` (20 req/día en free tier). `GeminiServices.ts` eliminado de la app.
- **Variables eliminadas (sept. 2026):** `EXPO_PUBLIC_GEMINI_API_KEY`, `EXPO_PUBLIC_GEMINI_MODEL`, `EXPO_PUBLIC_ELEVENLABS_API_KEY` — sus consumidores (`GeminiServices.ts`, `ElevenLabsService.ts`) ya no existen. `.env.example` actualizado.
- **`.env` verificado como no commiteado** (`git log --all` no lo muestra). Solo aparece `ios/.xcode.env`, irrelevante.
- **Lección 4, estado previo al 27 sept. 2026:** el 5000/tcp no estaba abierto en UFW y ningún endpoint de `control_api.py` validaba nada (ni token, ni IP, ni cabecera). Abrirlo habría expuesto `POST /set_mode`, `POST /set_message` y `GET /call_log` (números de terceros). Resuelto sin abrir el puerto: `X-API-Key` + HTTPS por Cloudflare → NPM → Flask en el gateway del bridge Docker. Para que funcionara hicieron falta las dos piezas de la lección "UFW y Docker", hoy en `~/claude-config/projects/bitxodev-vps/CLAUDE.md`.
- **Rama `claude/modo1-optimized-…`:** última actividad 31 dic. 2025 (`aec0dd2`); `dev` le lleva 96 commits. Features rescatables verificadas como ausentes en `dev` (0 ficheros con `CustomTabs`, 0 con `spamScore`). `79ece8a`/`f9a5d9a` son de antes de que Modo 2 y 3 existieran de verdad. `dev` confirmada como rama por defecto con `git ls-remote --symref origin HEAD` (sept. 2026).
