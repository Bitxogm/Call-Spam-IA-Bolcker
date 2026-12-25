"""listas_externas.py: parser, filtro, caducidad, parada ante bloqueos y emails.

HTML sintético con la estructura de TelefonoSpam (29/11/2026): no se guardan
páginas reales, que llevan comentarios con nombres.

python3 -m unittest discover -s vps_backend/tests -v
"""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import listas_externas as le  # noqa: E402

AHORA = datetime(2026, 11, 29, 4, 30, tzinfo=timezone.utc)
# Lo que llevan todas las páginas normales: el script de Cloudflare (no es un bloqueo) y el pie con el nombre
JSD = ('<script>var u=\'/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=1\';</script>'
       '<footer>© 2026 TelefonoSpam.com. Todos los derechos reservados.</footer>')

# Verificación de Cloudflare tal como la sirve con Accept-Language: es (03-05/12/2026)
CLOUDFLARE_ES = ('<!DOCTYPE html><html lang="es-ES"><head><title>Un momento…</title></head><body>'
                 '<noscript>Habilita JavaScript y las cookies para continuar</noscript>'
                 '<script>(function(){window._cf_chl_opt={cvId: \'3\'};})();</script></body></html>')
CLOUDFLARE_EN = '<html><head><title>Just a moment...</title></head><body>cf-chl-widget</body></html>'


# ── HTML sintético ───────────────────────────────────────────────
def comentario(numero, hace, tipo='Estafa', coms=1):
    return (f'<div id="comentario"><div id="voto_1">(0) <a href="#" title="Útil"></a></div>'
            f'<a href="/{numero}" title="Teléfono {numero}">{numero}</a> ({coms} comentarios) '
            f'&nbsp; Enviado por <strong>Anónimo</strong> hace <em>{hace}</em><br />'
            f'Tipo de llamada: <em>{tipo}</em><br />Me llamaron hace 3 días otra vez</div>')


def pagina_comentarios(*bloques):
    return f'<html><body><h1>Últimos comentarios</h1>{"".join(bloques)}{JSD}</body></html>'


def pagina_top(*numeros, desconocidos=('600000001',)):
    enlaces = ''.join(f'<a id="telf" href="/{n}" title="Teléfono {n}">{n}</a>' for n in numeros)
    otros = ''.join(f'<a href="/{n}">{n}</a>' for n in desconocidos)
    return (f'<div id="lista">{enlaces}<div style="clear:left;"></div></div><br />'
            f"<div id='pags'><span>1</span> <a href=\"/top-spam/2\">2</a></div>"
            f'<div id="lista"><span class="cat">Todav&iacute;a Desconocidos</span>'
            f'<a id="telf" href="/{desconocidos[0]}">{desconocidos[0]}</a>{otros}</div>{JSD}')


def ficha(denuncias=14, ultima='hace 2 días', tipos=None, fechas=()):
    tipos = tipos if tipos is not None else {'Estafa': 9, 'Sin especificar': 5, 'Fiable': 0}
    filas = ''.join(f'<div class="fr-fila"><span class="fr-et">{t}</span><span class="fr-zona">'
                    f'<i style="width:50%"></i></span><em>{c}</em></div>' for t, c in tipos.items())
    times = ''.join(f'<time datetime="{f}">hace <em>x</em></time>' for f in fechas)
    return (f'<ul class="fr-datos"><li>Denuncias<b>{denuncias}</b></li><li>Búsquedas<b>970</b></li>'
            f'<li>Última denuncia<b>{ultima}</b></li></ul><div class="fr-graf">{filas}</div>'
            f'<div id="comentario">{times}</div>{JSD}')


ROBOTS_OK = 'User-agent: *\nDisallow: /secure/\n\nUser-agent: GPTBot\nDisallow: /\n'


class WebFalsa:
    """Responde por ruta; registra lo que se pide y las pausas."""

    def __init__(self, paginas):
        self.paginas = paginas
        self.pedidas = []
        self.pausas = []

    def abrir(self, url):
        ruta = url.replace(le.BASE_URL, '')
        self.pedidas.append(ruta)
        respuesta = self.paginas.get(ruta, (404, ''))
        if isinstance(respuesta, Exception):
            raise respuesta
        if not isinstance(respuesta, tuple):
            respuesta = (200, respuesta)
        status, texto = respuesta[0], respuesta[1]
        cabeceras = respuesta[2] if len(respuesta) > 2 else {}
        return status, texto.encode('latin-1', errors='replace'), cabeceras

    def cliente(self):
        return le.Cliente(abrir=self.abrir, dormir=self.pausas.append)


class ConBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = os.path.join(self.tmp.name, 'listas.db')
        self.state = os.path.join(self.tmp.name, 'listas_state.json')
        self.conn = le.conectar(self.db)
        self.addCleanup(self.conn.close)
        for p in (patch.object(le, 'log'), patch.object(le, 'NUNCA_PATHS', ())):
            p.start()
            self.addCleanup(p.stop)

    def correr(self, web, ahora=AHORA, call_log=(), enviar=None):
        self.emails = []
        return le.main(ahora=ahora, cliente=web.cliente(),
                       enviar=enviar or (lambda a, c: self.emails.append(a)),
                       db_path=self.db, state_path=self.state, call_log=list(call_log))

    def estado(self, numero, fuente=le.FUENTE_WEB):
        f = le.fila(self.conn, numero, fuente)
        return f and f['estado']

    def web_normal(self, **fichas):
        paginas = {'/robots.txt': ROBOTS_OK,
                   '/ultimos-comentarios': pagina_comentarios(comentario('600000565', '6 horas')),
                   '/top-spam': pagina_top('11887', '600000151')}
        paginas['/600000565'] = fichas.get('f600000565', ficha())
        paginas['/600000151'] = fichas.get('f600000151', ficha(187, 'hace 6 años'))
        return WebFalsa(paginas)


# ── Números ──────────────────────────────────────────────────────
# La misma tabla que prueban la app (listaNegra.test.ts) y Android (NumeroTelefonoTest)
CASOS_CANONICOS = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                               '..', '..', 'tests-compartidos', 'numeros_canonicos.tsv')


class Numeros(unittest.TestCase):
    def test_normalizar_como_la_app(self):
        with open(CASOS_CANONICOS, encoding='utf-8') as f:
            casos = [l.rstrip('\n').split('\t') for l in f if l.strip() and not l.startswith('#')]
        self.assertGreater(len(casos), 20)
        for entrada, canonico in casos:
            with self.subTest(entrada):
                self.assertEqual(le.normalizar(entrada), canonico)
                self.assertEqual(le.normalizar(canonico), canonico)
        self.assertEqual(le.normalizar(None), '')

    def test_formato(self):
        for valido in ('600000565', '600000411', '700000000', '800000000'):
            self.assertTrue(le.formato_valido(valido), valido)
        for invalido in ('11887', '26262', '118278', '512345678', '3401413978', ''):
            self.assertFalse(le.formato_valido(invalido), invalido)

    def test_nunca_bloquear_del_repo(self):
        nunca = le.cargar_nunca([os.path.join(os.path.dirname(le.__file__), 'nunca_bloquear.txt')])
        for numero in ('112', '091', '062', '016', '024', '116111', '060', '919933065'):
            self.assertIn(numero, nunca)
        self.assertNotIn('911', nunca)   # el de EE. UU.

    def test_nunca_bloquear_local_y_comentarios(self):
        with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False) as f:
            f.write('# casa\n+34 600 11 22 33   # mamá\n\n')
        self.addCleanup(os.unlink, f.name)
        self.assertEqual(le.cargar_nunca([f.name, '/no/existe']), {'600112233'})

    def test_nunca_bloquear_un_extranjero_no_protege_a_un_espanol(self):
        with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False) as f:
            f.write('+31 6 19500457   # en Holanda\n')
        self.addCleanup(os.unlink, f.name)
        self.assertEqual(le.cargar_nunca([f.name]), {'+31619500457'})


# ── Parser ───────────────────────────────────────────────────────
class Parser(unittest.TestCase):
    def test_dias_relativo_por_exceso(self):
        casos = {'hace 6 horas': 1, 'hace 30 minutos': 1, 'hace 2 días': 2, 'hace 3 semanas': 21,
                 'hace un mes': 30, 'hace 2 meses': 60, 'hace 1 año': 365, 'hace 6 años': 2190,
                 'hace 6 aÃ±os': 2190, 'ayer': None}
        for texto, dias in casos.items():
            self.assertEqual(le.dias_relativo(texto), dias, texto)

    def test_comentarios(self):
        html = pagina_comentarios(comentario('600000565', '6 horas'),
                                  comentario('600000411', '19 horas', 'Posible timo', 2),
                                  comentario('600000565', '3 días'))
        self.assertEqual(le.parse_comentarios(html), [
            {'numero': '600000565', 'comentarios': 1, 'dias': 1, 'tipo': 'Estafa'},
            {'numero': '600000411', 'comentarios': 2, 'dias': 1, 'tipo': 'Posible timo'},
        ])

    def test_top_sin_los_desconocidos(self):
        self.assertEqual(le.parse_top(pagina_top('11887', '600000151', '11887')),
                         ['11887', '600000151'])
        self.assertEqual(le.parse_top('<html>otra cosa</html>'), [])

    def test_ficha(self):
        datos = le.parse_ficha(ficha(1379, 'hace 6 años', {'Posible timo': 64, 'Sin especificar': 80,
                                                           'Fiable': 5, 'Comercial': 7}), AHORA)
        self.assertEqual(datos['denuncias'], 1379)
        self.assertEqual(datos['fiable'], 5)
        self.assertEqual(datos['tipo'], 'Posible timo')
        self.assertEqual((AHORA - datos['ultima_denuncia']).days, 2190)

    def test_ficha_gana_la_fecha_exacta_mas_reciente(self):
        datos = le.parse_ficha(ficha(ultima='hace 2 meses',
                                     fechas=('2026-11-20T10:00:00+00:00', '2020-09-19T10:36:47+00:00')),
                               AHORA)
        self.assertEqual(datos['ultima_denuncia'], datetime(2026, 11, 20, 10, tzinfo=timezone.utc))

    def test_ficha_sin_datos_es_web_cambiada(self):
        with self.assertRaises(le.WebCambiada):
            le.parse_ficha('<html>nueva web</html>', AHORA)

    def test_bloqueo_no_salta_con_el_script_normal_de_cloudflare(self):
        self.assertFalse(le.es_pagina_de_bloqueo(ficha()))
        for pagina in ('<title>Just a moment...</title>', '<div class="cf-turnstile">',
                       '<script src="/cdn-cgi/challenge-platform/h/b/orchestrate"></script>',
                       '<div class="g-recaptcha">', 'window._cf_chl_opt={cf-chl-x}'):
            self.assertTrue(le.es_pagina_de_bloqueo(pagina), pagina)


# ── Filtro ───────────────────────────────────────────────────────
class Filtro(unittest.TestCase):
    def evaluar(self, numero='600000565', denuncias=14, fiable=0, dias=2, nunca=()):
        datos = {'denuncias': denuncias, 'fiable': fiable, 'tipo': 'Estafa',
                 'ultima_denuncia': None if dias is None else AHORA - timedelta(days=dias)}
        return le.evaluar(numero, datos, set(nunca), AHORA)

    def test_pasa(self):
        self.assertEqual(self.evaluar(), ('activo', None))
        self.assertEqual(self.evaluar(denuncias=10, dias=30), ('activo', None))

    def test_no_pasa(self):
        self.assertEqual(self.evaluar(denuncias=9), ('candidato', 'pocas denuncias'))
        self.assertEqual(self.evaluar(dias=31), ('candidato', 'antigua'))
        self.assertEqual(self.evaluar(dias=None), ('candidato', 'antigua'))
        self.assertEqual(self.evaluar(fiable=2, denuncias=20), ('descartado', 'fiable'))   # 10 %
        self.assertEqual(self.evaluar(fiable=1, denuncias=20), ('activo', None))           # 5 %
        self.assertEqual(self.evaluar(numero='11887'), ('descartado', 'formato'))
        self.assertEqual(self.evaluar(nunca=['600000565']), ('descartado', 'nunca bloquear'))


# ── Ejecución completa ───────────────────────────────────────────
class Ejecucion(ConBase):
    def test_ejecucion_buena(self):
        web = self.web_normal()
        self.assertEqual(self.correr(web), 0)
        self.assertEqual(self.estado('600000565'), 'activo')
        self.assertEqual(self.estado('600000151'), 'candidato')   # 187 denuncias, pero de hace 6 años
        self.assertIsNone(self.estado('11887'))                   # número corto: ni se mira
        self.assertEqual(web.pedidas, ['/robots.txt', '/ultimos-comentarios', '/top-spam',
                                       '/600000565', '/600000151'])
        self.assertEqual(web.pausas, [le.PAUSA_S] * 4)            # una pausa entre cada petición
        respuesta = le.respuesta_blacklist(AHORA, self.db, self.state)
        self.assertEqual(respuesta['estado'], 'ok')
        self.assertEqual([n['numero'] for n in respuesta['numeros']], ['600000565'])
        self.assertEqual(respuesta['numeros'][0]['fuentes'], ['telefonospam'])
        self.assertEqual(self.emails, [])

    def test_tope_de_fichas(self):
        numeros = [f'6000000{i:02d}' for i in range(40)]
        web = WebFalsa({'/robots.txt': ROBOTS_OK,
                        '/ultimos-comentarios': pagina_comentarios(*(comentario(n, '1 día') for n in numeros)),
                        '/top-spam': pagina_top('600000151'),
                        **{f'/{n}': ficha() for n in numeros}})
        self.correr(web)
        self.assertEqual(len(web.pedidas), 3 + le.MAX_FICHAS)

    def test_al_dia_siguiente_no_repite_fichas(self):
        self.correr(self.web_normal())
        web = self.web_normal()
        self.correr(web, AHORA + timedelta(days=1))
        self.assertEqual(web.pedidas, ['/robots.txt', '/ultimos-comentarios', '/top-spam'])
        web = self.web_normal()
        self.correr(web, AHORA + timedelta(days=8))   # pasados 7 días se revisa
        self.assertIn('/600000565', web.pedidas)

    def test_captcha_para_sin_reintentar_y_pausa_7_dias(self):
        web = self.web_normal()
        web.paginas['/600000565'] = '<html><title>Just a moment...</title></html>'
        self.assertEqual(self.correr(web), 0)   # un bloqueo no deja la unit en 'failed'
        self.assertEqual(web.pedidas[-1], '/600000565')
        self.assertEqual(web.pedidas.count('/600000565'), 1)
        self.assertNotIn('/600000151', web.pedidas)               # no sigue tras el bloqueo
        self.assertEqual(len(self.emails), 1)
        self.assertIn('bloqueada por TelefonoSpam hasta el 6/12', self.emails[0])
        respuesta = le.respuesta_blacklist(AHORA, self.db, self.state)
        self.assertEqual((respuesta['estado'], respuesta['pausado_hasta']), ('bloqueada', '2026-12-06'))

        # Durante la pausa, el timer arranca y no pide nada
        web2 = self.web_normal()
        self.assertEqual(self.correr(web2, AHORA + timedelta(days=3)), 0)
        self.assertEqual(web2.pedidas, [])
        self.assertEqual(self.emails, [])

        # Pasada la pausa, vuelve, y avisa de que funciona
        self.assertEqual(self.correr(self.web_normal(), AHORA + timedelta(days=7)), 0)
        self.assertEqual(self.emails, ['[Manolo] Lista externa: vuelve a funcionar'])

    def test_403_429_y_503(self):
        for status in (403, 429, 503):
            with self.subTest(status):
                web = self.web_normal()
                web.paginas['/ultimos-comentarios'] = (status, 'no')
                os.path.exists(self.state) and os.unlink(self.state)
                self.correr(web)
                self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'bloqueada')
                self.assertEqual(web.pedidas, ['/robots.txt', '/ultimos-comentarios'])

    def test_robots_que_prohibe(self):
        web = self.web_normal()
        web.paginas['/robots.txt'] = 'User-agent: SpamBlockerListas\nDisallow: /\n'
        self.correr(web)
        self.assertEqual(web.pedidas, ['/robots.txt'])
        self.assertIn('robots.txt prohíbe', le.load_state(self.state)['detalle'])

    def test_robots_404_es_sin_restricciones(self):
        web = self.web_normal()
        del web.paginas['/robots.txt']
        self.assertEqual(self.correr(web), 0)

    def test_robots_ilegible_para(self):
        web = self.web_normal()
        web.paginas['/robots.txt'] = (500, 'caído')
        self.assertEqual(self.correr(web), 1)
        self.assertEqual(web.pedidas, ['/robots.txt'])
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'error_red')

    def test_error_de_red_no_avisa(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = le.ErrorRed('timeout')
        self.correr(web)
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'error_red')
        self.assertEqual(self.emails, [])

    def test_web_cambiada_avisa_una_vez(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = '<html>rediseño</html>' + JSD   # su web, sin números
        self.correr(web)
        self.assertEqual(len(self.emails), 1)
        self.assertIn('ha cambiado su web', self.emails[0])
        self.correr(web, AHORA + timedelta(days=1))
        self.assertEqual(self.emails, [])                         # no repite cada día
        self.assertEqual(le.respuesta_blacklist(AHORA + timedelta(days=1), self.db, self.state)['estado'],
                         'web_cambiada')

    def test_si_el_email_falla_lo_reintenta_al_dia_siguiente(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = '<html>rediseño</html>' + JSD   # su web, sin números

        def falla(asunto, cuerpo):
            raise OSError('smtp caído')
        self.correr(web, enviar=falla)
        self.correr(web, AHORA + timedelta(days=1))
        self.assertEqual(len(self.emails), 1)

    def test_ficha_404_se_descarta(self):
        web = self.web_normal()
        del web.paginas['/600000151']
        self.assertEqual(self.correr(web), 0)
        self.assertEqual(self.estado('600000151'), 'descartado')


# ── Caducidad ────────────────────────────────────────────────────
class Caducidad(ConBase):
    def test_caduca_a_los_60_dias_sin_verse(self):
        self.correr(self.web_normal())
        # Desaparece de las últimas denuncias y su ficha se queda sin denuncias nuevas
        sin_el = self.web_normal(f600000565=ficha(ultima='hace 2 meses'))
        sin_el.paginas['/ultimos-comentarios'] = pagina_comentarios(comentario('699999999', '1 día'))
        sin_el.paginas['/699999999'] = ficha(3)
        self.correr(sin_el, AHORA + timedelta(days=59))
        self.assertEqual(self.estado('600000565'), 'activo')    # sigue activo hasta caducar
        self.correr(sin_el, AHORA + timedelta(days=61))
        self.assertEqual(self.estado('600000565'), 'caducado')
        # Vuelve si reaparece
        self.correr(self.web_normal(), AHORA + timedelta(days=62))
        self.assertEqual(self.estado('600000565'), 'activo')

    def test_no_caduca_si_la_ejecucion_falla(self):
        self.correr(self.web_normal())
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = '<html>rediseño</html>' + JSD   # su web, sin números
        self.correr(web, AHORA + timedelta(days=90))
        self.assertEqual(self.estado('600000565'), 'activo')

    def test_lo_tuyo_no_caduca(self):
        le.anadir_propio(self.conn, '+34 699 00 00 01', 'pasar_y_bloquear', AHORA, nunca=set())
        self.assertEqual(le.caducar(self.conn, AHORA + timedelta(days=400)), 0)
        self.assertEqual(self.estado('699000001', le.FUENTE_PROPIA), 'activo')


# ── Fuentes propias ──────────────────────────────────────────────
class Propias(ConBase):
    def llamada(self, numero, dias_atras, modo='AI'):
        return {'numero': numero, 'modo': modo,
                'timestamp_inicio': (AHORA - timedelta(days=dias_atras)).isoformat()}

    def test_atendida_dos_dias_distintos(self):
        log = [self.llamada('+34612345678', 1), self.llamada('612345678', 10),
               self.llamada('622222222', 1), self.llamada('622222222', 1),          # mismo día
               self.llamada('633333333', 1, 'FIXED'), self.llamada('633333333', 5, 'FIXED'),  # Modo 2
               self.llamada('644444444', 1), self.llamada('644444444', 40),          # fuera de los 30
               self.llamada('919933065', 1), self.llamada('919933065', 2)]           # nunca bloquear
        self.assertEqual(set(le.atendidas(log, AHORA, {'919933065'})), {'612345678'})
        dias, ultima = le.atendidas(log, AHORA, set())['612345678']
        self.assertEqual((dias, ultima), (2, AHORA - timedelta(days=1)))

    def test_un_extranjero_atendido_no_mete_a_un_espanol(self):
        log = [self.llamada('+31619500457', 1), self.llamada('+31619500457', 3)]
        self.assertEqual(le.atendidas(log, AHORA, set()), {})

    def test_propio_extranjero_con_su_prefijo(self):
        for escrito in ('+31 6 19500457', '0031619500457', '+31619500457'):
            self.assertEqual(le.anadir_propio(self.conn, escrito, 'pasar_y_bloquear', AHORA, nunca=set()),
                             '+31619500457')
        self.assertEqual([n['numero'] for n in le.lista_activa(self.conn)], ['+31619500457'])
        for malo in ('+31', '+3161', '+1234567890123456', '+34112', '346000000001'):
            with self.subTest(malo), self.assertRaises(ValueError):
                le.anadir_propio(self.conn, malo, 'pasar_y_bloquear', AHORA, nunca=set())

    def test_atendida_entra_y_caduca_desde_la_ultima_llamada(self):
        log = [self.llamada('612345678', 1), self.llamada('612345678', 3)]
        self.correr(self.web_normal(), call_log=log)
        self.assertEqual(self.estado('612345678', le.FUENTE_ATENDIDA), 'activo')
        numeros = le.respuesta_blacklist(AHORA, self.db, self.state)['numeros']
        self.assertIn({'numero': '612345678', 'fuentes': ['atendida'], 'denuncias': None,
                       'tipo': None, 'ultima_vez_visto': (AHORA - timedelta(days=1)).isoformat()},
                      numeros)
        self.correr(self.web_normal(), AHORA + timedelta(days=60), call_log=log)
        self.assertEqual(self.estado('612345678', le.FUENTE_ATENDIDA), 'caducado')

    def poner_en_nunca(self, *numeros):
        ruta = os.path.join(self.tmp.name, 'nunca_bloquear.local.txt')
        with open(ruta, 'w') as f:
            f.write(''.join(f'{n}   # Pixel de pruebas\n' for n in numeros))
        p = patch.object(le, 'NUNCA_PATHS', (ruta,))
        p.start()
        self.addCleanup(p.stop)

    def test_activo_que_entra_en_nunca_bloquear_sale_en_la_siguiente_ejecucion(self):
        log = [self.llamada('600000266', 1), self.llamada('600000266', 2)]
        self.correr(self.web_normal(), call_log=log)
        le.anadir_propio(self.conn, '699000001', 'pasar_y_bloquear', AHORA, nunca=set())
        self.assertEqual(self.estado('600000266', le.FUENTE_ATENDIDA), 'activo')
        self.assertEqual(self.estado('600000565'), 'activo')

        self.poner_en_nunca('+34 600 00 02 66', '600000565', '699000001')
        self.correr(self.web_normal(), AHORA + timedelta(days=1), call_log=log)
        for numero, fuente in (('600000266', le.FUENTE_ATENDIDA), ('600000565', le.FUENTE_WEB),
                               ('699000001', le.FUENTE_PROPIA)):
            f = le.fila(self.conn, numero, fuente)
            self.assertEqual((f['estado'], f['motivo']), ('descartado', 'nunca bloquear'), fuente)
        self.assertEqual(le.respuesta_blacklist(AHORA + timedelta(days=1), self.db, self.state)['numeros'], [])

    def test_get_blacklist_lo_quita_ya_sin_esperar_a_la_ejecucion(self):
        log = [self.llamada('600000266', 1), self.llamada('600000266', 2)]
        self.correr(self.web_normal(), call_log=log)
        self.poner_en_nunca('600000266')
        numeros = le.respuesta_blacklist(AHORA, self.db, self.state)['numeros']
        self.assertNotIn('600000266', [n['numero'] for n in numeros])
        self.assertIn('600000565', [n['numero'] for n in numeros])

    def test_tambien_durante_la_pausa(self):
        log = [self.llamada('600000266', 1), self.llamada('600000266', 2)]
        self.correr(self.web_normal(), call_log=log)
        le.save_state({'ultimo_resultado': 'pausado', 'pausado_hasta': '2026-12-06'}, self.state)
        self.poner_en_nunca('600000266')
        self.assertEqual(self.correr(self.web_normal(), AHORA + timedelta(days=1), call_log=log), 0)
        numeros = le.respuesta_blacklist(AHORA + timedelta(days=1), self.db, self.state)['numeros']
        self.assertNotIn('600000266', [n['numero'] for n in numeros])

    def test_si_sale_de_nunca_bloquear_puede_volver(self):
        log = [self.llamada('600000266', 1), self.llamada('600000266', 2)]
        self.poner_en_nunca('600000266')
        self.correr(self.web_normal(), call_log=log)
        self.assertIsNone(self.estado('600000266', le.FUENTE_ATENDIDA))
        self.poner_en_nunca()
        self.correr(self.web_normal(), AHORA + timedelta(hours=1), call_log=log)
        self.assertEqual(self.estado('600000266', le.FUENTE_ATENDIDA), 'activo')

    def test_propio_valida(self):
        with self.assertRaises(ValueError):
            le.anadir_propio(self.conn, '612345678', 'otro', AHORA, nunca=set())
        with self.assertRaises(ValueError):
            le.anadir_propio(self.conn, '11887', 'pasar_y_bloquear', AHORA, nunca=set())
        with self.assertRaises(le.EnNuncaBloquear):
            le.anadir_propio(self.conn, '919933065', 'pasar_y_bloquear', AHORA, nunca={'919933065'})
        # Lo decides tú: vale aunque no tenga el formato de la fuente externa
        self.assertEqual(le.anadir_propio(self.conn, '512345678', 'pasar_y_bloquear', AHORA, nunca=set()),
                         '512345678')

    def test_un_numero_de_varias_fuentes_sale_una_vez(self):
        self.correr(self.web_normal())
        le.anadir_propio(self.conn, '600000565', 'pasar_y_bloquear', AHORA, nunca=set())
        numeros = le.respuesta_blacklist(AHORA, self.db, self.state)['numeros']
        self.assertEqual(len(numeros), 1)
        self.assertEqual(numeros[0]['fuentes'], ['pasar_y_bloquear', 'telefonospam'])
        self.assertEqual(numeros[0]['denuncias'], 14)


# ── Estado público ───────────────────────────────────────────────
class EstadoPublico(unittest.TestCase):
    def estado(self, state, ahora=AHORA):
        return le.estado_publico(state, ahora)['estado']

    def test_estados(self):
        ok = (AHORA - timedelta(hours=2)).isoformat()
        self.assertEqual(self.estado({'ultimo_resultado': 'ok', 'ultima_ok': ok}), 'ok')
        self.assertEqual(self.estado({'ultimo_resultado': 'error_red', 'ultima_ok': ok}), 'error_red')
        self.assertEqual(self.estado({'ultimo_resultado': 'web_cambiada', 'ultima_ok': ok}), 'web_cambiada')
        self.assertEqual(self.estado({}), 'sin_datos')
        viejo = (AHORA - timedelta(days=3)).isoformat()
        self.assertEqual(self.estado({'ultimo_resultado': 'error_red', 'ultima_ok': viejo}), 'sin_datos')

    def test_gana_el_mas_grave(self):
        viejo = (AHORA - timedelta(days=10)).isoformat()
        pausado = {'ultimo_resultado': 'bloqueada', 'ultima_ok': viejo, 'pausado_hasta': '2026-12-06'}
        self.assertEqual(self.estado(pausado), 'bloqueada')
        self.assertEqual(self.estado({**pausado, 'ultimo_resultado': 'web_cambiada'}), 'bloqueada')
        # el día que acaba la pausa ya no está en pausa
        self.assertEqual(self.estado(pausado, datetime(2026, 12, 6, 5, tzinfo=timezone.utc)), 'sin_datos')

    def test_respuesta_sin_base_ni_estado(self):
        with tempfile.TemporaryDirectory() as d, patch.object(le, 'NUNCA_PATHS', ()):
            r = le.respuesta_blacklist(AHORA, os.path.join(d, 'listas.db'), os.path.join(d, 'x.json'))
        self.assertEqual((r['estado'], r['numeros'], r['detalle']), ('sin_datos', [], 'nunca ha terminado bien'))


# ── TelefonoSpam bloquea el acceso automático (desde el 05/12/2026) ───────
class Bloqueada(ConBase):
    TEXTO_EMAIL = ('TelefonoSpam bloquea el acceso automático (Cloudflare). Pausado 7 días. '
                   'No es un fallo de la app.')

    def correr_con_cuerpos(self, web, **kw):
        self.cuerpos = []
        return le.main(ahora=kw.get('ahora', AHORA), cliente=web.cliente(),
                       enviar=lambda a, c: (self.emails.append(a), self.cuerpos.append(c)),
                       db_path=self.db, state_path=self.state, call_log=[])

    def setUp(self):
        super().setUp()
        self.emails = []

    def test_el_caso_real_403_de_cloudflare_en_las_dos_paginas(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = (403, CLOUDFLARE_ES)
        web.paginas['/top-spam'] = (403, CLOUDFLARE_ES)
        self.assertEqual(self.correr_con_cuerpos(web), 0)          # no es un error de la unit
        self.assertEqual(web.pedidas, ['/robots.txt', '/ultimos-comentarios'])   # ni una más
        estado = le.load_state(self.state)
        self.assertEqual((estado['ultimo_resultado'], estado['pausado_hasta']), ('bloqueada', '2026-12-06'))
        self.assertIn('verificación de Cloudflare', estado['detalle'])
        self.assertEqual(len(self.emails), 1)
        self.assertIn(self.TEXTO_EMAIL, self.cuerpos[0])
        self.assertNotIn('web_cambiada', str(estado))

    def test_verificacion_con_200_en_espanol_no_es_web_cambiada(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = CLOUDFLARE_ES        # 200, "Un momento…"
        self.assertEqual(self.correr_con_cuerpos(web), 0)
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'bloqueada')

    def test_un_200_que_no_es_de_telefonospam_es_un_bloqueo(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = '<html><body>Comprobando tu navegador</body></html>'
        self.correr_con_cuerpos(web)
        self.assertIn('no es de TelefonoSpam', le.load_state(self.state)['detalle'])
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'bloqueada')

    def test_cabecera_cf_mitigated(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = (200, pagina_comentarios(comentario('600000565', '1 día')),
                                               {'cf-mitigated': 'challenge'})
        self.correr_con_cuerpos(web)
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'bloqueada')

    def test_una_pagina_de_su_web_sin_numeros_sigue_siendo_web_cambiada(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = '<html><h1>Rediseño</h1>' + JSD + '</html>'
        self.assertEqual(self.correr_con_cuerpos(web), 1)
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'web_cambiada')

    def test_durante_los_7_dias_no_hay_ni_una_peticion_ni_otro_email(self):
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = (403, CLOUDFLARE_ES)
        self.correr_con_cuerpos(web)
        for dias in range(1, 7):
            web2 = self.web_normal()
            self.assertEqual(self.correr_con_cuerpos(web2, ahora=AHORA + timedelta(days=dias)), 0)
            self.assertEqual(web2.pedidas, [], dias)
        self.assertEqual(len(self.emails), 1)

    def test_si_sigue_bloqueada_al_volver_una_sola_peticion_y_sin_email_nuevo(self):
        bloqueada = self.web_normal()
        bloqueada.paginas['/robots.txt'] = (403, CLOUDFLARE_ES)
        self.correr_con_cuerpos(bloqueada)
        otra = self.web_normal()
        otra.paginas['/robots.txt'] = (403, CLOUDFLARE_ES)
        self.correr_con_cuerpos(otra, ahora=AHORA + timedelta(days=7))
        self.assertEqual(otra.pedidas, ['/robots.txt'])
        self.assertEqual(len(self.emails), 1)                      # mismo estado: sin repetir
        self.assertEqual(le.load_state(self.state)['pausado_hasta'], '2026-12-13')

    def test_lo_guardado_no_caduca_por_un_bloqueo(self):
        self.correr(self.web_normal())
        self.assertEqual(self.estado('600000565'), 'activo')
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = (403, CLOUDFLARE_ES)
        self.correr_con_cuerpos(web, ahora=AHORA + timedelta(days=90))
        self.assertEqual(self.estado('600000565'), 'activo')

    def test_estado_viejo_pausado_se_lee_como_bloqueada_sin_repetir_email(self):
        le.save_state({'ultimo_resultado': 'pausado', 'avisado': 'pausado',
                       'pausado_hasta': '2026-11-30'}, self.state)
        web = self.web_normal()
        web.paginas['/ultimos-comentarios'] = (403, CLOUDFLARE_ES)
        self.correr_con_cuerpos(web)
        self.assertEqual(self.emails, [])
        self.assertEqual(le.load_state(self.state)['avisado'], 'bloqueada')


class RankingSecundario(ConBase):
    def test_un_fallo_del_ranking_no_aborta(self):
        fallos = ((500, 'caído'), le.ErrorRed('timeout'), '<html>sin lista</html>' + JSD)
        for k, fallo in enumerate(fallos):
            with self.subTest(fallo=str(fallo)[:20]):
                web = self.web_normal()
                web.paginas['/top-spam'] = fallo
                # 8 días entre casos: las fichas vuelven a tocar y se ve que se piden
                self.assertEqual(self.correr(web, AHORA + timedelta(days=8 * k)), 0)
                self.assertIn('/600000565', web.pedidas)           # sigue con las fichas
                self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'ok')
                self.assertTrue(any('AVISO' in str(c) for c in le.log.call_args_list))

    def test_ranking_bloqueado_guarda_los_comentarios_y_para(self):
        web = self.web_normal()
        web.paginas['/top-spam'] = (403, CLOUDFLARE_ES)
        self.assertEqual(self.correr(web), 0)
        self.assertEqual(web.pedidas, ['/robots.txt', '/ultimos-comentarios', '/top-spam'])
        self.assertEqual(self.estado('600000565'), 'candidato')    # guardado, sin ficha
        self.assertEqual(le.load_state(self.state)['ultimo_resultado'], 'bloqueada')


class SinEvadir(unittest.TestCase):
    def test_siempre_el_mismo_user_agent_y_ninguna_cabecera_mas(self):
        """Prohibido evadir el bloqueo: ni otro User-Agent ni cabeceras de navegador."""
        vistas = []

        class Respuesta:
            status = 200
            headers = {}

            def read(self):
                return b'ok'

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def urlopen(req, timeout):
            vistas.append(dict(req.header_items()))
            return Respuesta()

        with patch.object(le.urllib.request, 'urlopen', urlopen):
            for _ in range(3):
                le.Cliente._abrir_urllib(le.BASE_URL + '/top-spam')
        self.assertEqual(len({str(v) for v in vistas}), 1)
        self.assertEqual(vistas[0], {'User-agent': le.USER_AGENT, 'Accept-language': 'es-ES,es;q=0.9'})
        self.assertNotIn('Mozilla/5.0 (X11', le.USER_AGENT)
        self.assertIn('compatible; SpamBlockerListas', le.USER_AGENT)

    def test_no_usa_herramientas_de_evasion(self):
        codigo = open(le.__file__, encoding='utf-8').read().lower()
        for prohibido in ('cloudscraper', 'selenium', 'playwright', 'undetected', 'proxies', 'socks'):
            self.assertNotIn(prohibido, codigo, prohibido)


if __name__ == '__main__':
    unittest.main()
