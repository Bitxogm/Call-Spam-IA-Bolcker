# CLAUDE.md — Call-Spam-IA-Blocker

> Léelo completo antes de tocar cualquier archivo. Repositorio: https://github.com/Bitxogm/Call-Spam-IA-Bolcker (branch activo: `dev`).
> La fuente de verdad es el código: si este fichero discrepa, manda el código y esto se corrige.
> Historia, bugs resueltos y por qué se hizo cada cosa: `HISTORIAL.md` (no se carga solo).

## 1. Qué es

Bloqueador de llamadas spam para Android con tres modos. El único audio que oye el spammer lo genera el **servidor** (`vps_backend/manolo_ari.py`); en la app no hay TTS ni IA.

|                                | Modo 1 (HANGUP_IMMEDIATELY) | Modo 2 (BACKEND_FIXED)           | Modo 3 (BACKEND_AI)              |
| ------------------------------ | --------------------------- | -------------------------------- | -------------------------------- |
| USSD                           | desactiva (`##67#`)         | activa (`*67*919933065#`)        | activa (`*67*919933065#`)        |
| Teléfono suena                 | sí, la app contesta y cuelga | no                              | no                               |
| Spammer escucha                | nada                        | WAV fijo (`fixed_spam_message`)  | Manolo, Paquita o Patxi (Groq `qwen/qwen3.8-27b`) |
| Requiere Accessibility Service | ✅ **imprescindible**        | ❌                               | ❌                               |
| Requiere VPS y Zadarma         | ❌                          | ✅                               | ✅                               |
| Sincroniza con la app          | ❌ no lo necesita            | ✅ vía HTTPS (sección 3)         | ✅ vía HTTPS                     |
| Estado                         | ✅ verificado en dispositivo | ✅ verificado en dispositivo     | ✅ verificado, 200-400 ms/turno  |

## 2. Arquitectura

**Modo 1 (on-device):** `CallAccessibilityService` detecta spam → `TelecomManager.acceptRingingCall()` → espera 1-5 s → `endCall()`.
⚠️ **El Accessibility Service es obligatorio, no un residuo.** Sin él contesta pero no cuelga (revertido en `03782bc`). Lección 2 en `.claude/rules/android-calls.md`.

**Modos 2 y 3 (desvío GSM + Asterisk):**

- **Activar, una vez desde la UI:** `CallForwardingService.configureForMode()` pide `CALL_PHONE` si falta → `CallForwardingModule` → `CallForwardingManager.enableForwarding()` → USSD vía `TelecomManager.placeCall()`.
- **Por llamada:** el operador desvía a Zadarma y el teléfono no suena → Zadarma reenvía al VPS por SIP (panel web, fuera del repo) → `extensions.conf` `[from-zadarma]`: `Answer → Stasis(manolo-ari) → Hangup` → `manolo_ari.py` lee `current_mode.json`: FIXED reproduce `fixed_spam_message` y cuelga; AI pasa a Manolo.
- **Cambiar de modo:** Inicio o "Respuesta al spam" → `CambioModo.ts` (app, USSD y servidor) → `BackendSyncService.ts` → `POST /set_mode` en `control_api.py`.
- **Desactivar:** USSD `##67#`. Consultar estado: `*#67#`.

⚠️ **USSD con código 67 y el número sin prefijo de país.** El desvío incondicional estándar es `*21*` (`*67*` es en ocupado), pero `*67*` es el que funciona con el operador de Víctor: no cambiarlo sin probar en dispositivo.

## 3. Servidor (VPS)

```
Asterisk [from-zadarma]
  └── Stasis(manolo-ari)
        └── manolo_ari.py (ARI 127.0.0.1:8088 + ExternalMedia UDP 127.0.0.1:7000)
              ├── RTP/mulaw por UDP, VAD por energía (barge-in: 800 ms de gracia + 3 frames)
              ├── STT: Deepgram Nova-2 (batch)
              ├── LLM: Groq `qwen/qwen3.8-27b`, con historial de conversación real
              ├── Personaje al azar por llamada (`personas/*.txt`): Manolo, Paquita o Patxi
              └── TTS: voz premium del personaje (µ-law 8 kHz directo) → reserva Edge (vía ffmpeg) → RTP
```

- **Plan B del Modo 3** (si cae TTS, Groq o Deepgram) y **healthcheck** cada 6 h con aviso por email: `.claude/rules/vps-backend.md`.
- **Lista negra externa** (fase 1 en producción desde el 29/11/2026, la app aún no la usa). Recoge las denuncias recientes de TelefonoSpam; el ranking (`/top-spam`) devuelve 0 números desde el 05/12 (causa sin determinar) y es secundario. Los bloqueos se detectan y se respetan, nunca se evaden (ADR-002). `listas_externas.py` + `manolo-listas.timer` a diario, `listas.db`, `GET /blacklist`. Spec `docs/specs/lista-negra-externa.md`, ADR-001 en `docs/decisions.md`; endpoints y variables `LISTAS_*` en `.claude/rules/vps-backend.md`.
- **"Consultar" del historial** (en producción desde el 06/12/2026): dato del Registro de Numeración de la CNMC (`numeracion.py` + `manolo-numeracion.timer`, `GET /consulta/<n>`, sin enviar el número a nadie) y enlaces a tellows, ListaSpam, spamcalls y Google en el navegador del usuario. Spec `docs/specs/consultar.md`.
- **Extranjeros** (en el APK del 25/12/2026, probado en los dos móviles; no consta aún una llamada real desde un número extranjero): interruptor en "Filtros", apagado por defecto, que bloquea sin aviso a los que no están en contactos ni en un país permitido. En los modos 2 y 3 se bloquea **sin rechazar**: rechazar activa el desvío `*67*` y acabaría en Manolo. Orden de decisión en `FiltroLlamadas.java`. Spec `docs/specs/extranjeros.md`.
- **Números en forma canónica** (en producción desde el 25/12/2026): españoles, 9 cifras; extranjeros, `+` y prefijo. Lo aplican por separado `NumeroTelefono.java`, `normalizarNumero()` y el servidor: si cambia uno, cambian los tres.
- **Pantallas y tema día/noche** (probado en dispositivo el 25/12/2026): los colores solo se escriben en `src/theme/paleta.ts` (un test lo comprueba). `src/utils/ordenFiltros.ts` repite el orden de `FiltroLlamadas.decidir()`: si cambia uno, cambia el otro. Iconos: fuente en `datos-compartidos/fonts` (`@expo/vector-icons` saldría en blanco, `build-fresh.sh` no copia fuentes). Specs `docs/specs/ajustes-y-tema.md` e `inicio.md`.
- **API de control:** `control_api.py` en `https://manolo.bitxodev.com` (Cloudflare → NPM → Flask en el bridge Docker). El 5000 **no** se abre a Internet. Endpoints, exposición y lección 4: `.claude/rules/vps-backend.md`.
- ⚠️ **Problema conocido, LaLiga:** durante los partidos los operadores bloquean IPs de Cloudflare y el móvil no llega a la API (el Historial avisa "Servidor: sin respuesta en 5 s"). **Los cambios de modo tampoco llegan**: la app lo avisa y hay que repetirlos. Se usa VPN esos días. Cloudflare se queda: oculta la IP del VPS y aplica el rate limit, también a las otras apps del dominio.
- **Mensaje fijo:** `/usr/share/asterisk/sounds/es` y `lang='es'` explícito: `.claude/rules/vps-backend.md`.
- **Legacy en disco, sin uso:** `manolo_agi.py` (el dialplan ya no lo referencia) y `whisper_server.py` (parado y deshabilitado; `manolo_ari.py` no lo menciona). Se conservan por si se recablean.
- ⚠️ Degradación silenciosa de `BackendSyncService.ts`: `.claude/rules/services.md`.

**Configuración externa (fuera del repo; si se pierde, los Modos 2/3 dejan de funcionar):**

| Servicio | Dónde | Qué |
| --- | --- | --- |
| **Zadarma** | `CLAUDE.local.md` | Reenvío de entrantes → VPS por SIP. Número, SIP Login y External Server |
| **VPS — SIP** | `CLAUDE.local.md` | 5060/udp abierto solo a las 6 subnets de Zadarma |
| **VPS — API** | `CLAUDE.local.md` | Proxy Host de NPM, regla UFW del bridge, `CONTROL_API_BIND` |
| **Deepgram** | `api.deepgram.com` | Único STT, verificado sobre el audio real del ExternalMedia (RTP/mulaw 8 kHz). $200 de crédito gratuito. Sin proveedor alternativo: 2 errores seguidos → plan B |
| **ElevenLabs** | `api.elevenlabs.io` | Voces de Paquita y Patxi (`eleven_flash_v2_5`, voz diseñada: las de la biblioteca no se pueden usar por API en el plan gratis). Sí da lo que queda: `/v1/user/subscription` |
| **Cartesia** | `api.cartesia.ai` | Voz de Manolo si `TTS_PROVIDER=cartesia` (~800 ms por respuesta, medido el 24/10/2026). De pago por créditos; sin créditos, Edge hasta `CARTESIA_DIA_RENOVACION`. No documenta endpoint de saldo ni el código de "sin créditos" |
| **Edge TTS** | `speech.platform.bing.com` | Voz de reserva de Cartesia (o la única con `TTS_PROVIDER=edge`), sin clave. Se rompe cuando Microsoft cambia el protocolo: `pip install -U edge-tts` en el venv. Si cae también, mensaje fijo |
| **Groq** | `api.groq.com` | LLM de Manolo. Si falla, frase de emergencia. Sin proveedor alternativo |

**Datos reales** (IP, puerto y usuario SSH, login SIP, `pjsip.conf`, subnets UFW, rutas de despliegue): `CLAUDE.local.md`, que **no se versiona** porque el repo es público. Backup en el repo privado `claude-config`, ruta `projects/call-spam-ia-blocker/`.

## 4. Variables de entorno (sin valores)

**App** (`.env` local; las claves de IA nunca van aquí):

| Variable | Para qué |
| --- | --- |
| `EXPO_PUBLIC_VPS_URL` | URL pública de `control_api.py`. `https` obligatorio: el release de Android bloquea el tráfico en claro |
| `EXPO_PUBLIC_CONTROL_API_TOKEN` | Igual que `CONTROL_API_TOKEN` del VPS |

⚠️ **El token acaba dentro del APK:** `EXPO_PUBLIC_*` se incrusta en el bundle al compilar, y cualquiera con el APK puede sacarlo (así acabaron las claves de Gemini y ElevenLabs en el historial de git). Aceptable mientras la app no se distribuya. Solución: punto 1 del roadmap. Rotación: `docs/runbooks/rotar-token.md`.

**VPS** (`<BRIDGE_DIR>/.env`, `chmod 600`):

| Variable | Para qué | Si falta |
| --- | --- | --- |
| `ARI_USER` (defecto `manolo`), `ARI_PASSWORD` | `manolo_ari.py` | no atiende ninguna llamada de los Modos 2 y 3 |
| `GROQ_API_KEY`, `DEEPGRAM_API_KEY` | `manolo_ari.py` | Modo 3 en plan B (frase de emergencia / mensaje fijo) |
| `CONTROL_API_TOKEN`, `CONTROL_API_BIND` | `control_api.py` | todo 401 / Flask en loopback |
| `TTS_PROVIDER` | `cartesia` = voz premium de cada personaje; `edge` = todos con Edge (vuelta atrás) | `edge` |
| `PERSONAJE` | `aleatorio`, `manolo`, `paquita` o `patxi` | `aleatorio` |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | voz de Paquita; la clave con permisos TTS, Voices (lectura) y User (lectura) | Paquita salta a su reserva en cada llamada |
| `PAQUITA_VOZ_RESERVA` | voz de Edge de Paquita si cae ElevenLabs | `es-ES-ElviraNeural` |
| `PATXI_VOICE_ID`, `PATXI_VOZ_RESERVA` | voz de ElevenLabs de Patxi (misma cuenta y clave) y su reserva de Edge | la voz diseñada de Patxi; `es-ES-AlvaroNeural` |
| `CARTESIA_API_KEY`, `CARTESIA_VOICE_ID` | voz principal con `TTS_PROVIDER=cartesia` | cada llamada salta a Edge (`FALLBACK: Cartesia`) |
| `CARTESIA_SPEED` | velocidad, 0.6-1.5 | `1.0` (fuera de rango, también) |
| `CARTESIA_DIA_RENOVACION`, `ELEVENLABS_DIA_RENOVACION` | día en que cada uno renueva; sin créditos, la reserva de Edge hasta ese día | `1` |
| `CARTESIA_ADMIN_API_KEY`, `CARTESIA_CREDITOS_MES` | aviso de saldo por debajo del 20 % en el healthcheck (opcional) | sin aviso de saldo; el de "agotado" sigue |
| `TTS_VOICE`, `TTS_RATE`, `TTS_PITCH` | voz de Edge de Manolo (reserva de Cartesia); rate y pitch valen para los dos | `es-ES-AlvaroNeural`, `-8%`, `-4Hz` |
| `MAX_SEGUNDOS_SIN_PALABRAS`, `MAX_SEGUNDOS_ESCUCHA` | sin texto real del llamante en N s, despedida y colgar; tope de cada escucha aunque haya ruido de fondo | `20`, `15` |
| `MAX_CHARS_RESPUESTA` | límite duro por respuesta de cualquier personaje; corta en el último `.?!` | `180` |
| `ALERT_EMAIL_FROM`, `ALERT_EMAIL_TO` | remitente y destino del healthcheck | no hay email (no guarda el estado y reintenta) |
| `ALERT_EMAIL_PASSWORD` | contraseña de aplicación de Google, sin espacios (`docs/runbooks/healthcheck-email.md`) | ídem |

Un `TTS_VOICE` mal escrito hace caer **todas** las llamadas del Modo 3 al mensaje fijo, y el email sugiere actualizar `edge-tts` aunque el fallo sea el nombre: revisar la variable primero.

## 5. Comandos

```bash
npm install

# Build debug: SIEMPRE build-fresh.sh (borra las cachés CMake .cxx que rompen fbjni)
./build-fresh.sh

# Copiar el APK a ~/Downloads con fecha
./copy-apk.sh <descripcion>

# Instalar por adb (sin adb: pasar el APK al teléfono y abrirlo)
adb install android/app/build/outputs/apk/debug/app-debug.apk

npx tsc --noEmit

# Tests de la app (Vitest) y del backend (unittest; simula las dependencias del VPS)
npm test
python3 -m unittest discover -s vps_backend/tests -v

# Logs del dispositivo
adb logcat | grep -E "SpamBlocker|CallAccessibility|AnswerHangup|CallForwarding|CallStateReceiver|CallScreening"
adb logcat *:E

adb pair <ip>:<puerto-de-emparejamiento>    # adb inalámbrico; el código lo muestra el teléfono
adb connect <ip>:<puerto-de-depuración>      # distinto del de emparejamiento
```

Estado del desvío en el operador: marcar `*#67#` en el teclado del teléfono.

⚠️ **Antes de probar, mirar el sello en Ajustes (engranaje de Inicio):** debe llevar la hora del último `./build-fresh.sh` y decir "JS del APK". Si dice "JS de Metro/caché", las pantallas no son las del APK.

**Runbooks:** desplegar en el VPS → `docs/runbooks/despliegue-vps.md` · probar el plan B y el email → `docs/runbooks/pruebas-fallback.md` · contraseña de Gmail → `docs/runbooks/healthcheck-email.md` · rotar el token → `docs/runbooks/rotar-token.md`.

## 6. Reglas de trabajo (no negociables)

1. **Una tarea a la vez.** No empezar la siguiente hasta que la anterior esté verificada en el dispositivo.
2. **Leer antes de tocar.** Cada archivo completo antes de modificarlo; los `.java` especialmente, la lógica no es obvia por el nombre.
3. **`npx tsc --noEmit` tras cada cambio TypeScript.** Error de tipo = parar y corregir.
4. **No sustituir `CallAccessibilityService`; no borrar `.java` sin verificar referencias; no tocar `/android/` sin avisar.** Detalle en `.claude/rules/android-calls.md`.
5. **Todo cambio en la capa de llamadas se verifica en dispositivo real.** Que compile no dice nada sobre si la llamada se cuelga: la prueba es una llamada de verdad.
   Dispositivos: **Samsung Galaxy Note 20** — principal, donde se instala y prueba la app; **Pixel 8** (GrapheneOS) — secundario, simula al spammer.
6. **Instalar el APK encima, sin desinstalar.** Desinstalar borra los permisos concedidos.
7. **Conventional Commits** cuando Víctor pida commitear: `feat:` / `fix:` / `refactor:` / `docs:` / `chore:` / `test:`.

**Lo que no se toca:**

- `CallAccessibilityService` (regla 4) y el USSD `*67*` (sección 2).
- El puerto 5000: nunca `ufw allow 5000/tcp`. "El servicio está arriba" no significa "es alcanzable": comprobarlo desde fuera del host (lección 4, `.claude/rules/vps-backend.md`).
- La rama `claude/modo1-optimized-01KAWsdwPsM88H55dEWN8Xqf`: **no borrar y nunca `git merge`** (solo cherry-pick en una rama nueva). Qué se puede rescatar y qué no: `docs/ramas-rescate.md`.
- `master`: abandonada desde agosto 2025 y contenida en `dev`; se conserva como archivo. `dev` es la rama por defecto.

**Valores hardcodeados:** los de la app en `.claude/rules/android-calls.md`; los del VPS en `.claude/rules/vps-backend.md`.

**Lecciones:** 1, 3 y 4 en `.claude/rules/vps-backend.md`; 2 en `.claude/rules/android-calls.md`; "UFW y Docker" en `projects/bitxodev-vps/CLAUDE.md` del repo privado `claude-config` (afecta a todo el VPS).

## 7. Deuda técnica (verificada en código)

### Crítica

- [ ] **Una sola llamada concurrente en `manolo_ari.py`.** Puerto UDP fijo (7000) + estado global: con dos llamadas simultáneas la segunda pisa a la primera. Es el bloqueante real para cualquier uso más allá del propio Víctor.

### Importante

- [ ] **Residuos IVR on-device:** `IVRAudioPlayer.java` (referenciado en `CallAccessibilityService`) e `IVRMessageHelper.java` (en `CallStateReceiver`). Ya no reproducen nada porque el MP3 no se genera, pero compilan. Borrarlos exige limpiar esas 3 referencias primero.
- [ ] **6 permisos residuales en `AndroidManifest.xml`:** `BIND_INCALL_SERVICE`, `BIND_TELECOM_CONNECTION_SERVICE`, `CONTROL_INCALL_EXPERIENCE`, `MODIFY_AUDIO_SETTINGS`, `MODIFY_PHONE_STATE`, `MODIFY_AUDIO_ROUTING`. Los services que los usaban (`SpamCallService`, `DialerActivity`, `InCallActivity`) ya no están en el manifest: los permisos asustan al usuario sin aportar nada.
- [ ] **Cobertura de tests mínima.** Vitest (251 casos): Inicio, cambio de modo, tema, orden de los filtros, historial, países, conversaciones, "Consultar", lista negra, `BackendSyncService`, permisos, logs, sello. `unittest` (286, con Flask): plan B, voces, personajes, healthcheck, lista externa, conversaciones, registro de la CNMC, topes de escucha. JUnit (47): orden de decisión del filtro, extranjeros, forma canónica de los números, prefijo 400, notificaciones, logs. Sin cobertura: el resto de la capa de llamadas (Java), parte de `manolo_ari.py` y `control_api.py`. JUnit/Robolectric sobre Expo es caro y no habría cazado ninguno de los fallos reales (lección 2, el deadlock ARI, el Modo 2 con Manolo), que salen en dispositivo: la regla 5 sigue siendo el gate.
- [ ] **Latencia por turno a medio instrumentar.** El TTS ya deja `TTS Cartesia: N ms` / `TTS Edge: N ms` en el log; STT, LLM y el total del turno siguen sin medirse.
- [ ] **`scripts/check-secrets.sh` no es fiable como gate.** Marca como "posible secreto" el texto de este fichero que describe el problema, referencias a `process.env.EXPO_PUBLIC_*` y nombres de variable. Y falla con `/dev/tty: No such device or address` en entornos no interactivos, cayendo a modo advertencia sin bloquear.

### Menor

- [ ] Typo en el nombre del repo: `Bolcker` → `Blocker`.

## 8. Roadmap

En orden de prioridad; el detalle está en la sección 7.

1. **Token fuera del APK (`EncryptedSharedPreferences`).** Campo en Ajustes donde se pega el token una vez, guardado cifrado vía módulo nativo: deja de estar en el APK y en el repo, y rotarlo no exige recompilar. Coste: un `TextInput`, dos métodos en Java y leerlo desde `BackendSyncService`.
2. **Asignación dinámica de puertos UDP en `manolo_ari.py`.**
3. **Medir latencia por turno** (audio → STT → LLM → TTS → primer RTP de vuelta).
4. **Limpiar residuos IVR** y después los 6 permisos del manifest.
5. **Arreglar o retirar `scripts/check-secrets.sh`.**
6. **Orden del flujo de verificación: que los contactos ganen a los premium.** En `FiltroLlamadas.decidir()` el orden real es blacklist → oculto/privado → prefijos premium y call center → contactos → prefijo 400 → extranjeros → Modo Radical, así que un contacto con un 900 se bloquea. Mover los premium detrás de contactos, también en `ordenFiltros.ts`; toca el núcleo de decisión de spam, así que prueba en dispositivo.

### Pendiente de revisar

- [ ] **Lista negra externa, fase 2 (la app).** Revisar una semana de datos de `listas.db` (desde el 29/11/2026) y decidir: umbral de 10 denuncias (a 06/12 hay 0 activos nuevos, casi todo con 1-3), si TelefonoSpam sirve de fuente y qué hacer con `/top-spam`. Spec `docs/specs/lista-negra-externa.md`.

### Próxima ronda — Manolo

- [ ] **Roberto, cuarto personaje.** "El Indeciso Eterno": su prompt está en `git show 1a6dd0b^:src/services/GeminiServices.ts` (clave `indeciso`). Añadirlo es un `personas/roberto.txt` y una entrada en `PERSONAJES`.
- [ ] **Saludo pregrabado en caché.** El saludo es siempre el mismo: sintetizarlo una vez y guardarlo quita la latencia del primer turno y no gasta créditos de Cartesia en cada llamada.
- [ ] **TTS en streaming.** Hoy se espera al audio completo antes de mandar el primer RTP. Con streaming (Cartesia por WebSocket) Manolo empezaría a hablar antes.
- [ ] **El plan B de Deepgram saltó en la primera frase, no en la segunda.** Hipótesis por verificar en el log: una pausa de más de `SILENCE_MS_TO_CLOSE_TURN` (600 ms) dentro de la frase la parte en dos turnos, y cada uno cuenta un error. Mirar si `STT Deepgram falló (1/2)` y `(2/2)` llegan con milisegundos de diferencia.
- [ ] **`MAX_TURNOS = 8` corta conversaciones que van bien.** Subirlo o limitar por tiempo (unos 5 minutos de llamada).
- [ ] **Coherencia de Manolo.** Está sordo del oído derecho: que lo mantenga toda la llamada.

### Mejoras menores — app

- [ ] **La notificación "Pasar a Manolo" desaparece a los ~3 tonos** y no queda en la barra (Note 20, One UI). Funciona mientras se ve. Opciones si molesta: `CallStyle` o aviso a pantalla completa.

Ideas valoradas y descartadas por riesgo: `docs/ideas-descartadas.md`. Completados: `HISTORIAL.md`.
