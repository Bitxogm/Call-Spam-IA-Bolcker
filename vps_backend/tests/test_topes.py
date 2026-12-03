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


class Configuracion(unittest.TestCase):
    def test_valores_del_env(self):
        with patch.dict(os.environ, {'X': '25'}):
            self.assertEqual(m._segundos_env('X', 20), 25)
        for malo in ('', 'veinte', '0', '-5'):
            with patch.dict(os.environ, {'X': malo}):
                self.assertEqual(m._segundos_env('X', 20), 20, malo)
        self.assertEqual(m._segundos_env('NO_EXISTE_ESTA', 15), 15)

    def test_por_defecto(self):
        self.assertEqual(m.MAX_SEGUNDOS_SIN_PALABRAS, 20)
        self.assertEqual(m.MAX_SEGUNDOS_ESCUCHA, 15)


class TopeDeEscucha(Base):
    async def test_ruido_continuo_cierra_la_escucha_a_los_15_s(self):
        frames_por_segundo = 1000 // m.FRAME_MS
        with patch.object(m, 'handle_turn_complete', AsyncMock()) as turno:
            self.recibir(RUIDO, m.MAX_SEGUNDOS_ESCUCHA * frames_por_segundo - 1)
            await asyncio.sleep(0)
            turno.assert_not_awaited()
            self.recibir(RUIDO, 1)
            await asyncio.sleep(0)
        turno.assert_awaited_once()
        self.assertIn(f'Escucha cortada a los {m.MAX_SEGUNDOS_ESCUCHA} s (ruido continuo)', self.logs)

    async def test_voz_normal_cierra_por_silencio_como_siempre(self):
        with patch.object(m, 'handle_turn_complete', AsyncMock()) as turno:
            self.recibir(RUIDO, 50)                                       # 1 s de voz
            self.recibir(SILENCIO, m.SILENCE_MS_TO_CLOSE_TURN // m.FRAME_MS)
            await asyncio.sleep(0)
        turno.assert_awaited_once()
        self.assertFalse(any('Escucha cortada' in l for l in self.logs))


class TopeSinPalabras(Base):
    async def test_20_s_sin_palabras_despedida_y_colgar(self):
        self.state.ultima_palabra = time.monotonic() - m.MAX_SEGUNDOS_SIN_PALABRAS
        with patch.object(m, 'play_response', AsyncMock()) as decir:
            self.recibir(RUIDO, 5)
            await self.esperar_tareas()
        decir.assert_awaited_once()
        self.assertEqual(decir.await_args.kwargs['tipo'], 'despedida')
        self.hangup.assert_awaited_once_with('canal-1')
        self.assertIn(f'{m.MAX_SEGUNDOS_SIN_PALABRAS} s sin palabras: despedida y colgar', self.logs)

    async def test_no_salta_mientras_el_personaje_habla(self):
        self.state.ultima_palabra = time.monotonic() - 60
        self.state.tts_task = asyncio.create_task(asyncio.sleep(60))
        self.state.tts_start_time = time.time()
        self.recibir(SILENCIO, 5)
        self.assertFalse(self.state.despidiendo)
        self.state.tts_task.cancel()

    async def test_antes_del_tope_no_salta(self):
        self.state.ultima_palabra = time.monotonic() - (m.MAX_SEGUNDOS_SIN_PALABRAS - 2)
        self.recibir(SILENCIO, 5)
        self.assertFalse(self.state.despidiendo)

    async def test_el_texto_del_llamante_reinicia_la_cuenta(self):
        self.state.ultima_palabra = 0
        self.state.pcm_buffer = bytearray(b'\x00\x01' * 800)
        with patch.object(m, 'deepgram_stt', AsyncMock(return_value='Hola')), \
             patch.object(m, 'generate_manolo_reply', AsyncMock(return_value='¿Quién es?')), \
             patch.object(m, 'play_response', AsyncMock()):
            await m.handle_turn_complete(self.state)
        self.assertGreater(self.state.ultima_palabra, time.monotonic() - 1)

    async def test_un_silencio_no_la_reinicia(self):
        self.state.ultima_palabra = 0
        self.state.pcm_buffer = bytearray(b'\x00\x01' * 800)
        with patch.object(m, 'deepgram_stt', AsyncMock(return_value='')):
            await m.handle_turn_complete(self.state)
        self.assertEqual(self.state.ultima_palabra, 0)

    async def test_el_fin_de_una_frase_del_personaje_la_reinicia(self):
        self.state.ultima_palabra = 0
        with patch.object(m, 'synthesize_mulaw', AsyncMock(return_value=SILENCIO)), \
             patch.object(m.asyncio, 'sleep', AsyncMock()):
            await m.play_response(self.state, 'Hola')
        self.assertGreater(self.state.ultima_palabra, time.monotonic() - 1)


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


class DespedidaUnica(Base):
    async def test_suena_una_vez_aunque_se_pida_dos(self):
        with patch.object(m, 'play_response', AsyncMock()) as decir:
            await asyncio.gather(m.despedida_y_cierre(self.state), m.despedida_y_cierre(self.state))
            await self.esperar_tareas()
        decir.assert_awaited_once()
        self.hangup.assert_awaited_once()

    async def test_hablar_encima_no_la_corta_ni_la_repite(self):
        sonando = asyncio.Event()

        async def despedida_lenta(state, texto, tipo='respuesta'):
            sonando.set()
            await asyncio.sleep(0.2)

        self.state.tts_start_time = time.time() - 5      # pasado el periodo de gracia
        with patch.object(m, 'play_response', despedida_lenta):
            cierre = asyncio.create_task(m.despedida_y_cierre(self.state))
            await sonando.wait()
            tarea = self.state.tts_task
            with patch.object(m, 'handle_turn_complete', AsyncMock()) as turno:
                self.recibir(RUIDO, 100)                  # 2 s hablando encima
                self.recibir(SILENCIO, 40)
                await asyncio.sleep(0)
            await cierre
        self.assertFalse(tarea.cancelled())
        turno.assert_not_awaited()
        self.assertFalse(any('Barge-in' in l for l in self.logs))
        self.hangup.assert_awaited_once_with('canal-1')

    async def test_un_turno_que_llega_despidiendose_se_ignora(self):
        self.state.despidiendo = True
        self.state.pcm_buffer = bytearray(b'\x00\x01' * 800)
        with patch.object(m, 'deepgram_stt', AsyncMock()) as stt, \
             patch.object(m, 'despedida_y_cierre', AsyncMock()) as despedida:
            await m.handle_turn_complete(self.state)
        stt.assert_not_awaited()
        despedida.assert_not_awaited()

    async def test_cuelga_al_terminar_la_frase_no_a_los_4_s(self):
        orden = []

        async def despedida(state, texto, tipo='respuesta'):
            await asyncio.sleep(0.05)
            orden.append('despedida terminada')

        self.hangup.side_effect = lambda _id: orden.append('colgar')
        with patch.object(m, 'play_response', despedida):
            await m.despedida_y_cierre(self.state)
        self.assertEqual(orden, ['despedida terminada', 'colgar'])

    async def test_si_se_atasca_cuelga_igual_pasado_el_tope(self):
        async def atascada(state, texto, tipo='respuesta'):
            await asyncio.sleep(60)

        with patch.object(m, 'play_response', atascada), \
             patch.object(m, 'MAX_SEGUNDOS_DESPEDIDA', 0.05):
            await m.despedida_y_cierre(self.state)
        self.hangup.assert_awaited_once()
        self.state.tts_task.cancel()


if __name__ == '__main__':
    unittest.main()
