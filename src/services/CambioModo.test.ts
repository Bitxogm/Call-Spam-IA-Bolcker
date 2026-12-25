import { beforeEach, describe, expect, it, vi } from 'vitest';

const { setMode, configureForMode, syncMode } = vi.hoisted(() => ({
  setMode: vi.fn(), configureForMode: vi.fn(), syncMode: vi.fn(),
}));
vi.mock('../utils/permisoNotificaciones', () => ({ pedirPermisoNotificaciones: async () => true }));
vi.mock('./AnswerHangupService', () => ({ answerHangupService: { setMode } }));
vi.mock('./CallForwardingService', () => ({ default: { configureForMode } }));
vi.mock('./BackendSyncService', () => ({ default: { syncMode } }));

import { cambiarModo, textoCambio } from './CambioModo';

beforeEach(() => {
  vi.resetAllMocks();
  for (const f of [setMode, configureForMode, syncMode]) f.mockResolvedValue(true);
});

describe('cambiarModo', () => {
  it('IA: app, desvío y servidor', async () => {
    expect(await cambiarModo('BACKEND_AI')).toEqual({ desvio: true, servidor: true });
    expect(configureForMode).toHaveBeenCalledWith('BACKEND_AI');
    expect(syncMode).toHaveBeenCalledWith('AI');
  });

  it('Colgar no llama al servidor', async () => {
    expect(await cambiarModo('HANGUP_IMMEDIATELY')).toEqual({ desvio: true, servidor: null });
    expect(syncMode).not.toHaveBeenCalled();
  });

  it('si la app no lo guarda, no toca el desvío ni el servidor', async () => {
    setMode.mockResolvedValue(false);
    await expect(cambiarModo('BACKEND_AI')).rejects.toThrow();
    expect(configureForMode).not.toHaveBeenCalled();
    expect(syncMode).not.toHaveBeenCalled();
  });

  it('el aviso cuenta lo que no llegó', () => {
    expect(textoCambio('BACKEND_AI', { desvio: true, servidor: true }).titulo).toContain('Modo cambiado');
    expect(textoCambio('HANGUP_IMMEDIATELY', { desvio: true, servidor: null }).titulo).toContain('Modo cambiado');
    expect(textoCambio('BACKEND_AI', { desvio: true, servidor: false }).texto).toContain('El servidor no recibió');
    expect(textoCambio('HANGUP_IMMEDIATELY', { desvio: false, servidor: null }).texto).toContain('##67#');
  });
});
