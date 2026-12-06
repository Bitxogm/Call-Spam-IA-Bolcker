#!/bin/bash
# ════════════════════════════════════════════════════════════════════
#  LEGACY, NO USAR.
#  Despliega manolo_agi.py, el Modo 3 por AGI de antes de septiembre de 2026.
#  El Modo 3 en producción es manolo_ari.py (ARI); su despliegue está en
#  docs/runbooks/despliegue-vps.md.
#
#  Además, este script:
#    - sobrescribe /etc/asterisk/extensions.conf con el del repo;
#    - reinicia Asterisk, lo que corta cualquier llamada en curso;
#    - instala gtts y SpeechRecognition en el venv.
# ════════════════════════════════════════════════════════════════════

echo "⚠️  LEGACY, NO USAR: este script despliega manolo_agi.py (camino AGI antiguo)."
echo "    El Modo 3 en producción es manolo_ari.py: ver docs/runbooks/despliegue-vps.md."
echo "    Sobrescribe /etc/asterisk/extensions.conf y reinicia Asterisk (corta las llamadas)."

# Sin terminal no hay nadie que confirme: no sigue
if [ ! -t 0 ]; then
    echo "❌ Sin terminal interactiva: no se ejecuta." >&2
    exit 1
fi

read -r -p "Escribe LEGACY para continuar (cualquier otra cosa cancela): " confirmacion
if [ "$confirmacion" != "LEGACY" ]; then
    echo "Cancelado. No se ha tocado nada."
    exit 1
fi

# Deploy Modo 3 — Manolo AGI
echo "=== Instalando dependencias ==="
/root/ai_bridge/venv/bin/pip install gtts SpeechRecognition

echo "=== Copiando scripts ==="
sudo cp vps_backend/manolo_agi.py /usr/share/asterisk/agi-bin/manolo_agi.py
sudo cp vps_backend/extensions.conf /etc/asterisk/extensions.conf

echo "=== Permisos ==="
sudo chown asterisk:asterisk /usr/share/asterisk/agi-bin/manolo_agi.py
sudo chmod +x /usr/share/asterisk/agi-bin/manolo_agi.py

echo "=== Reiniciando Asterisk ==="
sudo systemctl restart asterisk

echo "=== Listo ==="
echo "Modo 3 (Manolo) desplegado correctamente"
