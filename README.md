# Call Spam IA Blocker

Bloqueador de llamadas spam para Android con tres modos de operación, incluido un contestador con IA que entretiene al spammer.

**Repo:** https://github.com/Bitxogm/Call-Spam-IA-Bolcker &nbsp;|&nbsp; **Branch activo:** `dev`

---

## Modos de operación

| Modo | Descripción | Estado |
| --- | --- | --- |
| **Modo 1 — Answer+Hangup** | La app detecta spam, contesta y cuelga en menos de 1 segundo. El spammer no escucha nada. El teléfono sí suena brevemente. | ✅ Funcional |
| **Modo 2 — Mensaje fijo** | Desvío GSM al servidor vía USSD. El teléfono no suena. El spammer escucha un mensaje grabado. | ✅ Funcional |
| **Modo 3 — Contestador IA** | Igual que el Modo 2, pero contesta un personaje al azar (Manolo, Paquita o Patxi) con IA y voz propia, para tener al spammer ocupado el mayor tiempo posible. | ✅ Funcional |

---

## Funciones de la app

- **Bloqueo de spam:** lista negra, números ocultos, prefijos premium y de llamadas comerciales (400), contactos permitidos y Modo Radical (solo contactos).
- **Bloquear extranjeros** (apagado por defecto): los números de fuera que no están en tus contactos no suenan ni dejan aviso de llamada perdida, para que no devuelvas la llamada a uno de pago. Puedes permitir países concretos. No pasan al contestador y quedan en el Historial con su país.
- **Avisos en los modos 2 y 3:** una notificación por cada llamada que acaba en el servidor; al pulsarla se abre el Historial.
- **"Pasar a Manolo":** mientras suena una llamada que la app no ha filtrado, la notificación ofrece pasarla al contestador ("Pasar a Manolo") o pasarla y bloquearla ("Pasar y bloquear").
- **Historial:** llamadas bloqueadas en el teléfono y llamadas atendidas por el servidor, con qué personaje la atendió. Cada tarjeta lleva tres botones:
  - **🔍 Consultar:** abre una hoja con dos partes.
    - **Lo que dice el Registro de Numeración de la CNMC** sobre ese número: tipo, operador asignado, y si es de tarificación adicional o no consta asignado. Se consulta en el servidor, sin enviar el número a nadie.
    - **Cuatro enlaces** (tellows, ListaSpam, spamcalls y Google) que se abren en tu navegador con el número puesto. La primera vez sale un aviso de privacidad.
  - **🚫 Bloquear.**
  - **💬 Conversación** (llamadas del servidor): lo que oyó y dijo quien llamó, en burbujas. Solo texto; se borra a los 30 días.
- **Lista negra única:** lo bloqueado desde una llamada y lo de "Gestionar números" es la misma lista.
- **Inicio:** si todo está en orden y, si no, qué falla; el modo activo, que se cambia ahí mismo, y las últimas llamadas, con lo primero que dijo el spammer.
- **Filtros:** los interruptores de bloqueo y el orden en que se decide cada llamada, en una sola pantalla.
- **Ajustes** (engranaje de Inicio): tema de día, de noche o automático, permisos, segundos antes de colgar y logs.
- **Sello de compilación:** en Ajustes sale la fecha y hora del APK y si las pantallas vienen del propio APK.

---

## Arquitectura

```
MODO 1 (en el teléfono)
  Llamada entrante
    └── CallScreeningService + CallAccessibilityService detectan spam
          └── TelecomManager.acceptRingingCall() → endCall()

MODOS 2 Y 3 (en el servidor)
  Llamada entrante
    └── El operador desvía si está ocupado (USSD *67*) → Zadarma
          └── SIP → Asterisk en el VPS
                └── extensions.conf [from-zadarma] → Stasis(manolo-ari)
                      └── manolo_ari.py lee current_mode.json
                            ├── FIXED → reproduce el mensaje fijo y cuelga
                            └── AI → personaje al azar, por turnos:
                                  ├── audio RTP/mulaw por ExternalMedia, VAD por energía y barge-in
                                  ├── STT: Deepgram Nova-2
                                  ├── LLM: Groq qwen/qwen3.8-27b, con el historial de la conversación
                                  └── TTS: voz del personaje (Cartesia o ElevenLabs) → reserva Edge → RTP

APP ↔ SERVIDOR
  App → HTTPS (Cloudflare → Nginx Proxy Manager) → control_api.py (Flask), con X-API-Key
        cambiar de modo · historial · conversaciones · lista negra externa · "Consultar"
```

### Servidor (`vps_backend/`)

| Pieza | Qué hace |
| --- | --- |
| `manolo_ari.py` | Motor de los modos 2 y 3: ARI + ExternalMedia, STT, LLM, TTS, personajes y plan B si cae alguna pieza |
| `control_api.py` | API de control con token: modo, historial, conversaciones, lista negra externa y `GET /consulta/<n>` |
| `conversaciones.py` | Guarda en texto la conversación de cada llamada del Modo 3 y la borra a los 30 días |
| `healthcheck.py` + timer | Cada 6 h comprueba voces, Groq, Deepgram, servicios y datos, y avisa por email si algo cae |
| `listas_externas.py` + timer | Lista negra externa, fase 1: recoge a diario denuncias recientes de TelefonoSpam y los números que atienden los personajes. Respeta los bloqueos y nunca los evade. La app aún no la usa |
| `numeracion.py` + timer | Descarga a diario, si ha cambiado, el Registro de Numeración de la CNMC (datos abiertos) para "Consultar" |
| `personas/*.txt` | Prompt de cada personaje |

Detalle técnico, endpoints, variables de entorno y trampas conocidas: [CLAUDE.md](CLAUDE.md) y `.claude/rules/vps-backend.md`.

### Personajes del Modo 3

| Personaje | Voz principal | Reserva (Edge) |
| --- | --- | --- |
| Manolo | Cartesia | `TTS_VOICE` (por defecto `es-ES-AlvaroNeural`) |
| Paquita | ElevenLabs | `PAQUITA_VOZ_RESERVA` (por defecto `es-ES-ElviraNeural`) |
| Patxi | ElevenLabs | `PATXI_VOZ_RESERVA` (por defecto `es-ES-AlvaroNeural`) |

Cada llamada sale con un personaje al azar (`PERSONAJE=aleatorio`) o con uno fijo. Si cae la voz principal, el personaje sigue con su voz de reserva; si cae también, mensaje fijo. Ningún personaje admite ser una IA ni acepta o da datos.

---

## Stack tecnológico

| Capa | Tecnología |
| --- | --- |
| App Android | React Native (Expo) + Java |
| Detección de spam | `CallScreeningServiceImpl.java` y `CallAccessibilityService.java` |
| Desvío de llamadas | USSD vía `TelecomManager` → Zadarma (SIP) |
| Centralita en el VPS | Asterisk + pjsip + ARI |
| Contestador IA | Python: Deepgram (STT), Groq (LLM), Cartesia/ElevenLabs y Edge (TTS) |
| API de control | Flask (`control_api.py`) tras Cloudflare y Nginx Proxy Manager |
| Datos del servidor | JSON y SQLite en el directorio del servidor; nada de audio |
| Infraestructura | VPS Hetzner Ubuntu 24.04, servicios de systemd |

---

## Requisitos

### Todos los modos

- Android 9.0+ (API 28): la app se instala desde Android 7 (`minSdk` 24), pero colgar una llamada (`TelecomManager.endCall()`) exige Android 9
- Permisos: `READ_PHONE_STATE`, `ANSWER_PHONE_CALLS`, `READ_CONTACTS`, `READ_CALL_LOG`, `CALL_PHONE`, `POST_NOTIFICATIONS`
- App configurada como servicio de filtrado de llamadas (Call Screening) y con el servicio de Accesibilidad activado

### Modos 2 y 3 (además)

- Número Zadarma con reenvío al VPS por SIP
- VPS con Asterisk (ARI activo), Python 3.12 y un venv con las dependencias
- `.env` del servidor con las claves de Groq, Deepgram, las voces y el token de la API. Los nombres de las variables (sin valores) están en la sección 4 de [CLAUDE.md](CLAUDE.md)

---

## Instalación

### App

```bash
git clone https://github.com/Bitxogm/Call-Spam-IA-Bolcker.git
cd Call-Spam-IA-Bolcker
npm install
```

Crear `.env` en la raíz del proyecto:

```env
EXPO_PUBLIC_VPS_URL=https://tu-subdominio.tu-dominio.com
EXPO_PUBLIC_CONTROL_API_TOKEN=el-mismo-token-que-CONTROL_API_TOKEN-del-servidor
```

> Las claves de IA (Groq, Deepgram, voces) son del servidor y viven en su `.env`. La app solo lleva la URL de la API y su token. El token acaba dentro del APK: aceptable mientras la app no se distribuya (ver `CLAUDE.md`).

### Keystore de debug

`android/app/debug.keystore` no está en el repo. `build.gradle` lo necesita para firmar el APK de debug, así que en una máquina nueva hay que generarlo:

```bash
keytool -genkey -v -keystore android/app/debug.keystore \
  -storepass android -alias androiddebugkey -keypass android \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Android Debug,O=Android,C=US"
```

Compilar (siempre con `build-fresh.sh`, que limpia las cachés) y copiar el APK con fecha:

```bash
./build-fresh.sh
./copy-apk.sh descripcion
```

Instalar el APK **encima** de la app, sin desinstalar (desinstalar borra los permisos). Después, comprobar el sello en Ajustes.

### Servidor — modos 2 y 3

El código está en `vps_backend/` y corre en el VPS como servicios de systemd. Cómo se despliega, paso a paso y con copia de seguridad antes: [docs/runbooks/despliegue-vps.md](docs/runbooks/despliegue-vps.md).

- Los valores reales (servidor, puerto, usuario) no están en el repo, que es público.
- Las unidades de systemd y el inventario del servidor están en un repo privado de infraestructura, sin secretos.

### Tests

```bash
npm test
npx tsc --noEmit
python3 -m unittest discover -s vps_backend/tests
(cd android && ./gradlew :app:testDebugUnitTest)
```

Los tests de las rutas de la API necesitan Flask. Sin él se saltan: un venv con `pip install flask` los ejecuta todos.

---

## Costes

```
Zadarma número virtual Madrid:  €1.70/mes
Hetzner VPS:                    €4.51/mes
Llamadas entrantes Zadarma:     €0.00 (gratis)
──────────────────────────────────────────────
Total con VPS (Modos 2 y 3):    €6.21/mes
Solo Modo 1 (sin VPS):          €0.00/mes
```

Además, las voces de pago (Cartesia, ElevenLabs) y los créditos de Deepgram y Groq, según uso.

---

## Estructura del proyecto

```
Call-Spam-IA-Bolcker/
├── android/app/src/main/java/…/SpamBlockerApp/   ← capa nativa: filtrado, Modo 1, notificaciones, desvío USSD
├── src/
│   ├── screens/        ← pantallas (Inicio, Historial, Conversación, Filtros, Ajustes…)
│   ├── components/     ← hoja "Consultar", países permitidos, interruptor
│   ├── theme/          ← colores de día y noche
│   ├── services/       ← BackendSyncService (API del servidor), SQLite, módulos nativos
│   └── utils/          ← lógica pura con tests (historial, conversaciones, fuentes de "Consultar"…)
├── vps_backend/        ← servidor: manolo_ari.py, control_api.py, timers y sus tests
├── docs/
│   ├── specs/          ← especificaciones de cada función
│   ├── decisions.md    ← decisiones de arquitectura (ADR)
│   ├── runbooks/       ← despliegue, pruebas, token, email
│   └── ideas-descartadas.md
├── CLAUDE.md           ← contexto técnico completo
└── HISTORIAL.md        ← lo resuelto y por qué
```

---

## Documentación técnica

- **[CLAUDE.md](CLAUDE.md):** arquitectura detallada, variables de entorno, comandos, reglas de trabajo, deuda técnica y roadmap.
- **[HISTORIAL.md](HISTORIAL.md):** lo resuelto y por qué se hizo así.
- **[docs/specs/](docs/specs/):** especificación de cada función.
- **[docs/decisions.md](docs/decisions.md):** decisiones de arquitectura.

---

## Autor

**[@Bitxogm](https://github.com/Bitxogm)** — con asistencia técnica de Claude (Anthropic)

Issues y contribuciones bienvenidas en [GitHub Issues](https://github.com/Bitxogm/Call-Spam-IA-Bolcker/issues).

---

## Licencia

MIT — Copyright (c) 2026 Bitxogm
