"""numeracion.py: Registro de Numeración de la CNMC para "Consultar".

Zip sintético con el formato real de bd-num.zip (06/12/2026): ISO-8859-1,
campos separados por '#', CRLF, un .txt por tipo de numeración.

python3 -m unittest discover -s vps_backend/tests -v
"""
import asyncio
import importlib
import importlib.util
import io
import os
import sys
import tempfile
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import numeracion as nu  # noqa: E402

AHORA = datetime(2026, 12, 6, 6, 0, tzinfo=timezone.utc)
LAST_MODIFIED = 'Fri, 04 Dec 2026 06:30:05 GMT'

FICHEROS = {
    'geograficos.txt': ['910#00#Madrid#Asignado#OPERADOR FIJO, S.A.#01/11/2026',
                        '822#01#Santa Cruz de Tenerife#Asignado#TITULAR, S.A.#10/07/2003',
                        '822#01#Santa Cruz de Tenerife#Compartido#OTRO, S.A.#21/12/2016',
                        '957#12#Córdoba#Libre con Portados#ANTIGUO, S.L.#01/01/2001'],
    'moviles.txt': ['600###Asignado#VODAFONE ESPAÑA, S.A. UNIPERSONAL#19/11/1998',
                    '601#6##Asignado#ORANGE ESPAGNE, S.A. UNIPERSONAL#01/11/2016',
                    '601#6# #Subasignado 5#ONMOVIL, S.L.#03/06/2020'],
    'tarifasespeciales.txt': ['806#002#PREMIUM NUMBERS, S.L.#24/07/2007#Asignado',
                              '900#100#GRATUITO, S.A.#01/01/2000#Asignado'],
    'llamadas_comerciales.txt': ['400#001#Asignado#TELEFÓNICA DE ESPAÑA S. A. U.#20/07/2026'],
    'svn_nogeo.txt': ['511#001#TWILIO IRELAND LIMITED#30/06/2025#Asignado'],
    'm2m.txt': ['590#100#M2M, S.A.#Comunicaciones máquina a máquina#12/04/2011#Asignado'],
    'cortos.txt': ['1002#TELEFÓNICA#Asistencia técnica#26/07/2007#Asignado'],   # no se usa
}
MINIMOS_PRUEBA = {'geograficos.txt': 1, 'moviles.txt': 1, 'tarifasespeciales.txt': 1}


def hacer_zip(ficheros=None, crlf=True):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        for nombre, lineas in (FICHEROS if ficheros is None else ficheros).items():
            fin = '\r\n' if crlf else '\n'
            z.writestr(nombre, (fin.join(lineas) + fin).encode('latin-1'))
    return buf.getvalue()


class CnmcFalsa:
    """Responde a la descarga; apunta cada petición y sus cabeceras."""

    def __init__(self, *respuestas):
        self.respuestas = list(respuestas)
        self.peticiones = []

    def __call__(self, url, cabeceras):
        self.peticiones.append((url, dict(cabeceras)))
        r = self.respuestas.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def ok(contenido=None, last_modified=LAST_MODIFIED):
    return 200, hacer_zip() if contenido is None else contenido, {'last-modified': last_modified}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = os.path.join(self.tmp.name, 'numeracion.db')
        self.state = os.path.join(self.tmp.name, 'numeracion_state.json')
        self.emails = []
        for p in (patch.object(nu, 'log'), patch.object(nu, 'MINIMOS', MINIMOS_PRUEBA)):
            p.start()
            self.addCleanup(p.stop)

    def correr(self, cnmc, ahora=AHORA):
        return nu.main(ahora=ahora, abrir=cnmc, enviar=lambda a, c: self.emails.append(a),
                       db_path=self.db, state_path=self.state)

    def consultar(self, numero, ahora=AHORA):
        return nu.consultar(numero, ahora, self.db, self.state)


class Lectura(Base):
    def test_cada_fichero_con_sus_columnas(self):
        filas = {f[0]: f for f in nu.leer_zip(hacer_zip())}
        self.assertEqual(filas['91000'], ('91000', 'fijo', 'OPERADOR FIJO, S.A.', 'Asignado', 'Madrid'))
        self.assertEqual(filas['600'], ('600', 'movil', 'VODAFONE ESPAÑA, S.A. UNIPERSONAL', 'Asignado', None))
        self.assertEqual(filas['806002'][:4], ('806002', 'tarifas', 'PREMIUM NUMBERS, S.L.', 'Asignado'))
        self.assertEqual(filas['400001'][:4], ('400001', 'comerciales', 'TELEFÓNICA DE ESPAÑA S. A. U.', 'Asignado'))
        self.assertEqual(filas['511001'][1], 'svn')
        self.assertEqual(filas['590100'][1], 'm2m')
        self.assertNotIn('1002', filas)                    # cortos.txt no se usa

    def test_subasignado_y_espacios(self):
        filas = [f for f in nu.leer_zip(hacer_zip()) if f[0] == '6016']
        self.assertEqual(sorted(f[3] for f in filas), ['Asignado', 'Subasignado'])

    def test_fin_de_linea_lf_tambien(self):
        self.assertEqual(len(nu.leer_zip(hacer_zip(crlf=False))), len(nu.leer_zip(hacer_zip())))

    def test_formato_cambiado(self):
        sin_moviles = {k: v for k, v in FICHEROS.items() if k != 'moviles.txt'}
        columnas = {**FICHEROS, 'moviles.txt': ['600#Asignado#VODAFONE']}
        letras = {**FICHEROS, 'tarifasespeciales.txt': ['8O6#002#X#24/07/2007#Asignado']}
        for nombre, contenido in (('no es zip', b'<html>hola</html>'), ('falta moviles', hacer_zip(sin_moviles)),
                                  ('columnas', hacer_zip(columnas)), ('prefijo', hacer_zip(letras))):
            with self.subTest(nombre), self.assertRaises(nu.FormatoCambiado):
                nu.leer_zip(contenido)

    def test_minimos_de_rangos(self):
        with patch.object(nu, 'MINIMOS', {'geograficos.txt': 5000, 'moviles.txt': 1,
                                          'tarifasespeciales.txt': 1}):
            with self.assertRaisesRegex(nu.FormatoCambiado, 'geograficos.txt: 4 rangos'):
                nu.leer_zip(hacer_zip())


class Busqueda(Base):
    def setUp(self):
        super().setUp()
        self.correr(CnmcFalsa(ok()))

    def datos(self, numero):
        return self.consultar(numero)['datos']

    def test_movil(self):
        r = self.consultar('600000565')
        self.assertEqual((r['fuente'], r['nombre'], r['estado']), ('cnmc_registro', nu.NOMBRE, 'ok'))
        self.assertEqual(r['datos']['tipo'], 'Móvil')
        self.assertEqual(r['fecha_datos'], '2026-12-04')

    def test_prefijo_mas_largo_y_el_titular_del_subasignado(self):
        d = self.datos('601651234')
        self.assertEqual((d['prefijo'], d['operador']), ('6016', 'ORANGE ESPAGNE, S.A. UNIPERSONAL'))

    def test_fijo_con_provincia_y_asignado_antes_que_compartido(self):
        self.assertEqual(self.datos('910001234')['tipo'], 'Fijo de Madrid')
        self.assertEqual(self.datos('822011234')['operador'], 'TITULAR, S.A.')

    def test_avisos(self):
        self.assertEqual(self.datos('806002123')['aviso'], 'tarificacion_adicional')
        self.assertEqual(self.datos('806002123')['tipo'], 'Tarificación adicional (806)')
        self.assertEqual(self.datos('400001123')['aviso'], 'llamadas_comerciales')
        self.assertEqual(self.datos('957121234')['aviso'], 'libre_con_portados')
        self.assertIsNone(self.datos('900100123')['aviso'])
        self.assertEqual(self.datos('900100123')['tipo'], 'Gratuito para quien llama')
        self.assertEqual(self.datos('511001123')['tipo'], 'Servicios vocales nómadas (VoIP, 51)')

    def test_no_consta(self):
        for numero in ('699999999', '555555555', '806999123'):
            self.assertEqual(self.consultar(numero)['estado'], 'no_consta', numero)
        self.assertEqual(self.consultar('300000000')['estado'], 'sin_datos')   # fuera del registro

    def test_datos_viejos_o_ninguno(self):
        self.assertEqual(self.consultar('600000565', AHORA + timedelta(days=7))['estado'], 'sin_datos')
        vacio = nu.consultar('600000565', AHORA, os.path.join(self.tmp.name, 'otra.db'),
                             os.path.join(self.tmp.name, 'otro.json'))
        self.assertEqual(vacio['estado'], 'sin_datos')

    def test_consultar_nunca_lanza(self):
        with patch.object(nu, 'buscar_rango', side_effect=RuntimeError('db rota')):
            self.assertEqual(self.consultar('600000565')['estado'], 'error')


class Descarga(Base):
    def test_primera_descarga_sin_if_modified_since(self):
        cnmc = CnmcFalsa(ok())
        self.assertEqual(self.correr(cnmc), 0)
        self.assertEqual(cnmc.peticiones, [(nu.URL, {})])
        estado = nu.load_state(self.state)
        self.assertEqual((estado['ultimo_resultado'], estado['last_modified']), ('ok', LAST_MODIFIED))

    def test_304_no_descarga_nada_y_los_datos_siguen_al_dia(self):
        self.correr(CnmcFalsa(ok()))
        cnmc = CnmcFalsa((304, b'', {}))
        self.assertEqual(self.correr(cnmc, AHORA + timedelta(days=6)), 0)
        self.assertEqual(cnmc.peticiones[0][1], {'If-Modified-Since': LAST_MODIFIED})
        self.assertEqual(self.consultar('600000565', AHORA + timedelta(days=12))['estado'], 'ok')

    def test_bloqueo_sin_evadir_ni_reintentar_y_datos_anteriores(self):
        self.correr(CnmcFalsa(ok()))
        for respuesta in ((403, b'<title>Just a moment...</title>', {}), (429, b'', {}), (503, b'', {}),
                          (200, b'<html><div class="cf-turnstile"></div></html>', {})):
            with self.subTest(respuesta[0]):
                cnmc = CnmcFalsa(respuesta)
                self.assertEqual(self.correr(cnmc), 0)
                self.assertEqual(len(cnmc.peticiones), 1)
                self.assertEqual(nu.load_state(self.state)['ultimo_resultado'], 'bloqueada')
                self.assertEqual(self.consultar('600000565')['estado'], 'ok')   # datos anteriores
        self.assertEqual(self.emails, ['[Manolo] Registro de la CNMC: descarga bloqueada'])

    def test_formato_cambiado_no_borra_la_tabla(self):
        self.correr(CnmcFalsa(ok()))
        self.assertEqual(self.correr(CnmcFalsa(ok(hacer_zip({'otro.txt': ['x']})))), 1)
        self.assertEqual(nu.load_state(self.state)['ultimo_resultado'], 'formato_cambiado')
        self.assertEqual(self.consultar('600000565')['estado'], 'ok')
        self.assertIn('ha cambiado de formato', self.emails[0])

    def test_un_200_que_no_es_zip_ni_bloqueo_es_formato_cambiado(self):
        self.correr(CnmcFalsa((200, b'<html>Nueva web de la CNMC</html>', {})))
        self.assertEqual(nu.load_state(self.state)['ultimo_resultado'], 'formato_cambiado')

    def test_error_de_red_sin_email(self):
        self.assertEqual(self.correr(CnmcFalsa(nu.ErrorRed('timeout'))), 1)
        self.assertEqual(self.emails, [])

    def test_vuelve_a_funcionar_avisa(self):
        self.correr(CnmcFalsa((403, b'', {})))
        self.correr(CnmcFalsa(ok()), AHORA + timedelta(days=1))
        self.assertEqual(self.emails, ['[Manolo] Registro de la CNMC: descarga bloqueada',
                                       '[Manolo] Registro de la CNMC: vuelve a funcionar'])

    def test_user_agent_honesto(self):
        vistas = []

        class Respuesta:
            status = 304
            headers = {}

            def read(self):
                return b''

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def urlopen(req, timeout):
            vistas.append(dict(req.header_items()))
            return Respuesta()

        with patch.object(nu.urllib.request, 'urlopen', urlopen):
            nu._abrir_urllib(nu.URL, {'If-Modified-Since': LAST_MODIFIED})
        self.assertEqual(vistas, [{'User-agent': nu.USER_AGENT, 'If-modified-since': LAST_MODIFIED}])
        self.assertIn('compatible; SpamBlockerListas', nu.USER_AGENT)


# ── Cargas sucesivas (bug del 12/12/2026) ────────────────────────
class CargasSucesivas(Base):
    """Desde la segunda carga fallaba con "index rangos_nuevo_prefijo already exists":
    el índice conservaba el nombre de la tabla temporal tras el RENAME."""

    FILAS_A = [('600', 'movil', 'OPERADOR A', 'Asignado', None)]
    FILAS_B = [('600', 'movil', 'OPERADOR B', 'Asignado', None),
               ('601', 'movil', 'OPERADOR B', 'Asignado', None)]

    def setUp(self):
        super().setUp()
        self.conn = nu.conectar(self.db)
        self.addCleanup(self.conn.close)

    def operador(self, numero='600000565'):
        return nu.buscar_rango(self.conn, numero)['operador']

    def objetos(self, tipo):
        return sorted(r[0] for r in self.conn.execute(
            'SELECT name FROM sqlite_master WHERE type = ?', (tipo,)))

    def test_dos_cargas_seguidas_y_quedan_los_datos_de_la_segunda(self):
        nu.cargar(self.conn, self.FILAS_A)
        self.assertEqual(nu.cargar(self.conn, self.FILAS_B), 2)
        self.assertEqual(self.operador(), 'OPERADOR B')
        self.assertEqual(self.conn.execute('SELECT COUNT(*) FROM rangos').fetchone()[0], 2)
        self.assertEqual(self.objetos('table'), ['rangos'])

    def test_muchas_cargas_y_un_solo_indice(self):
        for _ in range(4):
            nu.cargar(self.conn, self.FILAS_A)
        self.assertEqual(self.objetos('index'), ['rangos_prefijo'])

    def test_base_creada_por_la_version_del_06_12(self):
        # Como está hoy en el VPS: la tabla con el índice de nombre viejo
        self.conn.execute('CREATE TABLE rangos (prefijo TEXT NOT NULL, tipo TEXT NOT NULL, operador TEXT, '
                          'situacion TEXT, provincia TEXT, prioridad INTEGER NOT NULL)')
        self.conn.execute("INSERT INTO rangos VALUES ('600', 'movil', 'VIEJO', 'Asignado', NULL, 3)")
        self.conn.execute('CREATE INDEX rangos_nuevo_prefijo ON rangos (prefijo)')
        self.conn.commit()
        nu.cargar(self.conn, self.FILAS_B)
        self.assertEqual(self.operador(), 'OPERADOR B')
        self.assertEqual(self.objetos('index'), ['rangos_prefijo'])

    def test_si_la_carga_falla_a_medias_la_tabla_anterior_queda_intacta(self):
        nu.cargar(self.conn, self.FILAS_A)
        # Falla DENTRO de la transacción, a mitad de los INSERT: 'tipo' no admite NULL
        rota = self.FILAS_B + [('602', None, 'X', 'Asignado', None)]
        with self.assertRaises(nu.sqlite3.IntegrityError):
            nu.cargar(self.conn, rota)
        self.assertEqual(self.operador(), 'OPERADOR A')
        self.assertEqual(self.objetos('table'), ['rangos'])       # sin restos de la temporal
        self.assertEqual(self.objetos('index'), ['rangos_prefijo'])
        self.assertFalse(self.conn.in_transaction)

    def test_carga_vacia_tambien_es_una_sola_transaccion(self):
        nu.cargar(self.conn, self.FILAS_A)
        self.assertEqual(nu.cargar(self.conn, []), 0)
        self.assertIsNone(nu.buscar_rango(self.conn, '600000565'))

    def test_dos_descargas_con_datos_nuevos(self):
        """El caso real: una descarga el 06/12 y otra cuando la CNMC cambia el fichero."""
        self.correr(CnmcFalsa(ok()))
        cambiado = {**FICHEROS, 'moviles.txt': ['600###Asignado#OPERADOR NUEVO, S.A.#12/12/2026']}
        self.assertEqual(self.correr(CnmcFalsa(ok(hacer_zip(cambiado), 'Sat, 12 Dec 2026 06:30:05 GMT')),
                                     AHORA + timedelta(days=6)), 0)
        estado = nu.load_state(self.state)
        self.assertEqual((estado['ultimo_resultado'], estado['fecha_datos']), ('ok', '2026-12-12'))
        self.assertEqual(self.consultar('600000565', AHORA + timedelta(days=6))['datos']['operador'],
                         'OPERADOR NUEVO, S.A.')


# ── API ──────────────────────────────────────────────────────────
TIENE_FLASK = importlib.util.find_spec('flask') is not None
TOKEN = 'token-de-prueba-largo'


@unittest.skipUnless(TIENE_FLASK, 'sin Flask: ~/.venvs/spamblocker-tests')
class RutaConsulta(Base):
    def setUp(self):
        super().setUp()
        with patch.dict(os.environ, {'CONTROL_API_TOKEN': TOKEN}):
            import control_api
            self.api = importlib.reload(control_api)
        for p in (patch.object(nu, 'DB_PATH', self.db), patch.object(nu, 'STATE_PATH', self.state)):
            p.start()
            self.addCleanup(p.stop)
        self.correr(CnmcFalsa(ok()), datetime.now(timezone.utc))
        self.cliente = self.api.app.test_client()
        self.cab = {'X-API-Key': TOKEN}

    def test_sin_token(self):
        self.assertEqual(self.cliente.get('/consulta/600000565').status_code, 401)

    def test_numero_no_valido(self):
        for malo in ('abc', '12345', 'Desconocido'):
            self.assertEqual(self.cliente.get(f'/consulta/{malo}', headers=self.cab).status_code, 400, malo)

    def test_lista_de_fuentes_y_numero_normalizado(self):
        r = self.cliente.get('/consulta/+34%20600%2000%2005%2065', headers=self.cab)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json['numero'], '600000565')
        self.assertEqual([f['fuente'] for f in r.json['fuentes']], ['cnmc_registro'])
        self.assertEqual(r.json['fuentes'][0]['datos']['tipo'], 'Móvil')

    def test_un_extranjero_no_se_consulta_como_espanol(self):
        for numero in ('%2B31619500457', '0031619500457'):
            r = self.cliente.get(f'/consulta/{numero}', headers=self.cab)
            self.assertEqual(r.status_code, 400, numero)
            self.assertIn('español', r.json['message'])

    def test_una_fuente_que_falla_no_tumba_la_respuesta(self):
        with patch.object(nu, 'consultar', side_effect=RuntimeError('boom')):
            r = self.cliente.get('/consulta/600000565', headers=self.cab)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json['fuentes'][0]['estado'], 'error')


class CheckHealthcheck(Base):
    def test_falla_sin_datos_y_pasa_con_datos(self):
        from _stubs import manolo_ari  # noqa: F401  (healthcheck lo importa)
        import healthcheck as hc
        with patch.object(nu, 'STATE_PATH', self.state), patch.object(hc, 'log'):
            r = asyncio.run(hc.run_checks({'Numeración CNMC': hc.check_numeracion}))
            self.assertIn('nunca se ha descargado', r['Numeración CNMC'])
            self.correr(CnmcFalsa(ok()), datetime.now(timezone.utc))
            r = asyncio.run(hc.run_checks({'Numeración CNMC': hc.check_numeracion}))
            self.assertIsNone(r['Numeración CNMC'])

    def test_avisa_a_los_3_dias_y_consultar_sigue_hasta_los_7(self):
        from _stubs import manolo_ari  # noqa: F401  (healthcheck lo importa)
        import healthcheck as hc
        ahora = datetime.now(timezone.utc)
        # días desde la última comprobación buena: (avisa, /consulta da los datos)
        casos = {2.9: (False, True), 3.1: (True, True), 6.9: (True, True), 7.1: (True, False)}
        for dias, (avisa, sirve) in casos.items():
            state = {'ultima_ok': (ahora - timedelta(days=dias)).isoformat()}
            with self.subTest(dias), patch.object(nu, 'load_state', return_value=state), \
                    patch.object(hc, 'log'):
                r = asyncio.run(hc.run_checks({'Numeración CNMC': hc.check_numeracion}))
                self.assertEqual(r['Numeración CNMC'] is not None, avisa)
                self.assertEqual(nu.datos_al_dia(state, ahora), sirve)


if __name__ == '__main__':
    unittest.main()
