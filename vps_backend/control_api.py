from flask import Flask, request, jsonify
import json
import os
import hmac
from functools import wraps

import listas_externas   # solo librería estándar: lista negra externa (GET /blacklist)
import conversaciones    # solo librería estándar: conversación de cada llamada del Modo 3
import numeracion        # solo librería estándar: Registro de Numeración de la CNMC

app = Flask(__name__)
STATE_FILE = 'current_mode.json'
CALL_LOG_FILE = '/root/ai_bridge/call_log.json'   # absoluta: la escribe manolo_ari.py

API_TOKEN = os.getenv('CONTROL_API_TOKEN')

# Nginx Proxy Manager corre en un contenedor: para él 127.0.0.1 es el propio
# contenedor, no el host. El valor real es el gateway del bridge Docker al que
# NPM está conectado. Por defecto loopback: si la variable falta, el servicio
# queda inalcanzable (fallo visible) en vez de escuchando donde no toca.
BIND_HOST = os.getenv('CONTROL_API_BIND', '127.0.0.1')


def requiere_token(f):
    """
    Exige la cabecera X-API-Key en todos los endpoints.

    Sin CONTROL_API_TOKEN configurado se rechaza TODO: falla cerrado. Lo
    contrario -sin token, permitir- es como estos servicios acaban abiertos
    tras un despliegue en el que se olvidó el .env.
    """
    @wraps(f)
    def wrapper(*args, **kwargs):
        enviado = request.headers.get('X-API-Key', '')
        # compare_digest en vez de ==: comparación en tiempo constante
        if not API_TOKEN or not hmac.compare_digest(enviado, API_TOKEN):
            return jsonify({'status': 'error', 'message': 'unauthorized'}), 401
        return f(*args, **kwargs)
    return wrapper

def load_call_log():
    try:
        with open(CALL_LOG_FILE, 'r') as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []

def save_call_log(registros):
    """Escritura atómica, igual que en manolo_ari.py: ese proceso lee en paralelo."""
    tmp_path = CALL_LOG_FILE + '.tmp'
    with open(tmp_path, 'w') as f:
        json.dump(registros, f, ensure_ascii=False)
    os.replace(tmp_path, CALL_LOG_FILE)

def save_mode(mode):
    with open(STATE_FILE, 'w') as f:
        json.dump({'mode': mode}, f)

def load_mode():
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, 'r') as f:
            return json.load(f).get('mode', 'AI')
    return 'AI'

@app.route('/set_mode', methods=['POST'])
@requiere_token
def set_mode():
    data = request.json
    if not data:
        return jsonify({'status': 'error', 'message': 'No JSON data'}), 400
        
    mode = data.get('mode')
    if mode in ['FIXED', 'AI']:
        save_mode(mode)
        print(f"Modo cambiado a: {mode}")
        return jsonify({'status': 'success', 'mode': mode}), 200
    return jsonify({'status': 'error', 'message': 'Invalid mode'}), 400

@app.route('/get_mode', methods=['GET'])
@requiere_token
def get_mode():
    mode = load_mode()
    return jsonify({'mode': mode}), 200

@app.route('/call_log', methods=['GET'])
@requiere_token
def call_log():
    registros = load_call_log()
    # timestamp_inicio es ISO 8601: ordenar como string equivale a ordenar por fecha
    registros.sort(key=lambda r: r.get('timestamp_inicio') or '', reverse=True)
    return jsonify(registros[:50]), 200


@app.route('/call_log/<id_llamada>/conversacion', methods=['GET'])
@requiere_token
def conversacion(id_llamada):
    """Lo que oyó y dijo quien llamó (spec conversaciones, sección 4)."""
    if not conversaciones.id_valido(id_llamada):
        return jsonify({'status': 'error', 'message': 'id no válido'}), 400
    registro = next((r for r in load_call_log() if r.get('id') == id_llamada), None)
    doc = conversaciones.cargar(id_llamada)
    if doc is not None:
        if conversaciones.caducada(doc):
            return jsonify({'motivo': 'caducada'}), 404
        return jsonify(doc), 200
    if registro and registro.get('modo') == 'FIXED':
        return jsonify({
            'id': id_llamada, 'numero': registro.get('numero'), 'modo': 'FIXED',
            'personaje': None, 'inicio': registro.get('timestamp_inicio'),
            'fin': registro.get('timestamp_fin'),
            'duracion_segundos': registro.get('duracion_segundos', 0),
            'plan_b': registro.get('plan_b'), 'turnos': [],
        }), 200
    if registro and registro.get('estado') == 'activa':
        return jsonify({'motivo': 'en_curso'}), 404
    return jsonify({'motivo': 'sin_conversacion'}), 404


@app.route('/call_log', methods=['DELETE'])
@requiere_token
def borrar_call_log():
    borradas = len(load_call_log())
    try:
        save_call_log([])
        conversaciones_borradas = conversaciones.borrar_todas()
    except Exception as e:
        print(f"❌ Error borrando call_log: {e}")
        return jsonify({'status': 'error', 'message': str(e)}), 500
    print(f"🗑️  call_log borrado ({borradas} registros, {conversaciones_borradas} conversaciones)")
    return jsonify({'status': 'success', 'borradas': borradas,
                    'conversaciones_borradas': conversaciones_borradas}), 200


@app.route('/blacklist', methods=['GET'])
@requiere_token
def blacklist():
    """Estado del scraper y la última lista buena (spec lista-negra-externa, sección 7)."""
    try:
        return jsonify(listas_externas.respuesta_blacklist()), 200
    except Exception as e:
        print(f"❌ Error leyendo la lista externa: {e}")
        return jsonify({'status': 'error', 'message': str(e)}), 500


@app.route('/blacklist/propios', methods=['POST'])
@requiere_token
def blacklist_propios():
    data = request.get_json(silent=True) or {}
    try:
        conn = listas_externas.conectar()
        try:
            numero = listas_externas.anadir_propio(conn, data.get('numero'), data.get('origen'))
        finally:
            conn.close()
    except listas_externas.EnNuncaBloquear as e:
        return jsonify({'status': 'error', 'message': f'{e} está en "nunca bloquear"'}), 409
    except ValueError as e:
        return jsonify({'status': 'error', 'message': str(e)}), 400
    print(f"🚫 Añadido a la lista propia: {numero}")
    return jsonify({'status': 'success', 'numero': numero}), 200


@app.route('/consulta/<numero>', methods=['GET'])
@requiere_token
def consulta(numero):
    """Lo que dicen del número las fuentes que permiten acceso automático (spec consultar).
    Cada fuente por separado: si una falla, las demás siguen."""
    normalizado = listas_externas.normalizar(numero)
    if len(normalizado) != 9 or normalizado.startswith('+'):
        return jsonify({'status': 'error', 'message': 'solo números españoles de 9 dígitos'}), 400
    fuentes = []
    for consultar in (numeracion.consultar,):
        try:
            fuentes.append(consultar(normalizado))
        except Exception as e:   # consultar() ya no lanza; esto es la red de seguridad
            print(f"❌ Error en una fuente de /consulta: {e}")
            fuentes.append({'fuente': getattr(consultar, '__module__', '?'), 'estado': 'error'})
    return jsonify({'numero': normalizado, 'fuentes': fuentes}), 200


if __name__ == '__main__':
    # Inicializar con AI por defecto
    if not os.path.exists(STATE_FILE):
        save_mode('AI')
    print("========================================")
    print("🚀 API de Control Manolo")
    print(f"📡 Escuchando en: http://{BIND_HOST}:5000")
    print(f"🔑 Token: {'configurado' if API_TOKEN else '❌ NO CONFIGURADO — todo devolverá 401'}")
    print("========================================")
    # threaded=True permite que varias peticiones no se bloqueen entre sí
    app.run(host=BIND_HOST, port=5000, threaded=True, debug=False)
