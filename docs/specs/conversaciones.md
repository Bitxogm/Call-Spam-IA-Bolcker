# Spec — Ver la conversación de cada llamada

> Estado: **en producción desde el 03/12/2026**, probada en el Note 20.
> Cambios de la revisión: lo del llamante sí va al log (con journald limitado a 30 días) y un botón "💬 Conversación" en la tarjeta, en vez de hacerla pulsable entera.

## 1. Objetivo

Que en el Historial de la app se pueda abrir una llamada atendida por el servidor y leer **lo que oyó quien llamó y lo que dijo**:

- el saludo del personaje, sus respuestas y su despedida;
- lo que dijo el llamante, también cuando no dijo nada;
- los saltos del plan B.

Solo texto, nunca audio. Se borra solo a los 30 días.

### Fuera de alcance

- Grabar o guardar audio.
- Buscar dentro de las conversaciones, exportarlas o compartirlas.
- Ver una llamada **mientras está en curso**: la conversación se guarda al colgar.
- Las llamadas de antes de este cambio: no tienen conversación guardada.

## 2. Qué se guarda (servidor, `manolo_ari.py`)

Cada llamada del **Modo 3** lleva en memoria (`CallState.turnos`) una lista de turnos, en orden:

```json
{ "quien": "patxi", "tipo": "saludo", "texto": "¿Sí? ¿Quién es? Espera, que estoy con la perra… ¿Quién llama?",
  "hora": "2026-12-02T10:15:03+00:00", "segundo": 1, "interrumpido": false }
```

- **`quien`**:
  - `llamante`;
  - la clave del personaje (`manolo`, `paquita`, `patxi`);
  - `sistema`, para los saltos del plan B.
- **`tipo`**: dice de dónde sale cada turno.
- **`hora`**: ISO UTC con offset, como el call log.
- **`segundo`**: segundos desde que empezó la llamada. Lo usa la app para "Colgaron sin decir nada (N s)".
- **`interrumpido`**: solo en las frases del personaje (sección 2.2).

### 2.1 Tipos de turno

| `quien` | `tipo` | `texto` | Cuándo |
| --- | --- | --- | --- |
| personaje | `saludo` | La frase fija del personaje | Al empezar a sonar el saludo |
| llamante | `voz` | La transcripción de Deepgram | Turno con palabras |
| llamante | `silencio` | `(silencio)` | Deepgram devuelve vacío: hubo ruido o voz, pero sin palabras |
| llamante | `no_transcrito` | `(no se pudo transcribir)` | Deepgram dio error (cuenta para el plan B) |
| llamante | `no_transcrito` | `(fin de la conversación)` | Se pasó de `MAX_TURNOS`: ese audio no se transcribe y va la despedida |
| personaje | `respuesta` | Lo que generó Groq | Al empezar a sonar |
| personaje | `emergencia` | `FRASE_EMERGENCIA` | Groq falló y suena la frase de emergencia |
| personaje | `despedida` | La frase fija | Al empezar a sonar: tras `MAX_SILENCIO` silencios seguidos o al pasar de `MAX_TURNOS` |
| sistema | `voz_reserva` | `Voz de reserva (Cartesia falló)` | `registrar_salto()`: sigue el personaje con su voz de Edge |
| sistema | `mensaje_fijo` | `Mensaje fijo y colgar (Deepgram falló)` | `activar_plan_b()`: suena `fixed_spam_message` |

### 2.2 "Exactamente lo que oyó": cuándo se anota el personaje

Las frases del personaje se anotan **cuando empiezan a sonar**: en `play_response()`, después de sintetizar y antes del primer paquete RTP. No se anotan al generarlas.

- **Si la síntesis falla** (salta al mensaje fijo), la frase no se oyó y no se anota. Queda el turno `sistema/mensaje_fijo`.
- **Si se cancela mientras suena**, el turno se marca `"interrumpido": true` y la app lo muestra como "(cortado)". Pasa en dos casos:
  - un barge-in: el llamante habla encima;
  - el llamante cuelga a media frase. Se detecta en `on_stasis_end` con la tarea de TTS aún viva.
- **Lo que no se sabe es en qué palabra se cortó.** El texto se guarda entero, con la marca. Saberlo exigiría contar los paquetes RTP enviados, y no compensa.

### 2.3 El Modo 2

Una llamada en Modo 2 no guarda turnos. La ruta (sección 4) la reconoce por el `modo` del call log y la app muestra "Mensaje fijo del Modo 2: no hay conversación".

### 2.4 Log del servidor

- **Saludo y despedida**, con su texto: `Patxi (saludo): ¿Sí? ¿Quién es?…` y `Patxi (despedida): ¿Oiga?…`. Hoy solo se ve `TTS ElevenLabs: N ms`. Las respuestas de Groq ya se registran: `Patxi (Groq): …`.
- **Lo que dice el llamante también va al log**, para diagnosticar: `STT Deepgram: <texto>`, y `STT Deepgram: (silencio)` si viene vacío. Hoy no se escribe: es una línea nueva.
- **El journal se limita a 30 días**, el mismo plazo que las conversaciones: `MaxRetentionSec=30day` en `/etc/systemd/journald.conf.d/retencion.conf`. Va en el `DEPLOY`.
  - Afecta a **todo** el journal del VPS, no solo a `manolo_ari`. A ninguno de sus servicios le hace falta más de 30 días de log.
  - Si `CONVERSACIONES_DIAS` cambia, conviene cambiar también este valor.
- Al guardar: `Conversación guardada: <id> (N turnos)`.

## 3. Dónde se guarda y cuándo se borra

**Un fichero JSON por llamada** en `/root/ai_bridge/conversaciones/<id>.json`, escrito una sola vez al colgar (`on_stasis_end`), de forma atómica (`.tmp` + `os.replace`, como `call_log.json`).

**Por qué no SQLite**, a diferencia de `listas.db`:

- se escribe una vez por llamada y se lee por id; nunca hay consultas entre llamadas;
- `manolo_ari.py` mueve audio en tiempo real en el mismo bucle de eventos, y un fichero que se escribe en un hilo aparte (`asyncio.to_thread`) no lo toca;
- borrar es borrar ficheros;
- es el mismo patrón que `call_log.json`, que ya leen los dos procesos.

```json
{
  "id": "1764670503.42",
  "numero": "600000565",
  "modo": "AI",
  "personaje": "patxi",
  "inicio": "2026-12-02T10:15:02+00:00",
  "fin": "2026-12-02T10:16:10+00:00",
  "duracion_segundos": 68,
  "plan_b": "ElevenLabs",
  "turnos": [ … ]
}
```

- **`id`:** el `channel_id` de Asterisk, el mismo del call log. Antes de usarlo como nombre de fichero se valida con `^[A-Za-z0-9._-]{1,64}$`: así no se puede salir del directorio.
- **Borrado automático:** a los **`CONVERSACIONES_DIAS`** días (`.env`, por defecto **30**), contando desde `inicio`.
  - **`manolo_ari.py`** borra las caducadas al arrancar y después de guardar cada llamada, en un hilo aparte.
  - **La ruta no sirve una caducada aunque el fichero siga ahí**, porque si no entran llamadas nadie la borra. Para el usuario, a los 30 días ya no existe.
- **Tamaño:** como mucho 8 turnos de unos 180 caracteres, menos de 5 KB por llamada.

## 4. API (`control_api.py`)

`GET /call_log/<id>/conversacion`, con `requiere_token` (cabecera `X-API-Key`) como el resto.

| Caso | Código | Cuerpo |
| --- | --- | --- |
| Hay conversación y no ha caducado | 200 | El JSON de la sección 3 |
| Llamada del Modo 2 (según el call log) | 200 | `{ "id", "modo": "FIXED", "turnos": [], "duracion_segundos", … }` |
| `id` con caracteres no válidos | 400 | `{ "status": "error", "message": "id no válido" }` |
| Modo 3 sin fichero: llamada anterior al cambio, aún en curso o el servidor se cayó a mitad | 404 | `{ "motivo": "sin_conversacion" }`, o `"en_curso"` si el call log la marca `activa` |
| Ha pasado de `CONVERSACIONES_DIAS` | 404 | `{ "motivo": "caducada" }` |
| Sin token | 401 | Como el resto |

**`DELETE /call_log`** (el "Borrar Todo" de la app) borra también **todas** las conversaciones y devuelve `{ "borradas": N, "conversaciones_borradas": M }`.

## 5. App

### Historial

- **Botón "💬 Conversación"** en las tarjetas del servidor, junto a "Consultar" y "Bloquear". Abre la pantalla nueva `Conversacion` con el `id` del call log. La tarjeta en sí no se hace pulsable, y las locales no llevan el botón.
- Para eso, la fila del historial guarda los datos de la llamada del servidor: `HistoryRow.servidor = { id, modo, personaje, plan_b, duracion }`. Hoy `filaServidor()` los descarta.

### Pantalla `Conversacion`

- **Cabecera:** personaje, número, fecha y hora local (como el historial), duración y plan B si lo hubo ("voz de reserva", "mensaje fijo"), con las mismas etiquetas que `etiquetaServidor()`.
- **Burbujas:**
  - **el personaje** a la izquierda, con su nombre;
  - **el llamante** a la derecha;
  - **`(silencio)` y `(no se pudo transcribir)`** en gris y cursiva;
  - **los turnos de `sistema`**, centrados, como un aviso pequeño;
  - **"(cortado)"** tras el texto de un turno interrumpido.
- **El llamante no habló** (ningún turno `llamante/voz`): se ve el saludo y debajo **"Colgaron sin decir nada (N s)"**, con N = `duracion_segundos`.
- **Casos sin conversación:**

| Caso | Texto |
| --- | --- |
| No llega al servidor (timeout, sin red, **bloqueo de LaLiga**) | "📵 No se pudo contactar con el servidor (¿bloqueo de LaLiga?). La conversación sigue guardada; prueba más tarde o con VPN." y un botón **Reintentar** |
| 401 | "🔑 El servidor rechazó el token de la app." |
| `en_curso` | "La llamada sigue en curso: la conversación aparece al colgar." |
| `sin_conversacion` | "No hay conversación guardada: la llamada es anterior a esta función, o el servidor se reinició durante la llamada." |
| `caducada` | "Las conversaciones se borran a los 30 días." |
| Modo 2 | "Mensaje fijo del Modo 2: no hay conversación." |

- **Nunca se queda en blanco:** mientras carga, "Cargando conversación…"; después, la conversación o uno de esos textos.

### Servicio

- `backendSyncService.getConversacion(id)` usa el mismo cliente y timeout de 5 s.
- **Devuelve un resultado con su tipo, no `[]`:** `{ ok: true, datos }` o `{ ok: false, motivo: 'sin_red' | 'token' | 'en_curso' | 'sin_conversacion' | 'caducada' | 'error' }`.
- Aquí la degradación silenciosa de `BackendSyncService` (`.claude/rules/services.md`) **no** vale: una pantalla vacía es justo lo que hay que evitar.

### "Borrar Todo"

- Ya llama a `DELETE /call_log`. Basta con que el servidor borre también las conversaciones.
- El texto de confirmación pasa a decir "…y las conversaciones guardadas en el servidor".
- Si el servidor no responde, el aviso actual ya dice que lo del servidor sigue ahí. Se añade "y sus conversaciones".

## 6. Criterios de aceptación

1. **Dado** una llamada en Modo 3 en la que hablo dos veces, **cuando** cuelgo y pulso "💬 Conversación" en su tarjeta, **entonces** veo el saludo, mis dos frases, las dos respuestas y, si llegó, la despedida, en ese orden.
2. **Dado** una llamada en la que no digo nada, **cuando** la abro, **entonces** veo el saludo y "Colgaron sin decir nada (N s)".
3. **Dado** que hablo encima del personaje, **cuando** la abro, **entonces** esa respuesta sale con "(cortado)".
4. **Dado** que ElevenLabs falla a mitad de llamada, **cuando** la abro, **entonces** sale el aviso "Voz de reserva (ElevenLabs falló)" en el punto exacto en que pasó.
5. **Dado** que la app no llega al servidor, **cuando** pulso "💬 Conversación", **entonces** veo el aviso de "No se pudo contactar con el servidor" y el botón Reintentar, no una pantalla vacía.
6. **Dado** una conversación de hace 31 días, **cuando** la pido, **entonces** la API devuelve 404 `caducada`, aunque el fichero no se haya borrado todavía.
7. **Dado** que pulso "Borrar Todo" con el servidor accesible, **cuando** pido una conversación anterior, **entonces** ya no existe.

## 7. Tests previstos

**Python (`unittest`, con las dependencias simuladas como hoy):**

- **Turnos:**
  - el saludo se anota al empezar a sonar, no si la síntesis falla;
  - una respuesta, la frase de emergencia y la despedida, cada una con su `tipo`;
  - `(silencio)` con la transcripción vacía; `(no se pudo transcribir)` con un `STTError`; `(fin de la conversación)` al pasar de `MAX_TURNOS`;
  - `interrumpido` con un barge-in (la tarea de TTS cancelada) y al colgar a media frase;
  - `voz_reserva` (desde `registrar_salto`, una vez por pieza) y `mensaje_fijo` (desde `activar_plan_b`).
- **Log:** el saludo y la despedida salen con su texto; lo del llamante sale como `STT Deepgram: …` o `(silencio)`.
- **Guardado:**
  - un fichero por llamada al colgar, atómico y con todos los campos;
  - en el Modo 2 no se guarda nada;
  - se escribe en un hilo aparte, sin bloquear el bucle.
- **Borrado:** se borran las de más de `CONVERSACIONES_DIAS`, al arrancar y tras cada llamada; un valor no válido en el `.env` deja 30.
- **API** (con Flask, que ahora se ejecuta en local):
  - 401 sin token;
  - 400 con un id como `../call_log` o con `/`;
  - 200 en Modo 3; 200 con `turnos: []` en Modo 2;
  - 404 `sin_conversacion`, `en_curso` y `caducada` (fichero presente pero viejo);
  - `DELETE /call_log` borra también las conversaciones y las cuenta.

**Vitest:**

- `filaServidor()` guarda `servidor.id`, `modo`, `personaje`, `plan_b` y la duración.
- `getConversacion()` devuelve cada `motivo` según la respuesta: timeout o red → `sin_red`, 401 → `token`, 404 con su motivo…
- Una función pura que prepara la pantalla:
  - burbujas por `quien`, "(cortado)" y los turnos de sistema;
  - "Colgaron sin decir nada (N s)" sin ningún `llamante/voz`, y no cuando sí habló;
  - el texto de cada caso sin conversación.

**En el dispositivo** (regla 5), del Pixel al Note 20 en Modo 3:

- una llamada hablando;
- una sin decir nada;
- una hablando encima del personaje;
- abrir una conversación sin red (modo avión), que debe mostrar el aviso.

## 8. Riesgos

| Riesgo | Mitigación |
| --- | --- |
| **Datos de terceros:** a Manolo también llega quien llama de buena fe mientras comunicas (el desvío es "si está ocupado"), y su voz queda transcrita | Solo texto, 30 días, solo por la API con token; borrar todo desde la app |
| **El journal guarda lo que dice el llamante y las respuestas de Groq** | `MaxRetentionSec=30day`: el mismo plazo que las conversaciones. "Borrar Todo" no borra el journal: lo de ahí se va a los 30 días |
| **`manolo_ari.py` se cae a mitad de llamada:** la conversación está en memoria y se pierde | Se acepta. La API responde `sin_conversacion` con su texto. Guardar turno a turno costaría escrituras en el bucle de audio |
| **El call log rota a las 50 llamadas:** una conversación puede sobrevivir a su tarjeta | La app solo llega a ella desde la tarjeta, y a los 30 días se borra igual |
| **Bloqueo del bucle de eventos** al escribir o borrar ficheros | `asyncio.to_thread`, una escritura por llamada |
| **"Lo que oyó" con barge-in:** no se sabe en qué palabra se cortó | Marca "(cortado)" y el texto entero; documentado en la sección 2.2 |
| **Transcripciones con errores de Deepgram** | Se muestra lo que entendió el servidor, que es lo que contestó el personaje. Es justo lo útil para revisar a Manolo |
| **`id` como nombre de fichero** | Expresión regular estricta y 400; test con `../` |
| **Una sola llamada a la vez** (deuda conocida, `call_state` global) | No empeora. Cuando se arregle, `turnos` ya va dentro de `CallState` |
| **Bloqueo de LaLiga** | Texto propio y Reintentar; nunca pantalla vacía |
| **Toca `manolo_ari.py` en pleno camino del Modo 3** | Solo se añaden anotaciones a lo que ya pasa, sin cambiar el flujo. Tests de cada punto y prueba en el dispositivo antes de darlo por bueno |

## 9. Decisiones (aprobadas el 02/12/2026)

1. **Almacenamiento:** un fichero JSON por llamada, no SQLite (sección 3).
2. **Las frases del personaje se anotan al empezar a sonar**, con la marca "(cortado)" si se interrumpen (sección 2.2).
3. **Lo que dice el llamante se escribe también en el log** (`STT Deepgram: …`) para diagnosticar, con el journal limitado a 30 días.
4. Las llamadas anteriores a este cambio no tienen conversación: la pantalla lo dice.

## Prueba manual

1. Desplegar `manolo_ari.py` y `control_api.py` y añadir `CONVERSACIONES_DIAS=30` al `.env`.
2. Hacer las cuatro llamadas de prueba de la sección 7 y abrir cada una en la app (comprobar antes el sello del Dashboard).
3. En el VPS:
   - `ls /root/ai_bridge/conversaciones/`;
   - en `journalctl -u manolo_ari`, el saludo, la despedida y lo del llamante con su texto;
   - `journalctl --disk-usage` y que la configuración de journald tiene `MaxRetentionSec=30day`.
4. "Borrar Todo" y comprobar que el directorio queda vacío.
