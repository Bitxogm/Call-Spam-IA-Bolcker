"""Conversación de cada llamada del Modo 3: turnos, guardado, borrado y API.

Spec: docs/specs/conversaciones.md.
python3 -m unittest discover -s vps_backend/tests -v
"""
import asyncio
import importlib
import importlib.util
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from _stubs import manolo_ari as m

import conversaciones as conv

AHORA = datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc)


def nueva_llamada(personaje='patxi'):
    state = m.CallState('canal-1')
    state.personaje = personaje
    state.transport = MagicMock()
    state.remote_addr = ('127.0.0.1', 4000)
    state.pcm_buffer = bytearray(b'\x00\x01' * 800)
    return state


def doc(id_llamada='1764670503.42', dias=0, turnos=None):
    return {'id': id_llamada, 'modo': 'AI', 'personaje': 'patxi',
            'inicio': (AHORA - timedelta(days=dias)).isoformat(), 'duracion_segundos': 12,
            'turnos': turnos or []}


class Base(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.logs = []
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = os.path.join(self.tmp.name, 'conversaciones')
        for p in (
            patch.object(m, 'CALL_LOG_PATH', os.path.join(self.tmp.name, 'call_log.json')),
            patch.object(m, 'ari_log', side_effect=self.logs.append),
            patch.object(m, 'run_fixed', AsyncMock()),
            patch.object(m.ari, 'hangup', AsyncMock()),
            patch.object(conv, 'CONVERSACIONES_DIR', self.dir),
        ):
            p.start()
            self.addCleanup(p.stop)

    async def esperar_tareas(self):
        actual = asyncio.current_task()
        pendientes = [t for t in asyncio.all_tasks() if t is not actual]
        if pendientes:
            await asyncio.gather(*pendientes, return_exceptions=True)

    def turnos(self, state):
        return [(t['quien'], t['tipo'], t['texto']) for t in state.turnos]


# ── Turnos ───────────────────────────────────────────────────────
class Turnos(Base):
    async def test_respuesta_normal(self):
        state = nueva_llamada()
        with patch.object(m, 'deepgram_stt', AsyncMock(return_value='Le llamo de Iberdrola')), \
             patch.object(m, 'generate_manolo_reply', AsyncMock(return_value='¿Iberdrola? Aupa.')), \
             patch.object(m, 'synthesize_mulaw', AsyncMock(return_value=b'\xff' * 320)):
            await m.handle_turn_complete(state)
            await self.esperar_tareas()
        self.assertEqual(self.turnos(state), [('llamante', 'voz', 'Le llamo de Iberdrola'),
                                              ('patxi', 'respuesta', '¿Iberdrola? Aupa.')])
        self.assertFalse(state.turnos[1]['interrumpido'])
        self.assertNotIn('interrumpido', state.turnos[0])
        self.assertIn('STT Deepgram: Le llamo de Iberdrola', self.logs)

    async def test_silencio(self):
        state = nueva_llamada()
        with patch.object(m, 'deepgram_stt', AsyncMock(return_value='')):
            await m.handle_turn_complete(state)
        self.assertEqual(self.turnos(state), [('llamante', 'silencio', '(silencio)')])
        self.assertIn('STT Deepgram: (silencio)', self.logs)

    async def test_error_de_deepgram(self):
        state = nueva_llamada()
        with patch.object(m, 'deepgram_stt', AsyncMock(side_effect=m.STTError('503'))):
            await m.handle_turn_complete(state)
        self.assertEqual(self.turnos(state), [('llamante', 'no_transcrito', '(no se pudo transcribir)')])

    async def test_pasado_de_max_turnos(self):
        state = nueva_llamada()
        state.turno = m.MAX_TURNOS
        with patch.object(m, 'deepgram_stt', AsyncMock()) as stt, \
             patch.object(m, 'despedida_y_cierre', AsyncMock()):
            await m.handle_turn_complete(state)
        stt.assert_not_awaited()
        self.assertEqual(self.turnos(state), [('llamante', 'no_transcrito', '(fin de la conversación)')])

    async def test_frase_de_emergencia(self):
        state = nueva_llamada()
        with patch.object(m, 'deepgram_stt', AsyncMock(return_value='Hola')), \
             patch.object(m, 'generate_manolo_reply', AsyncMock(side_effect=m.LLMError('500'))), \
             patch.object(m, 'synthesize_mulaw', AsyncMock(return_value=b'\xff' * 160)):
            await m.handle_turn_complete(state)
            await self.esperar_tareas()
        self.assertEqual(state.turnos[-1]['tipo'], 'emergencia')
        self.assertEqual(state.turnos[-1]['texto'], m.FRASE_EMERGENCIA)

    async def test_saludo_y_despedida_al_sonar_y_en_el_log(self):
        state = nueva_llamada('paquita')
        with patch.object(m, 'synthesize_mulaw', AsyncMock(return_value=b'\xff' * 160)), \
             patch.object(m.asyncio, 'sleep', AsyncMock()):
            await m.play_response(state, m.PERSONAJES['paquita']['saludo'], tipo='saludo')
            await m.despedida_y_cierre(state)
            await state.tts_task
        self.assertEqual([t['tipo'] for t in state.turnos], ['saludo', 'despedida'])
        self.assertEqual(state.turnos[1]['texto'], m.PERSONAJES['paquita']['despedida'])
        self.assertIn(f'Paquita (despedida): {m.PERSONAJES["paquita"]["despedida"]}', self.logs)

    async def test_si_la_sintesis_falla_no_se_anota_la_frase(self):
        state = nueva_llamada()
        with patch.object(m, 'synthesize_mulaw', AsyncMock(side_effect=m.TTSError('Edge 403'))):
            await m.play_response(state, 'Esto no se oyó')
        self.assertEqual(self.turnos(state), [('sistema', 'mensaje_fijo', 'Mensaje fijo y colgar (TTS falló)')])

    async def test_barge_in_marca_interrumpido(self):
        state = nueva_llamada()

        async def sintetizar(*a, **k):
            return b'\xff' * 160 * 50   # 1 s de audio

        with patch.object(m, 'synthesize_mulaw', sintetizar):
            tarea = asyncio.create_task(m.play_response(state, 'Una frase larga'))
            while not state.turnos:
                await asyncio.sleep(0)
            tarea.cancel()
            await asyncio.gather(tarea, return_exceptions=True)
        self.assertTrue(state.turnos[0]['interrumpido'])
        self.assertIsNone(state.turno_sonando)

    async def test_saltos_del_plan_b(self):
        state = nueva_llamada()
        m.registrar_salto(state, 'ElevenLabs', 'timeout')
        m.registrar_salto(state, 'ElevenLabs', 'timeout')   # una vez por pieza
        m.activar_plan_b(state, 'Deepgram', '503')
        self.assertEqual(self.turnos(state), [
            ('sistema', 'voz_reserva', 'Voz de reserva (ElevenLabs falló)'),
            ('sistema', 'mensaje_fijo', 'Mensaje fijo y colgar (Deepgram falló)'),
        ])
        await self.esperar_tareas()


# ── Guardado al colgar ───────────────────────────────────────────
class AlColgar(Base):
    def setUp(self):
        super().setUp()
        p = patch.object(m.ari, 'destroy_bridge', AsyncMock())
        p.start()
        self.addCleanup(p.stop)
        self.addCleanup(setattr, m, 'call_state', None)

    async def colgar(self, modo='AI'):
        state = nueva_llamada()
        m.call_state = state
        m.save_call_log([{'id': 'canal-1', 'numero': '600000565', 'estado': 'activa', 'modo': modo,
                          'personaje': 'patxi' if modo == 'AI' else None, 'plan_b': None,
                          'timestamp_inicio': AHORA.isoformat(), 'timestamp_fin': None,
                          'duracion_segundos': 0}])
        m.anotar(state, 'patxi', 'saludo', '¿Sí? ¿Quién es?')
        return state

    async def test_guarda_un_fichero_con_todo(self):
        await self.colgar()
        await m.on_stasis_end({'channel': {'id': 'canal-1'}})
        guardado = conv.cargar('canal-1')
        self.assertEqual(guardado['numero'], '600000565')
        self.assertEqual(guardado['personaje'], 'patxi')
        self.assertEqual(guardado['modo'], 'AI')
        self.assertIsNotNone(guardado['fin'])
        self.assertEqual([t['tipo'] for t in guardado['turnos']], ['saludo'])
        self.assertTrue(any('Conversación guardada: canal-1 (1 turnos)' in l for l in self.logs))

    async def test_colgar_a_media_frase_marca_interrumpido(self):
        state = await self.colgar()
        state.turno_sonando = state.turnos[0]
        state.tts_task = asyncio.create_task(asyncio.sleep(60))
        await m.on_stasis_end({'channel': {'id': 'canal-1'}})
        self.assertTrue(conv.cargar('canal-1')['turnos'][0]['interrumpido'])

    async def test_el_modo_2_no_guarda_nada(self):
        await self.colgar('FIXED')
        await m.on_stasis_end({'channel': {'id': 'canal-1'}})
        self.assertFalse(os.path.exists(self.dir))

    async def test_se_escribe_en_un_hilo_aparte(self):
        await self.colgar()
        with patch.object(m.asyncio, 'to_thread', wraps=asyncio.to_thread) as hilo:
            await m.on_stasis_end({'channel': {'id': 'canal-1'}})
        hilo.assert_called_once()
        self.assertIs(hilo.call_args.args[0], m.guardar_conversacion)

    async def test_si_no_se_puede_guardar_la_llamada_termina_igual(self):
        await self.colgar()
        with patch.object(conv, 'guardar', side_effect=OSError('disco lleno')):
            await m.on_stasis_end({'channel': {'id': 'canal-1'}})
        self.assertIsNone(m.call_state)
        self.assertTrue(any('No se pudo guardar la conversación' in l for l in self.logs))


# ── Módulo conversaciones ────────────────────────────────────────
class Ficheros(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = self.tmp.name

    def test_id_valido(self):
        for bueno in ('1764670503.42', 'canal-1', 'a_b'):
            self.assertTrue(conv.id_valido(bueno), bueno)
        for malo in ('', '..', '.', '../call_log', 'a/b', 'a b', 'x' * 65, '%2e%2e'):
            self.assertFalse(conv.id_valido(malo), malo)
        with self.assertRaises(ValueError):
            conv.ruta('../x', self.dir)

    def test_guardar_es_atomico_y_se_lee(self):
        conv.guardar(doc(), self.dir)
        self.assertEqual(os.listdir(self.dir), ['1764670503.42.json'])
        self.assertEqual(conv.cargar('1764670503.42', self.dir)['personaje'], 'patxi')
        self.assertIsNone(conv.cargar('otra', self.dir))

    def test_caducada(self):
        self.assertFalse(conv.caducada(doc(dias=29), AHORA, 30))
        self.assertTrue(conv.caducada(doc(dias=30), AHORA, 30))
        self.assertTrue(conv.caducada({'inicio': 'basura'}, AHORA, 30))

    def test_purgar(self):
        conv.guardar(doc('nueva', dias=1), self.dir)
        conv.guardar(doc('vieja', dias=31), self.dir)
        with open(os.path.join(self.dir, 'rota.json'), 'w') as f:
            f.write('{no es json')
        vieja_mtime = (AHORA - timedelta(days=40)).timestamp()
        os.utime(os.path.join(self.dir, 'rota.json'), (vieja_mtime, vieja_mtime))
        self.assertEqual(conv.purgar(AHORA, self.dir, 30), 2)
        self.assertEqual(os.listdir(self.dir), ['nueva.json'])
        self.assertEqual(conv.purgar(AHORA, os.path.join(self.dir, 'no-existe'), 30), 0)

    def test_dias_del_env(self):
        self.assertEqual(conv._leer_dias('45'), 45)
        for malo in (None, '', 'treinta', '0', '-3'):
            self.assertEqual(conv._leer_dias(malo), 30, malo)

    def test_borrar_todas(self):
        conv.guardar(doc('a'), self.dir)
        conv.guardar(doc('b'), self.dir)
        self.assertEqual(conv.borrar_todas(self.dir), 2)
        self.assertEqual(os.listdir(self.dir), [])


# ── API ──────────────────────────────────────────────────────────
TIENE_FLASK = importlib.util.find_spec('flask') is not None
TOKEN = 'token-de-prueba-largo'


@unittest.skipUnless(TIENE_FLASK, 'sin Flask: ~/.venvs/spamblocker-tests (DEPLOY, paso 0)')
class RutaConversacion(unittest.TestCase):
    def setUp(self):
        with patch.dict(os.environ, {'CONTROL_API_TOKEN': TOKEN}):
            import control_api
            self.api = importlib.reload(control_api)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.log_path = os.path.join(self.tmp.name, 'call_log.json')
        for p in (patch.object(self.api, 'CALL_LOG_FILE', self.log_path),
                  patch.object(conv, 'CONVERSACIONES_DIR', os.path.join(self.tmp.name, 'conv'))):
            p.start()
            self.addCleanup(p.stop)
        self.cliente = self.api.app.test_client()
        self.cab = {'X-API-Key': TOKEN}

    def call_log(self, *registros):
        with open(self.log_path, 'w') as f:
            json.dump(list(registros), f)

    def get(self, id_llamada, cab=True):
        return self.cliente.get(f'/call_log/{id_llamada}/conversacion', headers=self.cab if cab else {})

    def test_sin_token(self):
        self.assertEqual(self.get('x', cab=False).status_code, 401)

    def test_id_no_valido(self):
        self.assertEqual(self.get('..').status_code, 400)
        self.assertEqual(self.get('a%20b').status_code, 400)

    def test_modo_3(self):
        hoy = doc('canal-1', dias=0)
        hoy['inicio'] = datetime.now(timezone.utc).isoformat()
        conv.guardar(hoy)
        r = self.get('canal-1')
        self.assertEqual((r.status_code, r.json['personaje']), (200, 'patxi'))

    def test_caducada_aunque_el_fichero_siga(self):
        conv.guardar({**doc('canal-1'), 'inicio': '2020-01-01T00:00:00+00:00'})
        r = self.get('canal-1')
        self.assertEqual((r.status_code, r.json['motivo']), (404, 'caducada'))

    def test_modo_2(self):
        self.call_log({'id': 'c2', 'modo': 'FIXED', 'estado': 'finalizada', 'duracion_segundos': 9,
                       'timestamp_inicio': '2026-12-03T10:00:00+00:00'})
        r = self.get('c2')
        self.assertEqual((r.status_code, r.json['modo'], r.json['turnos']), (200, 'FIXED', []))

    def test_en_curso_y_sin_conversacion(self):
        self.call_log({'id': 'c3', 'modo': 'AI', 'estado': 'activa'},
                      {'id': 'c4', 'modo': 'AI', 'estado': 'finalizada'})
        self.assertEqual(self.get('c3').json['motivo'], 'en_curso')
        self.assertEqual(self.get('c4').json['motivo'], 'sin_conversacion')
        self.assertEqual(self.get('no-existe').json['motivo'], 'sin_conversacion')

    def test_borrar_todo_borra_las_conversaciones(self):
        self.call_log({'id': 'c5', 'modo': 'AI', 'estado': 'finalizada'})
        conv.guardar(doc('c5'))
        r = self.cliente.delete('/call_log', headers=self.cab)
        self.assertEqual((r.json['borradas'], r.json['conversaciones_borradas']), (1, 1))
        self.assertIsNone(conv.cargar('c5'))


if __name__ == '__main__':
    unittest.main()
