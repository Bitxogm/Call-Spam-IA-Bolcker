"""control_api.py: GET /blacklist y POST /blacklist/propios.

Necesita Flask (está en el venv del VPS). En local, sin Flask, se saltan:
la lógica que hay detrás la prueban los tests de listas_externas.

python3 -m unittest discover -s vps_backend/tests -v
"""
import importlib.util
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

TIENE_FLASK = importlib.util.find_spec('flask') is not None
TOKEN = 'token-de-prueba-largo'


@unittest.skipUnless(TIENE_FLASK, 'sin Flask en local: se prueba en el venv del VPS')
class RutasBlacklist(unittest.TestCase):
    def setUp(self):
        with patch.dict(os.environ, {'CONTROL_API_TOKEN': TOKEN}):
            import control_api
            import importlib
            self.api = importlib.reload(control_api)
        import listas_externas as le
        self.le = le
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for p in (patch.object(le, 'DB_PATH', os.path.join(self.tmp.name, 'listas.db')),
                  patch.object(le, 'STATE_PATH', os.path.join(self.tmp.name, 'listas_state.json')),
                  patch.object(le, 'NUNCA_PATHS', ())):
            p.start()
            self.addCleanup(p.stop)
        self.cliente = self.api.app.test_client()
        self.cabecera = {'X-API-Key': TOKEN}

    def test_sin_token_401(self):
        self.assertEqual(self.cliente.get('/blacklist').status_code, 401)
        self.assertEqual(self.cliente.post('/blacklist/propios', json={}).status_code, 401)

    def test_get_devuelve_estado_y_numeros(self):
        r = self.cliente.get('/blacklist', headers=self.cabecera)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json['estado'], 'sin_datos')
        self.assertEqual(r.json['numeros'], [])

    def test_post_propio_y_aparece(self):
        r = self.cliente.post('/blacklist/propios', headers=self.cabecera,
                              json={'numero': '+34 612 34 56 78', 'origen': 'pasar_y_bloquear'})
        self.assertEqual((r.status_code, r.json['numero']), (200, '612345678'))
        numeros = self.cliente.get('/blacklist', headers=self.cabecera).json['numeros']
        self.assertEqual([n['fuentes'] for n in numeros], [['pasar_y_bloquear']])

    def test_post_valida(self):
        malos = [{'numero': '612345678', 'origen': 'otro'}, {'numero': '112', 'origen': 'pasar_y_bloquear'}, {}]
        for cuerpo in malos:
            with self.subTest(cuerpo):
                r = self.cliente.post('/blacklist/propios', headers=self.cabecera, json=cuerpo)
                self.assertEqual(r.status_code, 400)

    def test_post_nunca_bloquear_409(self):
        with patch.object(self.le, 'cargar_nunca', return_value={'919933065'}):
            r = self.cliente.post('/blacklist/propios', headers=self.cabecera,
                                  json={'numero': '919933065', 'origen': 'pasar_y_bloquear'})
        self.assertEqual(r.status_code, 409)


if __name__ == '__main__':
    unittest.main()
