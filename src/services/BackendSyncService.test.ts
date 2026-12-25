import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import backendSyncService from './BackendSyncService';

// BackendSyncService no importa nada de react-native, así que se prueba directo.
// La URL y el token los inyecta vitest.config.ts por env.
const TOKEN = 'token-de-test';

const respuesta = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('getCallLog', () => {
  it('devuelve el array del servidor cuando responde 200', async () => {
    const registros = [{ id: 'x', numero: '900111222' }];
    fetchMock.mockResolvedValue(respuesta(200, registros));
    await expect(backendSyncService.getCallLog()).resolves.toEqual(registros);
  });

  it('devuelve [] con un 401 y lo distingue en el log', async () => {
    fetchMock.mockResolvedValue(respuesta(401));
    await expect(backendSyncService.getCallLog()).resolves.toEqual([]);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('401'),
    );
  });

  it('devuelve [] con un 500', async () => {
    fetchMock.mockResolvedValue(respuesta(500));
    await expect(backendSyncService.getCallLog()).resolves.toEqual([]);
  });

  it('devuelve [] si la red falla — el historial local debe seguir viéndose', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('timeout'), { name: 'AbortError' }));
    await expect(backendSyncService.getCallLog()).resolves.toEqual([]);
  });

  it('guarda el último error para que el Historial lo muestre', async () => {
    fetchMock.mockResolvedValue(respuesta(401));
    await backendSyncService.getCallLog();
    expect(backendSyncService.ultimoErrorCallLog).toBe('HTTP 401');

    fetchMock.mockRejectedValue(Object.assign(new Error('timeout'), { name: 'AbortError' }));
    await backendSyncService.getCallLog();
    expect(backendSyncService.ultimoErrorCallLog).toBe('sin respuesta en 5 s');

    fetchMock.mockResolvedValue(respuesta(200, []));
    await backendSyncService.getCallLog();
    expect(backendSyncService.ultimoErrorCallLog).toBeNull();   // se limpia al ir bien
  });

  it('si la respuesta no es una lista devuelve [] y lo dice', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { error: 'algo' }));
    await expect(backendSyncService.getCallLog()).resolves.toEqual([]);
    expect(backendSyncService.ultimoErrorCallLog).toContain('no es una lista');
  });

  it('manda la cabecera X-API-Key', async () => {
    fetchMock.mockResolvedValue(respuesta(200, []));
    await backendSyncService.getCallLog();
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['X-API-Key']).toBe(TOKEN);
  });
});

describe('getConversacion', () => {
  const conversacion = { id: '1764670503.42', modo: 'AI', personaje: 'patxi', turnos: [] };

  it('200: la conversación, pidiendo la ruta con el id y el token', async () => {
    fetchMock.mockResolvedValue(respuesta(200, conversacion));
    await expect(backendSyncService.getConversacion('1764670503.42'))
      .resolves.toEqual({ ok: true, datos: conversacion });
    const [url, opciones] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/call_log\/1764670503\.42\/conversacion$/);
    expect(opciones.headers['X-API-Key']).toBe(TOKEN);
  });

  it('codifica el id en la URL', async () => {
    fetchMock.mockResolvedValue(respuesta(200, conversacion));
    await backendSyncService.getConversacion('a/b');
    expect(fetchMock.mock.calls[0][0]).toContain('/call_log/a%2Fb/conversacion');
  });

  it('404: el motivo que dice el servidor', async () => {
    for (const motivo of ['en_curso', 'sin_conversacion', 'caducada']) {
      fetchMock.mockResolvedValue(respuesta(404, { motivo }));
      await expect(backendSyncService.getConversacion('x')).resolves.toEqual({ ok: false, motivo });
    }
  });

  it('404 con un motivo desconocido: sin_conversacion', async () => {
    fetchMock.mockResolvedValue(respuesta(404, { motivo: 'otro' }));
    await expect(backendSyncService.getConversacion('x')).resolves.toEqual({ ok: false, motivo: 'sin_conversacion' });
  });

  it('401: token', async () => {
    fetchMock.mockResolvedValue(respuesta(401));
    await expect(backendSyncService.getConversacion('x')).resolves.toEqual({ ok: false, motivo: 'token' });
  });

  it('sin red o timeout (bloqueo de LaLiga): sin_red, nunca una lista vacía', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(backendSyncService.getConversacion('x'))
      .resolves.toEqual({ ok: false, motivo: 'sin_red', detalle: 'sin respuesta en 5 s' });
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(backendSyncService.getConversacion('x')).resolves.toMatchObject({ ok: false, motivo: 'sin_red' });
  });

  it('500 o respuesta sin turnos: error con detalle', async () => {
    fetchMock.mockResolvedValue(respuesta(500));
    await expect(backendSyncService.getConversacion('x'))
      .resolves.toEqual({ ok: false, motivo: 'error', detalle: 'HTTP 500' });
    fetchMock.mockResolvedValue(respuesta(200, { id: 'x' }));
    await expect(backendSyncService.getConversacion('x')).resolves.toMatchObject({ ok: false, motivo: 'error' });
  });
});

describe('getConsulta', () => {
  const datos = { numero: '600000565', fuentes: [{ fuente: 'cnmc_registro', estado: 'ok' }] };

  it('200: las fuentes, pidiendo la ruta con el número y el token', async () => {
    fetchMock.mockResolvedValue(respuesta(200, datos));
    await expect(backendSyncService.getConsulta('600000565')).resolves.toEqual({ ok: true, datos });
    const [url, opciones] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/consulta\/600000565$/);
    expect(opciones.headers['X-API-Key']).toBe(TOKEN);
  });

  it('401: token; 500 o sin fuentes: error', async () => {
    fetchMock.mockResolvedValue(respuesta(401));
    await expect(backendSyncService.getConsulta('x')).resolves.toEqual({ ok: false, motivo: 'token' });
    fetchMock.mockResolvedValue(respuesta(500));
    await expect(backendSyncService.getConsulta('x')).resolves.toEqual({ ok: false, motivo: 'error', detalle: 'HTTP 500' });
    fetchMock.mockResolvedValue(respuesta(200, { numero: 'x' }));
    await expect(backendSyncService.getConsulta('x')).resolves.toMatchObject({ ok: false, motivo: 'error' });
  });

  it('sin red o timeout (bloqueo de LaLiga): sin_red', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(backendSyncService.getConsulta('x'))
      .resolves.toEqual({ ok: false, motivo: 'sin_red', detalle: 'sin respuesta en 5 s' });
  });
});

describe('clearCallLog', () => {
  it('devuelve true con un 200 y usa el método DELETE', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { status: 'success', borradas: 3 }));
    await expect(backendSyncService.clearCallLog()).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('DELETE');
    expect(String(url)).toMatch(/\/call_log$/);
    expect(init.headers['X-API-Key']).toBe(TOKEN);
  });

  it('devuelve false con un 401 — la pantalla debe avisar del borrado parcial', async () => {
    fetchMock.mockResolvedValue(respuesta(401));
    await expect(backendSyncService.clearCallLog()).resolves.toBe(false);
  });

  it('devuelve false si la red falla', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(backendSyncService.clearCallLog()).resolves.toBe(false);
  });
});

describe('syncMode', () => {
  it('manda el modo en el body y la cabecera X-API-Key', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { status: 'success', mode: 'FIXED' }));
    await backendSyncService.syncMode('FIXED');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/set_mode$/);
    expect(init.method).toBe('POST');
    expect(init.headers['X-API-Key']).toBe(TOKEN);
    expect(JSON.parse(init.body)).toEqual({ mode: 'FIXED' });
  });

  it('dice si le llegó al servidor', async () => {
    fetchMock.mockResolvedValue(respuesta(200, {}));
    expect(await backendSyncService.syncMode('AI')).toBe(true);
    fetchMock.mockResolvedValue(respuesta(500, {}));
    expect(await backendSyncService.syncMode('AI')).toBe(false);
    fetchMock.mockRejectedValue(new Error('sin red'));
    expect(await backendSyncService.syncMode('AI')).toBe(false);
  });
});

describe('getModo', () => {
  it('modo, token, error y sin red', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { mode: 'AI' }));
    expect(await backendSyncService.getModo()).toEqual({ tipo: 'ok', modo: 'AI' });
    fetchMock.mockResolvedValue(respuesta(200, { mode: 'otro' }));
    expect((await backendSyncService.getModo()).tipo).toBe('error');
    fetchMock.mockResolvedValue(respuesta(401, {}));
    expect((await backendSyncService.getModo()).tipo).toBe('token');
    fetchMock.mockResolvedValue(respuesta(429, {}));
    expect(await backendSyncService.getModo()).toEqual({ tipo: 'error', detalle: 'HTTP 429' });
    fetchMock.mockRejectedValue(new Error('sin red'));
    expect((await backendSyncService.getModo()).tipo).toBe('sin_red');
  });
});
