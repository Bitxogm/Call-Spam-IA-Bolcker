---
paths: ["src/services/**"]
---

# Servicios de la app (src/services/) — trampas

- **`BackendSyncService.ts`** — cliente HTTP de `control_api.py`, con `X-API-Key` y timeout de 5 s en todo:
  - `syncMode()` y `getCallLog()` degradan en silencio (devuelven `[]`, no lanzan) para que la app siga usable sin VPS; un 401 sí se distingue en el log;
  - `getConversacion()` y `getConsulta()` **no** degradan en silencio: devuelven `{ ok: false, motivo }` (`sin_red`, `token`…), porque su pantalla tiene que decir por qué no hay nada (bloqueo de LaLiga)
- **`src/utils/fuentesConsulta.ts`** — las webs que "Consultar" abre en el navegador. Cambiar ahí, no en la pantalla. TelefonoSpam y QuiénLlama quedan fuera a propósito: publican los números buscados
- **`DatosServidor.ts`** — caché de lo que Inicio pide al servidor. Cloudflare corta a las 10 peticiones por minuto: no llamar a `BackendSyncService` directamente desde Inicio
