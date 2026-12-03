"""Topes contra el ruido de fondo, una sola línea de log por turno y despedida única.

Caso real (03/12/2026, Note 20 con una radio puesta): la primera escucha tardó
40 s en cerrarse y el personaje no colgó tras más de 30 s sin palabras.

python3 -m unittest discover -s vps_backend/tests -v
"""
import asyncio
import audioop
import os
import tempfile
import time
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from _stubs import manolo_ari as m

RUIDO = audioop.lin2ulaw(b''.join((6000 if i % 2 else -6000).to_bytes(2, 'little', signed=True)
                                  for i in range(m.FRAME_SAMPLES)), 2)
SILENCIO = b'\xff' * m.FRAME_SAMPLES


def paquete(payload, seq=[0]):
    seq[0] += 1
    return m.build_rtp(seq[0] & 0xFFFF, seq[0] * 160, 1234, payload)


class Base(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.logs = []
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for p in (
            patch.object(m, 'CALL_LOG_PATH', os.path.join(self.tmp.name, 'call_log.json')),
            patch.object(m, 'ari_log', side_effect=self.logs.append),
            patch.object(m, 'run_fixed', AsyncMock()),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.hangup = AsyncMock()
        p = patch.object(m.ari, 'hangup', self.hangup)
        p.start()
        self.addCleanup(p.stop)
        self.state = m.CallState('canal-1')
        self.state.transport = MagicMock()
        self.state.remote_addr = ('127.0.0.1', 4000)
        m.call_state = self.state
        self.addCleanup(setattr, m, 'call_state', None)
        self.rtp = m.RTPProtocol()

    def recibir(self, payload, frames):
        for _ in range(frames):
            self.rtp.datagram_received(paquete(payload), ('127.0.0.1', 4000))

    async def esperar_tareas(self):
        actual = asyncio.current_task()
        pendientes = [t for t in asyncio.all_tasks() if t is not actual]
        if pendientes:
            await asyncio.gather(*pendientes, return_exceptions=True)


class LogDeDeepgram(Base):
    async def test_una_sola_linea_por_turno(self):
        self.state.pcm_buffer = bytearray(b'\x00\x01' * 800)
        respuesta = MagicMock()
        respuesta.json.return_value = {'results': {'channels': [{'alternatives': [{'transcript': ' Hola '}]}]}}
        cliente = MagicMock()
        cliente.__aenter__ = AsyncMock(return_value=cliente)
        cliente.__aexit__ = AsyncMock(return_value=False)
        cliente.post = AsyncMock(return_value=respuesta)
        with patch.object(m.httpx, 'AsyncClient', MagicMock(return_value=cliente)), \
             patch.object(m, 'generate_manolo_reply', AsyncMock(return_value='¿Quién?')), \
             patch.object(m, 'play_response', AsyncMock()):
            await m.handle_turn_complete(self.state)
        self.assertEqual([l for l in self.logs if l.startswith('STT Deepgram')], ['STT Deepgram: Hola'])


if __name__ == '__main__':
    unittest.main()
