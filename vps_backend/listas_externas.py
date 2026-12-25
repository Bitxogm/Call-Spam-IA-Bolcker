#!/root/ai_bridge/venv/bin/python3
"""listas_externas.py — lista negra externa: TelefonoSpam y datos propios.

Lo lanza manolo-listas.timer una vez al día. Lee lo mínimo de TelefonoSpam
(robots.txt, últimas denuncias, la primera página del ranking y hasta 30 fichas,
con 10 s de pausa), suma los números que atienden los personajes y guarda todo
en listas.db. control_api.py sirve el resultado en GET /blacklist.

Si TelefonoSpam bloquea el acceso automático (403, 429, 503 o la verificación de
Cloudflare) se para ese día, se pausa 7 días y avisa por email. Nunca se intenta
evadir: ni otro User-Agent, ni cabeceras falsas, ni navegadores sin cabeza.
Spec: docs/specs/lista-negra-externa.md · ADR-001 y ADR-002 en docs/decisions.md.

Solo librería estándar: control_api.py lo importa.
"""
import os
import re
import sys
import json
import time
import sqlite3
import urllib.error
import urllib.request
import urllib.robotparser
from datetime import date, datetime, timedelta, timezone

BRIDGE_DIR = '/root/ai_bridge'
DB_PATH = os.path.join(BRIDGE_DIR, 'listas.db')
STATE_PATH = os.path.join(BRIDGE_DIR, 'listas_state.json')
CALL_LOG_PATH = os.path.join(BRIDGE_DIR, 'call_log.json')
NUNCA_PATHS = (
    os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nunca_bloquear.txt'),
    os.path.join(BRIDGE_DIR, 'nunca_bloquear.local.txt'),   # teléfonos personales, sin versionar
)

BASE_URL = 'https://www.telefonospam.com'
UA_TOKEN = 'SpamBlockerListas'
USER_AGENT = f'Mozilla/5.0 (compatible; {UA_TOKEN}/1.0)'
PAUSA_S = 10                # entre peticiones
TIMEOUT_S = 15              # por petición
MAX_FICHAS = 30             # por ejecución
REVISION_DIAS = 7           # un activo se vuelve a mirar pasados estos días
PAUSA_BLOQUEO_DIAS = 7      # tras un 403, 429 o CAPTCHA
DIAS_SIN_DATOS = 3          # sin una ejecución buena: 'sin_datos'
ATENDIDA_MIN_DIAS = 2       # días distintos que tiene que haber llamado…
ATENDIDA_VENTANA_DIAS = 30  # …en esta ventana

FUENTE_WEB = 'telefonospam'
FUENTE_PROPIA = 'pasar_y_bloquear'
FUENTE_ATENDIDA = 'atendida'
FUENTES_QUE_CADUCAN = (FUENTE_WEB, FUENTE_ATENDIDA)   # lo que decides tú no caduca

# Respuestas con las que el sitio dice "no" al acceso automático
ESTADOS_HTTP_BLOQUEO = (403, 429, 503)

# Marcas de una página de bloqueo. Ojo: las páginas normales ya cargan
# /cdn-cgi/challenge-platform/scripts/jsd/…, así que "challenge-platform" a secas no vale.
MARCAS_BLOQUEO = ('cf-chl-', '_cf_chl_opt', 'challenges.cloudflare.com',
                  '/cdn-cgi/challenge-platform/h/', 'g-recaptcha', 'h-captcha', 'cf-turnstile')
# Cloudflare traduce la página según Accept-Language: con 'es' el título es "Un momento…"
TITULO_BLOQUEO = re.compile(r'<title>\s*(just a moment|un momento|attention required|'
                            r'verificando|access denied|acceso denegado)', re.IGNORECASE)
# Todas las páginas de TelefonoSpam llevan su nombre (título y pie). Si una
# respuesta 200 no lo lleva, no es suya: es la verificación de Cloudflare.
MARCA_DEL_SITIO = 'telefonospam'

ESTADOS_CON_EMAIL = ('bloqueada', 'web_cambiada')   # 'sin_datos' lo avisa el healthcheck


def _env_num(nombre, defecto, tipo=float):
    try:
        return tipo(os.getenv(nombre, defecto))
    except ValueError:
        return tipo(defecto)


MIN_DENUNCIAS = _env_num('LISTAS_MIN_DENUNCIAS', 10, int)
MAX_DIAS = _env_num('LISTAS_MAX_DIAS', 30, int)
MAX_FIABLE = _env_num('LISTAS_MAX_FIABLE', 0.10)
CADUCIDAD_DIAS = _env_num('LISTAS_CADUCIDAD_DIAS', 60, int)


class Bloqueo(Exception):
    """403, 429, 503, verificación de Cloudflare, CAPTCHA o robots.txt que lo prohíbe:
    se para ese día y 7 más, sin reintentar."""


class WebCambiada(Exception):
    """El HTML ya no tiene la estructura que espera el parser."""


class ErrorRed(Exception):
    """Timeout, 5xx o red caída: se vuelve a intentar mañana."""


class NoEncontrada(Exception):
    """404 en una ficha: el número ya no existe en la web."""


class EnNuncaBloquear(ValueError):
    """El número está en la lista "nunca bloquear"."""


def log(msg):
    sys.stderr.write(f'LISTAS: {msg}\n')
    sys.stderr.flush()


def ahora_utc():
    return datetime.now(timezone.utc)


def _iso(dt):
    return dt.isoformat(timespec='seconds') if dt else None


def _de_iso(texto):
    if not texto:
        return None
    try:
        dt = datetime.fromisoformat(texto)
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ── Números ──────────────────────────────────────────────────────
def normalizar(numero):
    """La forma canónica de un número, la única que se guarda y se compara.

    Españoles, 9 cifras sin prefijo ('600000000'); extranjeros, E.164 completo
    ('+31619500457'), que nunca se recortan. Sin cifras, ''.

    Misma función que normalizarNumero() (src/utils/listaNegra.ts) y
    NumeroTelefono.canonico() (Java). Las tres se prueban con
    tests-compartidos/numeros_canonicos.tsv: si cambia una, cambian las tres.
    """
    texto = str(numero or '')
    cifras = re.sub(r'[^0-9]', '', texto)
    internacional = re.sub(r'[^0-9+]', '', texto).startswith('+')
    if cifras.startswith('00'):
        cifras, internacional = cifras[2:], True
    if not cifras:
        return ''
    if cifras.startswith('34'):
        resto = cifras[2:]
        if len(resto) == 9 or (internacional and len(resto) < 9):
            return resto
    # Más cifras que un número español y sin 0 delante: lleva prefijo de país aunque falte el +
    if internacional or (len(cifras) > 9 and not cifras.startswith('0')):
        return '+' + cifras
    return cifras


def bloqueable(numero):
    """Un número canónico completo: 9 cifras españolas o un extranjero con su prefijo."""
    return bool(re.fullmatch(r'[0-9]{9}|\+(?!34)[0-9]{8,15}', numero or ''))


def formato_valido(numero):
    """Fijo o móvil español: 9 dígitos que empiezan por 6, 7, 8 o 9. Fuera los cortos."""
    return bool(re.fullmatch(r'[6789]\d{8}', numero or ''))


def cargar_nunca(rutas=None):
    nunca = set()
    for ruta in rutas or NUNCA_PATHS:
        try:
            with open(ruta, encoding='utf-8') as f:
                for linea in f:
                    numero = normalizar(linea.split('#', 1)[0].strip())
                    if numero:
                        nunca.add(numero)
        except FileNotFoundError:
            continue
    return nunca


# ── Parser de TelefonoSpam ───────────────────────────────────────
_RELATIVO = re.compile(r'hace\s+(\d+|una?)\s+(seg|min|hora|sem|mes|d|a)', re.IGNORECASE)


def dias_relativo(texto):
    """'hace 6 horas' → 1, 'hace 2 meses' → 60, 'hace 6 años' → 2190. Siempre por exceso."""
    m = _RELATIVO.search(texto or '')
    if not m:
        return None
    n = 1 if m.group(1).lower() in ('un', 'una') else int(m.group(1))
    unidad = m.group(2).lower()
    if unidad in ('seg', 'min', 'hora'):
        return 1
    return n * {'d': 1, 'sem': 7, 'mes': 30, 'a': 365}[unidad]


def _entero(texto):
    return int(re.sub(r'\D', '', texto) or 0)


def parse_comentarios(html):
    """Últimas denuncias: [{numero, comentarios, dias, tipo}], sin repetir números."""
    vistos = {}
    for bloque in html.split('<div id="comentario">')[1:]:
        m = re.search(r'<a href="/(\d+)"[^>]*>\1</a>', bloque)
        if not m:
            continue
        numero = m.group(1)
        coms = re.search(r'\((\d+) comentarios?\)', bloque)
        hace = re.search(r'Enviado por.*?hace\s*<em>([^<]+)</em>', bloque, re.S)
        tipo = re.search(r'Tipo de llamada:\s*<em>([^<]+)</em>', bloque)
        dias = dias_relativo('hace ' + hace.group(1)) if hace else None
        previo = vistos.get(numero)
        if previo and (previo['dias'] or 0) <= (dias or 0):
            continue
        vistos[numero] = {
            'numero': numero,
            'comentarios': int(coms.group(1)) if coms else None,
            'dias': dias,
            'tipo': tipo.group(1).strip() if tipo else None,
        }
    return list(vistos.values())


def parse_top(html):
    """Números del ranking, solo el primer bloque ('Todavía desconocidos' es otra cosa)."""
    inicio = html.find('<div id="lista">')
    if inicio < 0:
        return []
    fin = html.find("id='pags'", inicio)
    bloque = html[inicio:fin if fin > 0 else None]
    numeros = []
    for numero in re.findall(r'<a id="telf" href="/(\d+)"', bloque):
        if numero not in numeros:
            numeros.append(numero)
    return numeros


def parse_ficha(html, ahora):
    """{denuncias, fiable, tipo, ultima_denuncia}. Sin el bloque de datos: WebCambiada."""
    datos = re.search(r'<ul class="fr-datos">(.*?)</ul>', html, re.S)
    if not datos:
        raise WebCambiada('ficha sin el bloque de datos (fr-datos)')
    denuncias = re.search(r'Denuncias\s*<b>([\d.]+)</b>', datos.group(1))
    if not denuncias:
        raise WebCambiada('ficha sin el número de denuncias')
    ultima_txt = re.search(r'ltima denuncia\s*<b>([^<]+)</b>', datos.group(1))

    tipos = {}
    for nombre, cuenta in re.findall(
            r'<div class="fr-fila"><span class="fr-et">([^<]+)</span>.*?<em>([\d.]+)</em>', html, re.S):
        tipos[nombre.strip()] = _entero(cuenta)
    candidatos = {t: c for t, c in tipos.items() if t not in ('Sin especificar', 'Fiable')}
    tipo = max(candidatos, key=candidatos.get) if candidatos else None

    # La fecha exacta de cada denuncia (<time datetime>) y, por si alguna no tiene
    # comentario visible, la "Última denuncia" relativa. Gana la más reciente.
    fechas = [f for f in (_de_iso(t) for t in re.findall(r'<time datetime="([^"]+)"', html)) if f]
    if ultima_txt:
        dias = dias_relativo(ultima_txt.group(1))
        if dias is not None:
            fechas.append(ahora - timedelta(days=dias))
    return {
        'denuncias': _entero(denuncias.group(1)),
        'fiable': tipos.get('Fiable', 0),
        'tipo': tipo,
        'ultima_denuncia': max(fechas) if fechas else None,
    }


def es_pagina_de_bloqueo(texto, cabeceras=None):
    if (cabeceras or {}).get('cf-mitigated', '').lower() == 'challenge':
        return True
    texto = texto or ''
    bajo = texto.lower()
    return any(marca in bajo for marca in MARCAS_BLOQUEO) or bool(TITULO_BLOQUEO.search(texto))


def es_pagina_del_sitio(texto):
    return MARCA_DEL_SITIO in (texto or '').lower()


def evaluar(numero, ficha, nunca, ahora):
    """(estado, motivo). 'activo' solo si pasa todo el filtro (spec, sección 4)."""
    if numero in nunca:
        return 'descartado', 'nunca bloquear'
    if not formato_valido(numero):
        return 'descartado', 'formato'
    denuncias = ficha['denuncias']
    if denuncias and ficha['fiable'] / denuncias >= MAX_FIABLE:
        return 'descartado', 'fiable'
    if denuncias < MIN_DENUNCIAS:
        return 'candidato', 'pocas denuncias'
    ultima = ficha['ultima_denuncia']
    if ultima is None or (ahora - ultima).days > MAX_DIAS:
        return 'candidato', 'antigua'
    return 'activo', None


def es_reciente(ficha, ahora):
    ultima = ficha['ultima_denuncia']
    return ultima is not None and (ahora - ultima).days <= MAX_DIAS


# ── Cliente HTTP ─────────────────────────────────────────────────
class Cliente:
    """Una petición cada PAUSA_S, sin reintentos, respetando robots.txt."""

    def __init__(self, abrir=None, dormir=time.sleep, pausa=PAUSA_S):
        self.abrir = abrir or self._abrir_urllib
        self.dormir = dormir
        self.pausa = pausa
        self.peticiones = 0
        self.robots = None

    @staticmethod
    def _abrir_urllib(url):
        req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT,
                                                   'Accept-Language': 'es-ES,es;q=0.9'})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                return r.status, r.read(), {k.lower(): v for k, v in r.headers.items()}
        except urllib.error.HTTPError as e:
            try:
                cuerpo = e.read()
            except Exception:
                cuerpo = b''
            cabeceras = {k.lower(): v for k, v in (e.headers or {}).items()}
            return e.code, cuerpo, cabeceras
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise ErrorRed(f'{url}: {e}') from e

    def _pedir(self, ruta):
        if self.peticiones:
            self.dormir(self.pausa)
        self.peticiones += 1
        respuesta = self.abrir(BASE_URL + ruta)
        status, cuerpo = respuesta[0], respuesta[1]
        cabeceras = respuesta[2] if len(respuesta) > 2 else {}
        # La web declara ISO-8859-1 y mezcla trozos en UTF-8: latin-1 nunca falla,
        # y todo lo que se busca (números, etiquetas) es ASCII.
        return status, (cuerpo or b'').decode('latin-1'), cabeceras

    def _comprobar_bloqueo(self, ruta, status, texto, cabeceras):
        if status in ESTADOS_HTTP_BLOQUEO:
            raise Bloqueo(f'{status} en {ruta}'
                          + (' (verificación de Cloudflare)' if es_pagina_de_bloqueo(texto, cabeceras) else ''))
        if es_pagina_de_bloqueo(texto, cabeceras):
            raise Bloqueo(f'{status} en {ruta} (verificación de Cloudflare o CAPTCHA)')

    def cargar_robots(self):
        status, texto, cabeceras = self._pedir('/robots.txt')
        self._comprobar_bloqueo('/robots.txt', status, texto, cabeceras)
        if status >= 500:
            raise ErrorRed(f'{status} en /robots.txt')
        self.robots = urllib.robotparser.RobotFileParser()
        # 404 = sin restricciones, como dice el estándar
        self.robots.parse(texto.splitlines() if status == 200 else [])

    def get(self, ruta):
        if self.robots is None:
            raise RuntimeError('cargar_robots() antes de pedir páginas')
        if not self.robots.can_fetch(UA_TOKEN, BASE_URL + ruta):
            raise Bloqueo(f'robots.txt prohíbe {ruta}')
        status, texto, cabeceras = self._pedir(ruta)
        self._comprobar_bloqueo(ruta, status, texto, cabeceras)
        if status == 404:
            raise NoEncontrada(ruta)
        if status != 200:
            raise ErrorRed(f'{status} en {ruta}')
        if not es_pagina_del_sitio(texto):
            raise Bloqueo(f'200 en {ruta} con una página que no es de TelefonoSpam '
                          f'(verificación de Cloudflare sin marcas conocidas)')
        return texto


# ── Base de datos ────────────────────────────────────────────────
ESQUEMA = '''
CREATE TABLE IF NOT EXISTS numeros_externos (
    numero            TEXT NOT NULL,
    fuente            TEXT NOT NULL,
    denuncias         INTEGER,
    fiable            INTEGER,
    tipo              TEXT,
    ultima_denuncia   TEXT,
    primera_vez_visto TEXT NOT NULL,
    ultima_vez_visto  TEXT,
    ficha_revisada    TEXT,
    estado            TEXT NOT NULL DEFAULT 'candidato',
    motivo            TEXT,
    PRIMARY KEY (numero, fuente)
)'''


def conectar(ruta=None):
    conn = sqlite3.connect(ruta or DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')   # control_api.py lee mientras se escribe
    conn.execute(ESQUEMA)
    return conn


def fila(conn, numero, fuente):
    return conn.execute('SELECT * FROM numeros_externos WHERE numero = ? AND fuente = ?',
                        (numero, fuente)).fetchone()


def guardar(conn, numero, fuente, ahora, visto=None, **campos):
    """Inserta o actualiza. `visto` (datetime) mueve ultima_vez_visto, de la que sale la caducidad."""
    if visto is not None:
        campos['ultima_vez_visto'] = _iso(visto)
    if fila(conn, numero, fuente) is None:
        campos.setdefault('estado', 'candidato')
        columnas = ['numero', 'fuente', 'primera_vez_visto', *campos]
        valores = [numero, fuente, _iso(ahora), *campos.values()]
        conn.execute(f'INSERT INTO numeros_externos ({", ".join(columnas)}) '
                     f'VALUES ({", ".join("?" * len(columnas))})', valores)
    elif campos:
        asignaciones = ', '.join(f'{c} = ?' for c in campos)
        conn.execute(f'UPDATE numeros_externos SET {asignaciones} WHERE numero = ? AND fuente = ?',
                     [*campos.values(), numero, fuente])


def caducar(conn, ahora):
    """Los activos que caducan y llevan CADUCIDAD_DIAS sin verse. Devuelve cuántos."""
    limite = _iso(ahora - timedelta(days=CADUCIDAD_DIAS))
    marcas = ', '.join('?' * len(FUENTES_QUE_CADUCAN))
    cur = conn.execute(
        f"UPDATE numeros_externos SET estado = 'caducado', motivo = ? "
        f"WHERE estado = 'activo' AND fuente IN ({marcas}) AND ultima_vez_visto < ?",
        (f'{CADUCIDAD_DIAS} días sin verse', *FUENTES_QUE_CADUCAN, limite))
    return cur.rowcount


def fichas_pendientes(conn, candidatos, ahora, maximo=MAX_FICHAS):
    """Qué fichas pedir: primero las nunca vistas, luego los activos y los candidatos
    de los listados de hoy que llevan más de REVISION_DIAS sin revisar."""
    limite = _iso(ahora - timedelta(days=REVISION_DIAS))
    nuevas, viejas = [], []
    for numero in candidatos:
        f = fila(conn, numero, FUENTE_WEB)
        if f is None or f['ficha_revisada'] is None or f['estado'] == 'caducado':
            nuevas.append(numero)   # un caducado que reaparece se mira ya: puede volver
        elif f['estado'] in ('activo', 'candidato') and f['ficha_revisada'] < limite:
            viejas.append((f['ficha_revisada'], numero))
    activos = conn.execute(
        "SELECT numero, ficha_revisada FROM numeros_externos WHERE fuente = ? AND estado = 'activo' "
        "AND ficha_revisada < ? ORDER BY ficha_revisada", (FUENTE_WEB, limite)).fetchall()
    viejas += [(r['ficha_revisada'], r['numero']) for r in activos]
    orden = nuevas + [n for _, n in sorted(set(viejas))]
    pendientes = []
    for numero in orden:
        if numero not in pendientes:
            pendientes.append(numero)
    return pendientes[:maximo]


def aplicar_nunca(conn, nunca):
    """Lo que está en "nunca bloquear" sale de la lista, venga de la fuente que venga,
    aunque ya estuviera activo. Devuelve cuántos ha descartado."""
    if not nunca:
        return 0
    marcas = ', '.join('?' * len(nunca))
    cur = conn.execute(
        f"UPDATE numeros_externos SET estado = 'descartado', motivo = 'nunca bloquear' "
        f"WHERE estado IN ('activo', 'candidato') AND numero IN ({marcas})", sorted(nunca))
    return cur.rowcount


# ── Fuentes propias ──────────────────────────────────────────────
def load_call_log(ruta=None):
    try:
        with open(ruta or CALL_LOG_PATH) as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []


def atendidas(call_log, ahora, nunca):
    """{numero: (dias_distintos, ultima_llamada)} de los que atendió un personaje
    ATENDIDA_MIN_DIAS días distintos o más en los últimos ATENDIDA_VENTANA_DIAS."""
    desde = ahora - timedelta(days=ATENDIDA_VENTANA_DIAS)
    por_numero = {}
    for r in call_log:
        if not isinstance(r, dict) or r.get('modo') != 'AI':
            continue
        numero = normalizar(r.get('numero'))
        cuando = _de_iso(r.get('timestamp_inicio'))
        if not formato_valido(numero) or numero in nunca or cuando is None or cuando < desde:
            continue
        dias, ultima = por_numero.get(numero, (set(), cuando))
        dias.add(cuando.date())
        por_numero[numero] = (dias, max(ultima, cuando))
    return {n: (len(d), u) for n, (d, u) in por_numero.items() if len(d) >= ATENDIDA_MIN_DIAS}


def guardar_atendidas(conn, call_log, ahora, nunca):
    encontrados = atendidas(call_log, ahora, nunca)
    for numero, (dias, ultima) in encontrados.items():
        guardar(conn, numero, FUENTE_ATENDIDA, ahora, visto=ultima,
                denuncias=dias, estado='activo', motivo=None)
    return len(encontrados)


def anadir_propio(conn, numero, origen, ahora=None, nunca=None):
    """POST /blacklist/propios. Lo has decidido tú: basta con que sea un
    número completo, español o extranjero."""
    if origen != FUENTE_PROPIA:
        raise ValueError(f'origen no válido: {origen!r}')
    normalizado = normalizar(numero)
    if not bloqueable(normalizado):
        raise ValueError('el número tiene que tener 9 dígitos, o su prefijo de país si es extranjero')
    if normalizado in (nunca if nunca is not None else cargar_nunca()):
        raise EnNuncaBloquear(normalizado)
    ahora = ahora or ahora_utc()
    guardar(conn, normalizado, FUENTE_PROPIA, ahora, visto=ahora, estado='activo', motivo=None)
    conn.commit()
    return normalizado


# ── Estado del scraper ───────────────────────────────────────────
def load_state(ruta=None):
    try:
        with open(ruta or STATE_PATH) as f:
            data = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}
    if not isinstance(data, dict):
        return {}
    # Hasta el 06/12/2026 el bloqueo se llamaba 'pausado'
    for clave in ('ultimo_resultado', 'avisado'):
        if data.get(clave) == 'pausado':
            data[clave] = 'bloqueada'
    return data


def save_state(state, ruta=None):
    ruta = ruta or STATE_PATH
    tmp = ruta + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(state, f, ensure_ascii=False, indent=2)
    os.replace(tmp, ruta)


def estado_publico(state, ahora):
    """{estado, pausado_hasta, detalle, ultima_ejecucion_ok}. Gana el más grave:
    bloqueada > web_cambiada > sin_datos > error_red > ok."""
    pausado_hasta = state.get('pausado_hasta')
    ultima_ok = _de_iso(state.get('ultima_ok'))
    resultado = state.get('ultimo_resultado')
    if pausado_hasta and date.fromisoformat(pausado_hasta) > ahora.date():
        estado = 'bloqueada'
    elif resultado == 'web_cambiada':
        estado = 'web_cambiada'
    elif ultima_ok is None or ahora - ultima_ok >= timedelta(days=DIAS_SIN_DATOS):
        estado = 'sin_datos'
    elif resultado == 'error_red':
        estado = 'error_red'
    else:
        estado = 'ok'
    return {
        'estado': estado,
        'pausado_hasta': pausado_hasta if estado == 'bloqueada' else None,
        'detalle': None if estado == 'ok' else state.get('detalle') or (
            'nunca ha terminado bien' if ultima_ok is None else None),
        'ultima_ejecucion_ok': state.get('ultima_ok'),
    }


def lista_activa(conn, nunca=frozenset()):
    """Los activos, uno por número aunque venga de varias fuentes. Sin los de
    "nunca bloquear", aunque la ejecución que los descarta aún no haya corrido."""
    numeros = {}
    for r in conn.execute("SELECT * FROM numeros_externos WHERE estado = 'activo' "
                          "ORDER BY numero, fuente"):
        if r['numero'] in nunca:
            continue
        n = numeros.setdefault(r['numero'], {'numero': r['numero'], 'fuentes': [],
                                             'denuncias': None, 'tipo': None,
                                             'ultima_vez_visto': None})
        n['fuentes'].append(r['fuente'])
        if r['fuente'] == FUENTE_WEB:
            n['denuncias'], n['tipo'] = r['denuncias'], r['tipo']
        if (r['ultima_vez_visto'] or '') > (n['ultima_vez_visto'] or ''):
            n['ultima_vez_visto'] = r['ultima_vez_visto']
    return list(numeros.values())


def respuesta_blacklist(ahora=None, db_path=None, state_path=None):
    """Cuerpo de GET /blacklist: el estado del scraper y la última lista buena."""
    ahora = ahora or ahora_utc()
    conn = conectar(db_path)
    try:
        numeros = lista_activa(conn, cargar_nunca())
    finally:
        conn.close()
    return {**estado_publico(load_state(state_path), ahora),
            'generado': _iso(ahora), 'numeros': numeros}


# ── Ejecución diaria ─────────────────────────────────────────────
def ejecutar(conn, cliente, ahora, nunca):
    """Una pasada por TelefonoSpam. Lanza Bloqueo, WebCambiada o ErrorRed.

    /ultimos-comentarios es la fuente principal: si falla, no se sigue.
    /top-spam es secundaria: si falla por otra cosa se sigue sin ella; si es un
    bloqueo, se guarda lo de los comentarios y no se hace ni una petición más.
    """
    cliente.cargar_robots()

    comentarios = parse_comentarios(cliente.get('/ultimos-comentarios'))
    if not comentarios:
        raise WebCambiada('0 números en /ultimos-comentarios')

    top, bloqueo = [], None
    try:
        top = parse_top(cliente.get('/top-spam'))
        if not top:
            log('AVISO: 0 números en /top-spam; sigo solo con los comentarios')
    except Bloqueo as e:
        bloqueo = e
    except (WebCambiada, ErrorRed, NoEncontrada) as e:
        log(f'AVISO: /top-spam falló ({e}); sigo solo con los comentarios')

    validos = lambda n: formato_valido(n) and n not in nunca  # noqa: E731
    candidatos = []
    for c in comentarios:
        if validos(c['numero']):
            # Una denuncia en la lista de últimas: se ha visto hoy
            guardar(conn, c['numero'], FUENTE_WEB, ahora, visto=ahora)
            candidatos.append(c['numero'])
    for numero in top:
        previo = fila(conn, numero, FUENTE_WEB)
        # El ranking apenas cambia: un caducado de ahí no se vuelve a mirar cada día
        if validos(numero) and not (previo and previo['estado'] == 'caducado'):
            guardar(conn, numero, FUENTE_WEB, ahora)   # el ranking es de siempre: no cuenta como visto
            candidatos.append(numero)
    conn.commit()
    if bloqueo:
        raise bloqueo   # lo de los comentarios ya está guardado; ni una petición más

    resumen = {'comentarios': len(comentarios), 'top': len(top), 'fichas': 0, 'activos_nuevos': 0}
    for numero in fichas_pendientes(conn, candidatos, ahora):
        try:
            ficha = parse_ficha(cliente.get('/' + numero), ahora)
        except NoEncontrada:
            guardar(conn, numero, FUENTE_WEB, ahora, ficha_revisada=_iso(ahora),
                    estado='descartado', motivo='sin ficha')
            conn.commit()
            continue
        resumen['fichas'] += 1
        previo = fila(conn, numero, FUENTE_WEB)
        estado, motivo = evaluar(numero, ficha, nunca, ahora)
        if estado == 'candidato' and motivo == 'antigua' and previo and previo['estado'] == 'activo':
            estado, motivo = 'activo', None   # deja de recibir denuncias: que caduque a su ritmo
        if estado == 'activo' and (not previo or previo['estado'] != 'activo'):
            resumen['activos_nuevos'] += 1
        guardar(conn, numero, FUENTE_WEB, ahora,
                visto=ahora if es_reciente(ficha, ahora) else None,
                denuncias=ficha['denuncias'], fiable=ficha['fiable'], tipo=ficha['tipo'],
                ultima_denuncia=_iso(ficha['ultima_denuncia']), ficha_revisada=_iso(ahora),
                estado=estado, motivo=motivo)
        conn.commit()
        log(f'{numero}: {ficha["denuncias"]} denuncias, {ficha["fiable"]} fiable → '
            f'{estado}{f" ({motivo})" if motivo else ""}')
    return resumen


def textos_email(estado, publico):
    if estado == 'bloqueada':
        hasta = date.fromisoformat(publico['pausado_hasta']).strftime('%-d/%-m')
        return (f'[Manolo] Lista externa bloqueada por TelefonoSpam hasta el {hasta}',
                'TelefonoSpam bloquea el acceso automático (Cloudflare). Pausado 7 días. '
                'No es un fallo de la app.\n\n'
                f'Detalle: {publico["detalle"]}.\n\n'
                f'No se vuelve a intentar hasta el {hasta}, y entonces con una sola petición. '
                'No se intenta evadir el bloqueo. La lista se queda como estaba y no caduca '
                'nada mientras tanto.')
    if estado == 'web_cambiada':
        return ('[Manolo] Lista externa: TelefonoSpam ha cambiado su web',
                f'El parser no reconoce la página: {publico["detalle"]}.\n\n'
                f'Hay que revisar listas_externas.py. Se vuelve a intentar mañana; '
                f'mientras tanto la lista se queda como estaba y no caduca nada.')
    return ('[Manolo] Lista externa: vuelve a funcionar',
            'La última ejecución ha terminado bien.')


def notificar(state, ahora, enviar):
    """Un email al entrar en 'bloqueada' o 'web_cambiada' y otro al volver a 'ok'."""
    publico = estado_publico(state, ahora)
    actual, avisado = publico['estado'], state.get('avisado', 'ok')
    if actual in ESTADOS_CON_EMAIL and actual != avisado:
        nuevo = actual
    elif actual == 'ok' and avisado in ESTADOS_CON_EMAIL:
        nuevo = 'ok'
    else:
        return None
    asunto, cuerpo = textos_email(nuevo, publico)
    try:
        enviar(asunto, cuerpo)
    except Exception as e:
        log(f'no se pudo enviar el email "{asunto}": {e}')   # sin marcarlo: se reintenta mañana
        return None
    state['avisado'] = nuevo
    log(f'email enviado: {asunto}')
    return asunto


def _send_email(asunto, cuerpo):
    from healthcheck import send_email   # mismo Gmail y mismas variables ALERT_EMAIL_*
    send_email(asunto, cuerpo)


def main(ahora=None, cliente=None, enviar=None, db_path=None, state_path=None, call_log=None):
    ahora = ahora or ahora_utc()
    state = load_state(state_path)
    if estado_publico(state, ahora)['estado'] == 'bloqueada':
        log(f'bloqueada por TelefonoSpam: en pausa hasta el {state["pausado_hasta"]}, no se hace nada')
        return 0

    nunca = cargar_nunca()
    conn = conectar(db_path)
    try:
        descartados = aplicar_nunca(conn, nunca)
        if descartados:
            log(f'descartados por "nunca bloquear": {descartados}')
        n = guardar_atendidas(conn, load_call_log() if call_log is None else call_log, ahora, nunca)
        conn.commit()
        log(f'atendidas por un personaje en {ATENDIDA_MIN_DIAS}+ días: {n}')
        try:
            resumen = ejecutar(conn, cliente or Cliente(), ahora, nunca)
        except Bloqueo as e:
            state.update(ultimo_resultado='bloqueada', detalle=str(e),
                         pausado_hasta=(ahora.date() + timedelta(days=PAUSA_BLOQUEO_DIAS)).isoformat())
            log(f'BLOQUEADA: {e}. TelefonoSpam no permite el acceso automático: '
                f'en pausa {PAUSA_BLOQUEO_DIAS} días, sin reintentar')
        except WebCambiada as e:
            state.update(ultimo_resultado='web_cambiada', detalle=str(e))
            log(f'WEB CAMBIADA: {e}')
        except ErrorRed as e:
            state.update(ultimo_resultado='error_red', detalle=str(e))
            log(f'ERROR DE RED: {e}')
        else:
            caducados = caducar(conn, ahora)
            conn.commit()
            state.update(ultimo_resultado='ok', ultima_ok=_iso(ahora), detalle=None, pausado_hasta=None)
            log(f'OK: {resumen}, caducados: {caducados}, activos: {len(lista_activa(conn))}')
    finally:
        conn.close()

    state['ultimo_intento'] = _iso(ahora)
    notificar(state, ahora, enviar or _send_email)
    save_state(state, state_path)
    # Un bloqueo es una decisión del sitio, no un fallo: la unit no queda en 'failed'
    return 0 if state['ultimo_resultado'] in ('ok', 'bloqueada') else 1


if __name__ == '__main__':
    sys.exit(main())
