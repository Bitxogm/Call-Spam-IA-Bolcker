#!/bin/bash
# install_service.sh - Instala el servicio systemd en el VPS

set -e

# whisper_server NO se instala ni se arranca: está parado y deshabilitado a propósito.
# manolo_ari.py no lo usa (el STT es Deepgram) y solo lo necesitaba manolo_agi.py, el
# camino antiguo (legacy). Ver CLAUDE.md, sección 3, "Legacy en disco, sin uso".
# Si algún día se recablea, que sea a mano y a propósito, no desde este script.

echo "🔧 Instalando servicio systemd para Asterisk Control API..."

# Copiar archivo de servicio
cp asterisk-control-api.service /etc/systemd/system/

# Recargar systemd
systemctl daemon-reload

# Habilitar para que arranque en boot
systemctl enable asterisk-control-api.service

# Iniciar el servicio
systemctl start asterisk-control-api.service

# Verificar estado
systemctl status asterisk-control-api.service

echo ""
echo "✅ Servicio instalado y arrancado correctamente"
echo "📋 Comandos útiles:"
echo "   systemctl status asterisk-control-api   # Ver estado"
echo "   systemctl restart asterisk-control-api  # Reiniciar"
echo "   journalctl -u asterisk-control-api -f   # Ver logs en tiempo real"
