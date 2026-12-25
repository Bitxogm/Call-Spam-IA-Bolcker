#!/root/ai_bridge/venv/bin/python3
"""numeracion.py — Registro de Numeración de la CNMC, para el botón "Consultar".

Lo lanza manolo-numeracion.timer una vez al día: descarga bd-num.zip (datos
abiertos, reutilización autorizada) solo si ha cambiado, y guarda los rangos
en numeracion.db. control_api.py busca ahí: ningún número sale del servidor.

Si la CNMC bloquea el acceso automático no se evade (ADR-002): se queda con
los datos anteriores y avisa una vez por email.
Spec: docs/specs/consultar.md.

Solo librería estándar: control_api.py lo importa.
"""
import email.utils
import io
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone

import listas_externas   # el mismo User-Agent honesto y la misma detección de bloqueos

BRIDGE_DIR = '/root/ai_bridge'
DB_PATH = os.path.join(BRIDGE_DIR, 'numeracion.db')
STATE_PATH = os.path.join(BRIDGE_DIR, 'numeracion_state.json')

URL = 'https://numeracionyoperadores.cnmc.es/bd-num.zip'
USER_AGENT = listas_externas.USER_AGENT
TIMEOUT_S = 30
DIAS_SIN_DATOS = 7      # /consulta deja de dar los datos: 'sin_datos'
DIAS_AVISO = 3          # el healthcheck avisa antes, con los datos aún en uso

FUENTE = 'cnmc_registro'
NOMBRE = 'CNMC · Registro de numeración'

# Mínimos para dar por buena una carga: si faltan, el formato ha cambiado
MINIMOS = {'geograficos.txt': 5000, 'moviles.txt': 300, 'tarifasespeciales.txt': 500}

# Asignado gana a Compartido, y los dos a Libre con Portados y a Subasignado
PRIORIDAD = {'Asignado': 3, 'Compartido': 2, 'Libre con Portados': 1}

TIPOS_TARIFAS = {
    '800': 'Gratuito para quien llama', '900': 'Gratuito para quien llama',
    '901': 'Coste compartido', '902': 'Tarifa nacional (902)',
    '803': 'Tarificación adicional (803)', '806': 'Tarificación adicional (806)',
    '807': 'Tarificación adicional (807)', '905': 'Tarificación adicional (905)',
}
TARIFICACION_ADICIONAL = ('803', '806', '807', '905')

ESTADOS_CON_EMAIL = ('bloqueada', 'formato_cambiado')


class Bloqueada(Exception):
    """La CNMC no permite ahora la descarga automática: no se evade."""


class FormatoCambiado(Exception):
    """bd-num.zip ya no tiene la forma esperada."""


class ErrorRed(Exception):
    """Timeout, 5xx o red caída."""


def log(msg):
    sys.stderr.write(f'NUMERACION: {msg}\n')
    sys.stderr.flush()


def ahora_utc():
    return datetime.now(timezone.utc)


# ── Lectura del fichero ──────────────────────────────────────────
def _filas(texto):
    for linea in texto.splitlines():
        if linea.strip():
            yield [c.strip() for c in linea.split('#')]


def _situacion(valor):
    return 'Subasignado' if valor.startswith('Subasignado') else valor


# Por fichero: cómo sacar (prefijo, tipo, operador, situación, provincia) de cada línea
def _geograficos(c):
    return c[0] + c[1], 'fijo', c[4], c[3], c[2]


def _moviles(c):
    return c[0] + c[1] + c[2], 'movil', c[4], c[3], None


def _cinco_columnas(tipo):
    # prefijo # bloque # operador # fecha # estado
    return lambda c: (c[0] + c[1], tipo, c[2], c[4], None)


def _comerciales(c):
    # 400 # bloque # estado # operador # fecha
    return c[0] + c[1], 'comerciales', c[3], c[2], None


def _m2m(c):
    # prefijo # bloque # operador # uso # fecha # estado
    return c[0] + c[1], 'm2m', c[2], c[5], None


FICHEROS = {
    'geograficos.txt': (6, _geograficos),
    'moviles.txt': (6, _moviles),
    'tarifasespeciales.txt': (5, _cinco_columnas('tarifas')),
    'llamadas_comerciales.txt': (5, _comerciales),
    'svn_nogeo.txt': (5, _cinco_columnas('svn')),
    'personal.txt': (5, _cinco_columnas('personal')),
    'ai.txt': (5, _cinco_columnas('ai')),
    'm2m.txt': (6, _m2m),
}


def leer_zip(contenido):
    """[(prefijo, tipo, operador, situacion, provincia)] de los ficheros que se usan.
    FormatoCambiado si falta algo esencial o las columnas no cuadran."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(contenido))
    except zipfile.BadZipFile as e:
        raise FormatoCambiado(f'no es un zip: {e}') from e
    nombres = set(zf.namelist())
    filas, cuenta = [], {}
    for nombre, (columnas, convertir) in FICHEROS.items():
        if nombre not in nombres:
            if nombre in MINIMOS:
                raise FormatoCambiado(f'falta {nombre}')
            continue
        # Se lee en memoria: nada del zip se escribe en disco
        texto = zf.read(nombre).decode('latin-1')
        n = 0
        for c in _filas(texto):
            if len(c) != columnas:
                raise FormatoCambiado(f'{nombre}: {len(c)} columnas en vez de {columnas}')
            prefijo, tipo, operador, situacion, provincia = convertir(c)
            if not prefijo.isdigit():
                raise FormatoCambiado(f'{nombre}: prefijo no numérico ({prefijo!r})')
            filas.append((prefijo, tipo, operador, _situacion(situacion), provincia or None))
            n += 1
        cuenta[nombre] = n
    for nombre, minimo in MINIMOS.items():
        if cuenta.get(nombre, 0) < minimo:
            raise FormatoCambiado(f'{nombre}: {cuenta.get(nombre, 0)} rangos, se esperaban {minimo} o más')
    return filas


# ── Base de datos ────────────────────────────────────────────────
def conectar(ruta=None):
    conn = sqlite3.connect(ruta or DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    return conn


def cargar(conn, filas):
    """Tabla nueva y cambio al final, todo en una transacción: si algo falla a
    medias, la tabla anterior queda intacta y no quedan restos de la temporal.

    El índice se crea DESPUÉS del cambio y con un nombre fijo. Hasta el 12/12/2026
    se creaba sobre la temporal: SQLite no renombra los índices al renombrar la
    tabla, así que 'rangos_nuevo_prefijo' sobrevivía en 'rangos' y la siguiente
    carga chocaba con él ("index already exists").
    """
    filas_bd = [(*f, PRIORIDAD.get(f[3], 0)) for f in filas]
    if conn.in_transaction:
        conn.commit()
    # Transacción explícita: el módulo sqlite3 solo la abre sola antes de un INSERT,
    # y el DROP y el CREATE TABLE del principio quedaban fuera
    conn.execute('BEGIN IMMEDIATE')
    try:
        conn.execute('DROP TABLE IF EXISTS rangos_nuevo')
        conn.execute('CREATE TABLE rangos_nuevo (prefijo TEXT NOT NULL, tipo TEXT NOT NULL, '
                     'operador TEXT, situacion TEXT, provincia TEXT, prioridad INTEGER NOT NULL)')
        conn.executemany('INSERT INTO rangos_nuevo VALUES (?, ?, ?, ?, ?, ?)', filas_bd)
        conn.execute('DROP TABLE IF EXISTS rangos')   # se lleva sus índices, se llamen como se llamen
        conn.execute('ALTER TABLE rangos_nuevo RENAME TO rangos')
        conn.execute('CREATE INDEX rangos_prefijo ON rangos (prefijo)')
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    return len(filas)


def hay_datos(conn):
    return conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rangos'").fetchone() is not None


def buscar_rango(conn, numero):
    """El rango del prefijo más largo que encaja, o None."""
    for largo in range(len(numero), 2, -1):
        fila = conn.execute('SELECT * FROM rangos WHERE prefijo = ? ORDER BY prioridad DESC LIMIT 1',
                            (numero[:largo],)).fetchone()
        if fila:
            return fila
    return None


def describir(rango):
    """(tipo para mostrar, aviso) de un rango."""
    tipo = rango['tipo']
    if tipo == 'fijo':
        texto = f'Fijo de {rango["provincia"]}' if rango['provincia'] else 'Fijo'
    elif tipo == 'movil':
        texto = 'Móvil'
    elif tipo == 'tarifas':
        texto = TIPOS_TARIFAS.get(rango['prefijo'][:3], f'Tarifas especiales ({rango["prefijo"][:3]})')
    else:
        texto = {'comerciales': 'Llamadas comerciales (400)',
                 'svn': 'Servicios vocales nómadas (VoIP, 51)',
                 'personal': 'Numeración personal (70)',
                 'ai': 'Acceso a Internet',
                 'm2m': 'Máquina a máquina (no la usan personas)'}.get(tipo, tipo)
    if rango['situacion'] == 'Libre con Portados':
        aviso = 'libre_con_portados'
    elif tipo == 'tarifas' and rango['prefijo'][:3] in TARIFICACION_ADICIONAL:
        aviso = 'tarificacion_adicional'
    elif tipo == 'comerciales':
        aviso = 'llamadas_comerciales'
    else:
        aviso = None
    return texto, aviso


# ── Estado y consulta ────────────────────────────────────────────
def load_state(ruta=None):
    try:
        with open(ruta or STATE_PATH) as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_state(state, ruta=None):
    ruta = ruta or STATE_PATH
    tmp = ruta + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(state, f, ensure_ascii=False, indent=2)
    os.replace(tmp, ruta)


def datos_al_dia(state, ahora, dias=DIAS_SIN_DATOS):
    """Hubo una comprobación buena (descarga o 304) en los últimos `dias` días."""
    try:
        ultima = datetime.fromisoformat(state.get('ultima_ok') or '')
    except ValueError:
        return False
    return ahora - ultima < timedelta(days=dias)


def consultar(numero, ahora=None, db_path=None, state_path=None):
    """La entrada de la CNMC para GET /consulta/<numero>. Nunca lanza: si algo
    falla, devuelve la fuente con estado 'error'."""
    ahora = ahora or ahora_utc()
    base = {'fuente': FUENTE, 'nombre': NOMBRE, 'datos': None, 'fecha_datos': None}
    try:
        state = load_state(state_path)
        base['fecha_datos'] = state.get('fecha_datos')
        if not datos_al_dia(state, ahora):
            return {**base, 'estado': 'sin_datos'}
        conn = conectar(db_path)
        try:
            if not hay_datos(conn):
                return {**base, 'estado': 'sin_datos'}
            rango = buscar_rango(conn, numero)
        finally:
            conn.close()
        if rango is None:
            # El registro recoge los números que empiezan por 5-9: fuera de ahí no se puede decir nada
            return {**base, 'estado': 'no_consta' if numero[:1] in '56789' else 'sin_datos'}
        tipo, aviso = describir(rango)
        return {**base, 'estado': 'ok', 'datos': {
            'tipo': tipo, 'operador': rango['operador'], 'situacion': rango['situacion'],
            'prefijo': rango['prefijo'], 'aviso': aviso}}
    except Exception as e:
        log(f'error consultando {numero}: {e}')
        return {**base, 'estado': 'error'}


# ── Descarga diaria ──────────────────────────────────────────────
def _abrir_urllib(url, cabeceras):
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT, **cabeceras})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            return r.status, r.read(), {k.lower(): v for k, v in r.headers.items()}
    except urllib.error.HTTPError as e:
        try:
            cuerpo = e.read()
        except Exception:
            cuerpo = b''
        return e.code, cuerpo, {k.lower(): v for k, v in (e.headers or {}).items()}
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise ErrorRed(str(e)) from e


def descargar(state, abrir=None):
    """El zip, o None si no ha cambiado (304). Un solo intento, sin reintentos."""
    cabeceras = {}
    if state.get('last_modified'):
        cabeceras['If-Modified-Since'] = state['last_modified']
    status, cuerpo, resp = (abrir or _abrir_urllib)(URL, cabeceras)
    texto = (cuerpo or b'')[:20000].decode('latin-1')
    if status in listas_externas.ESTADOS_HTTP_BLOQUEO:
        raise Bloqueada(f'{status} en bd-num.zip')
    if status == 304:
        return None, resp
    if status != 200:
        raise ErrorRed(f'{status} en bd-num.zip')
    if not zipfile.is_zipfile(io.BytesIO(cuerpo)):
        # Un 200 que no es un zip: o la verificación de Cloudflare, o la web ha cambiado
        if listas_externas.es_pagina_de_bloqueo(texto, resp):
            raise Bloqueada('200 en bd-num.zip con una página de verificación')
        raise FormatoCambiado('la descarga no es un zip')
    return cuerpo, resp


def _fecha_http(valor):
    try:
        return email.utils.parsedate_to_datetime(valor).date().isoformat()
    except (TypeError, ValueError):
        return None


def textos_email(estado, state):
    if estado == 'bloqueada':
        return ('[Manolo] Registro de la CNMC: descarga bloqueada',
                'La CNMC no permite ahora la descarga automática de bd-num.zip. '
                'No se intenta evadir. "Consultar" sigue con los datos anteriores '
                f'(del {state.get("fecha_datos") or "—"}). Se vuelve a intentar mañana.\n\n'
                f'Detalle: {state.get("detalle")}.')
    if estado == 'formato_cambiado':
        return ('[Manolo] Registro de la CNMC: el fichero ha cambiado de formato',
                f'bd-num.zip no tiene la forma esperada: {state.get("detalle")}.\n\n'
                'Hay que revisar numeracion.py. "Consultar" sigue con los datos anteriores.')
    return ('[Manolo] Registro de la CNMC: vuelve a funcionar',
            'La última descarga ha terminado bien.')


def notificar(state, enviar):
    actual, avisado = state.get('ultimo_resultado'), state.get('avisado', 'ok')
    if actual in ESTADOS_CON_EMAIL and actual != avisado:
        nuevo = actual
    elif actual == 'ok' and avisado in ESTADOS_CON_EMAIL:
        nuevo = 'ok'
    else:
        return None
    asunto, cuerpo = textos_email(nuevo, state)
    try:
        enviar(asunto, cuerpo)
    except Exception as e:
        log(f'no se pudo enviar el email "{asunto}": {e}')
        return None
    state['avisado'] = nuevo
    log(f'email enviado: {asunto}')
    return asunto


def _send_email(asunto, cuerpo):
    from healthcheck import send_email
    send_email(asunto, cuerpo)


def main(ahora=None, abrir=None, enviar=None, db_path=None, state_path=None):
    ahora = ahora or ahora_utc()
    state = load_state(state_path)
    try:
        contenido, resp = descargar(state, abrir)
        if contenido is None:
            log(f'sin cambios desde {state.get("last_modified")} (304): no se descarga nada')
        else:
            filas = leer_zip(contenido)
            conn = conectar(db_path)
            try:
                n = cargar(conn, filas)
            finally:
                conn.close()
            state['last_modified'] = resp.get('last-modified')
            state['fecha_datos'] = _fecha_http(resp.get('last-modified')) or ahora.date().isoformat()
            log(f'OK: {n} rangos cargados (datos del {state["fecha_datos"]})')
        state.update(ultimo_resultado='ok', ultima_ok=ahora.isoformat(timespec='seconds'), detalle=None)
    except Bloqueada as e:
        state.update(ultimo_resultado='bloqueada', detalle=str(e))
        log(f'BLOQUEADA: {e}. No se evade: se siguen usando los datos anteriores')
    except FormatoCambiado as e:
        state.update(ultimo_resultado='formato_cambiado', detalle=str(e))
        log(f'FORMATO CAMBIADO: {e}')
    except ErrorRed as e:
        state.update(ultimo_resultado='error_red', detalle=str(e))
        log(f'ERROR DE RED: {e}')
    state['ultimo_intento'] = ahora.isoformat(timespec='seconds')
    notificar(state, enviar or _send_email)
    save_state(state, state_path)
    return 0 if state['ultimo_resultado'] in ('ok', 'bloqueada') else 1


if __name__ == '__main__':
    sys.exit(main())
