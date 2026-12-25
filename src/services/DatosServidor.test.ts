import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getModo: vi.fn(), getCallLog: vi.fn(), getConversacion: vi.fn() }));
vi.mock('./BackendSyncService', () => ({ default: api }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  api.getModo.mockResolvedValue({ tipo: 'ok', modo: 'AI' });
  api.getCallLog.mockResolvedValue([]);
});

describe('datosServidor', () => {
  it('una petición por minuto, salvo que se fuerce', async () => {
    const { datosServidor } = await import('./DatosServidor');
    await datosServidor();
    await datosServidor();
    expect(api.getModo).toHaveBeenCalledTimes(1);
    await datosServidor(true);
    expect(api.getModo).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(61_000);
    await datosServidor();
    expect(api.getModo).toHaveBeenCalledTimes(3);
  });
});

describe('adelanto', () => {
  it('no repite una conversación leída, pero reintenta si falló', async () => {
    const { adelanto } = await import('./DatosServidor');
    api.getConversacion.mockResolvedValueOnce({ ok: false, motivo: 'sin_red' });
    expect(await adelanto('1')).toBeNull();
    api.getConversacion.mockResolvedValue({ ok: true, datos: { turnos: [] } });
    expect(await adelanto('1')).toBe('Colgó sin hablar');
    expect(await adelanto('1')).toBe('Colgó sin hablar');
    expect(api.getConversacion).toHaveBeenCalledTimes(2);
  });
});
