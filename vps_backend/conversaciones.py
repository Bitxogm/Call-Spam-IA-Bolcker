"""conversaciones.py — la conversación de cada llamada del Modo 3, en texto.

Un JSON por llamada en <BRIDGE_DIR>/conversaciones/<id>.json. Lo escribe
manolo_ari.py al colgar y lo lee control_api.py (GET /call_log/<id>/conversacion).
Se borra a los CONVERSACIONES_DIAS días.

Solo librería estándar: lo importan los dos procesos.
Spec: docs/specs/conversaciones.md.
"""
import json
import os
import re
from datetime import datetime, timedelta, timezone

BRIDGE_DIR = '/root/ai_bridge'
CONVERSACIONES_DIR = os.path.join(BRIDGE_DIR, 'conversaciones')
DIAS_POR_DEFECTO = 30

# El id es el channel_id de Asterisk ("1764670503.42") y acaba siendo un nombre de
# fichero: nada que permita salir del directorio.
ID_VALIDO = re.compile(r'[A-Za-z0-9._-]{1,64}')


def _leer_dias(valor):
    try:
        dias = int(valor)
    except (TypeError, ValueError):
        return DIAS_POR_DEFECTO
    return dias if dias > 0 else DIAS_POR_DEFECTO


CONVERSACIONES_DIAS = _leer_dias(os.getenv('CONVERSACIONES_DIAS'))


def id_valido(id_llamada):
    return bool(id_llamada) and id_llamada not in ('.', '..') and \
        ID_VALIDO.fullmatch(id_llamada) is not None


def ruta(id_llamada, directorio=None):
    if not id_valido(id_llamada):
        raise ValueError('id no válido')
    return os.path.join(directorio or CONVERSACIONES_DIR, f'{id_llamada}.json')


def guardar(doc, directorio=None):
    """Escritura atómica, como call_log.json: control_api.py puede estar leyendo."""
    directorio = directorio or CONVERSACIONES_DIR
    os.makedirs(directorio, exist_ok=True)
    destino = ruta(doc['id'], directorio)
    tmp = destino + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    os.replace(tmp, destino)
    return destino


def cargar(id_llamada, directorio=None):
    """El documento, o None si no existe o no se puede leer."""
    try:
        with open(ruta(id_llamada, directorio), encoding='utf-8') as f:
            doc = json.load(f)
            return doc if isinstance(doc, dict) else None
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def _inicio(doc):
    try:
        dt = datetime.fromisoformat(doc.get('inicio') or '')
    except (TypeError, ValueError):
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def caducada(doc, ahora=None, dias=None):
    """Pasada de plazo. La API no la sirve aunque el fichero siga en disco."""
    inicio = _inicio(doc)
    if inicio is None:
        return True
    ahora = ahora or datetime.now(timezone.utc)
    return ahora - inicio >= timedelta(days=dias or CONVERSACIONES_DIAS)


def purgar(ahora=None, directorio=None, dias=None):
    """Borra las caducadas. Devuelve cuántas. Los ficheros ilegibles cuentan por su fecha."""
    directorio = directorio or CONVERSACIONES_DIR
    ahora = ahora or datetime.now(timezone.utc)
    dias = dias or CONVERSACIONES_DIAS
    borradas = 0
    try:
        nombres = os.listdir(directorio)
    except FileNotFoundError:
        return 0
    for nombre in nombres:
        if not nombre.endswith('.json'):
            continue
        camino = os.path.join(directorio, nombre)
        try:
            with open(camino, encoding='utf-8') as f:
                doc = json.load(f)
            vieja = caducada(doc if isinstance(doc, dict) else {}, ahora, dias)
        except (OSError, json.JSONDecodeError):
            modificado = datetime.fromtimestamp(os.path.getmtime(camino), timezone.utc)
            vieja = ahora - modificado >= timedelta(days=dias)
        if vieja:
            try:
                os.remove(camino)
                borradas += 1
            except FileNotFoundError:
                pass
    return borradas


def borrar_todas(directorio=None):
    """El "Borrar Todo" de la app. Devuelve cuántas había."""
    directorio = directorio or CONVERSACIONES_DIR
    borradas = 0
    try:
        nombres = os.listdir(directorio)
    except FileNotFoundError:
        return 0
    for nombre in nombres:
        if nombre.endswith('.json') or nombre.endswith('.json.tmp'):
            try:
                os.remove(os.path.join(directorio, nombre))
                borradas += nombre.endswith('.json')
            except FileNotFoundError:
                pass
    return borradas
