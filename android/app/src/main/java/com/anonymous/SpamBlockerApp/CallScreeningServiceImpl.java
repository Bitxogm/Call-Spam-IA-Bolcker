// CallScreeningServiceImpl.java
package com.anonymous.SpamBlockerApp;

import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.telecom.Call;
import android.telecom.CallScreeningService;
import android.util.Log;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * Service para detectar y filtrar llamadas entrantes (Android 10+)
 * No requiere ser app de marcador predeterminada.
 */
@RequiresApi(api = Build.VERSION_CODES.Q)
public class CallScreeningServiceImpl extends CallScreeningService {
    private static final String TAG = "CallScreeningService";
    private SharedPreferencesHelper prefsHelper;
    private ContactsHelper contactsHelper;
    private AnswerHangupHelper answerHangupHelper;
    private LogsHelper logsHelper;
    private CallHistoryHelper callHistoryHelper;

    @Override
    public void onScreenCall(@NonNull Call.Details callDetails) {
        Log.d(TAG, "📞 Nueva llamada detectada");

        // Inicializar helpers
        if (prefsHelper == null) {
            prefsHelper = new SharedPreferencesHelper(this);
        }
        if (contactsHelper == null) {
            contactsHelper = new ContactsHelper(this);
        }
        if (answerHangupHelper == null) {
            answerHangupHelper = new AnswerHangupHelper(this);
        }
        if (logsHelper == null) {
            logsHelper = new LogsHelper(this);
        }
        if (callHistoryHelper == null) {
            callHistoryHelper = new CallHistoryHelper(this);
        }

        // Obtener información de la llamada
        String callerNumber = getCallerNumber(callDetails);
        boolean isIncoming = callDetails.getCallDirection() == Call.Details.DIRECTION_INCOMING;

        Log.d(TAG, "Número: " + callerNumber);
        Log.d(TAG, "Dirección: " + (isIncoming ? "ENTRANTE" : "SALIENTE"));
        if (isIncoming) {
            // En Logs de Debug: si esta línea no sale, Android no pasó la llamada por aquí
            logsHelper.logInfo("📞 Screening: llamada entrante de " + callerNumber);
        }

        // TOAST VISIBLE para debugging
        showToast("📞 Llamada detectada: " + callerNumber);

        if (!isIncoming) {
            Log.d(TAG, "Llamada saliente, ignorando");
            respondToCall(callDetails, new CallResponse.Builder().build());
            return;
        }

        // Verificar si es número de emergencia
        if (isEmergencyNumber(callerNumber)) {
            Log.d(TAG, "🚨 NÚMERO DE EMERGENCIA - No se intercepta");
            respondToCall(callDetails, new CallResponse.Builder().build());
            return;
        }

        FiltroLlamadas.Decision decision = decidir(callerNumber);

        if (decision == FiltroLlamadas.Decision.EXTRANJERO) {
            bloquearExtranjero(callDetails, callerNumber);
            return;
        }

        if (decision.esSpam()) {
            Log.d(TAG, "🤖 SPAM POTENCIAL");
            showToast("🤖 SPAM DETECTADO: " + callerNumber);
            logsHelper.logWarning("SPAM detectado: " + callerNumber);

            // 🎯 ANSWER+HANGUP: Si está activado, contestar silenciosamente y colgar
            try {
                // DEBUG: Verificar estado de Answer+Hangup
                boolean answerHangupHelperIsNull = (answerHangupHelper == null);
                boolean answerHangupIsEnabled = (answerHangupHelper != null && answerHangupHelper.isEnabled());
                Log.d(TAG, "🔍 DEBUG - answerHangupHelper null? " + answerHangupHelperIsNull);
                Log.d(TAG, "🔍 DEBUG - isEnabled()? " + answerHangupIsEnabled);
                showToast("🔍 A+H: null=" + answerHangupHelperIsNull + ", enabled=" + answerHangupIsEnabled);
                logsHelper.logDebug("Answer+Hangup: null=" + answerHangupHelperIsNull + ", enabled=" + answerHangupIsEnabled);

                if (answerHangupHelper != null && answerHangupHelper.isEnabled()) {
                    AnswerHangupHelper.Mode mode = answerHangupHelper.getMode();
                    Log.d(TAG, "🔇 Answer+Hangup ACTIVO - Modo: " + mode.name());
                    
                    if (mode == AnswerHangupHelper.Mode.HANGUP_IMMEDIATELY) {
                        // MODO 1: Permitir que suene para que AccessibilityService/Receiver lo conteste y cuelgue
                        Log.d(TAG, "🔓 MODO 1: Permitir llamada para auto-contestación local");
                        showToast("🔇 Escudo 1: Se contestará pronto...");
                        
                        // Marcar número para answer+hangup
                        answerHangupHelper.markForAnswerHangup(callerNumber);

                        // Registrar en el historial: es el único punto del camino
                        // de Modo 1 que conoce el número. CallAccessibilityService,
                        // que es quien cuelga, solo escribe en LogsHelper.
                        callHistoryHelper.addSpamCall(callerNumber, "Spam", "Answer+Hangup");

                        SpamNotificationManager.showIncomingSpamNotification(
                            this,
                            callerNumber,
                            "Modo 1 — Answer+Hangup"
                        );

                        CallResponse response = new CallResponse.Builder()
                            .setDisallowCall(false)      // NO bloquear (permitir)
                            .setRejectCall(false)        // NO rechazar (permitir que suene)
                            .setSkipCallLog(false)
                            .setSkipNotification(false)
                            .build();

                        respondToCall(callDetails, response);
                    } else {
                        // MODO 2 y 3 (BACKEND): RECHAZAR con señal BUSY usando TelecomManager
                        // Esto envía señal "Busy" real y activa el desvío condicional (*67*...)
                        Log.d(TAG, "🔒 MODO BACKEND: Rechazando con TelecomManager.endCall()...");
                        showToast("🛡️ Desviando a Víctor...");
                        try {
                            SpamNotificationManager.showBackendCallNotification(
                                this, callerNumber, mode == AnswerHangupHelper.Mode.BACKEND_AI);
                        } catch (Exception e) {
                            // Un fallo del aviso no puede impedir el desvío
                            Log.e(TAG, "❌ Error en la notificación de desvío: " + e.getMessage());
                        }
                        
                        // Usar TelecomManager para enviar señal BUSY
                        try {
                            android.telecom.TelecomManager telecomManager = 
                                (android.telecom.TelecomManager) getSystemService(TELECOM_SERVICE);
                            
                            if (telecomManager != null && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                                boolean success = telecomManager.endCall();
                                Log.d(TAG, "✅ TelecomManager.endCall() ejecutado: " + success);
                            } else {
                                Log.w(TAG, "⚠️ TelecomManager no disponible, usando fallback");
                                // Fallback: usar CallResponse normal
                                CallResponse response = new CallResponse.Builder()
                                    .setDisallowCall(true)
                                    .setRejectCall(true)
                                    .setSilenceCall(true)
                                    .setSkipCallLog(false)
                                    .setSkipNotification(true)
                                    .build();
                                respondToCall(callDetails, response);
                                return;
                            }
                        } catch (Exception e) {
                            Log.e(TAG, "❌ Error usando TelecomManager.endCall(): " + e.getMessage());
                        }
                        
                        // Después de endCall(), aún necesitamos responder al CallScreeningService
                        CallResponse response = new CallResponse.Builder()
                            .setDisallowCall(true)
                            .setRejectCall(true)
                            .setSilenceCall(true)
                            .setSkipCallLog(false)
                            .setSkipNotification(true)
                            .build();
                        
                        respondToCall(callDetails, response);
                    }
                } else {
                // Modo normal: Mostrar notificación
                Log.d(TAG, "📲 Mostrando notificación de spam");
                logsHelper.logInfo("Notificación de spam enviada para: " + callerNumber);
                callHistoryHelper.addSpamCall(callerNumber, "Spam", "Notification");
                SpamNotificationManager.showIncomingSpamNotification(
                    this,
                    callerNumber,
                    "Notificación (Answer+Hangup desactivado)"
                );

                showToast("📲 Notificación enviada");

                // NO bloquear la llamada, dejar que suene
                // El usuario decidirá si contestar con IA
                CallResponse response = new CallResponse.Builder()
                    .setDisallowCall(false)  // NO bloquear
                    .setRejectCall(false)    // NO rechazar
                    .setSkipCallLog(false)   // SÍ registrar en log
                    .setSkipNotification(false)  // SÍ mostrar notificación del sistema
                    .build();

                respondToCall(callDetails, response);
                }
            } catch (Exception e) {
                Log.e(TAG, "❌ Error en Answer+Hangup: " + e.getMessage(), e);
                showToast("❌ Error Answer+Hangup: " + e.getMessage());
                logsHelper.logError("Error Answer+Hangup: " + e.getMessage() + " para número: " + callerNumber);

                // Fallback: Modo normal con notificación
                SpamNotificationManager.showIncomingSpamNotification(this, callerNumber, "Modo 1 - Error (fallback)");
                callHistoryHelper.addSpamCall(callerNumber, "Spam", "Notification (fallback)");
                CallResponse response = new CallResponse.Builder()
                    .setDisallowCall(false)
                    .setRejectCall(false)
                    .setSkipCallLog(false)
                    .setSkipNotification(false)
                    .build();
                respondToCall(callDetails, response);
            }
        } else {
            Log.d(TAG, "✅ Número conocido/confiable - Permitiendo");
            showToast("✅ Número normal: " + callerNumber);
            logsHelper.logInfo("Llamada permitida: " + callerNumber);
            // Modos 2 y 3: botones para pasarla a Manolo a mano mientras suena. La
            // decisión queda en Logs de Debug, para verla sin cable
            String resultado;
            try {
                String motivo = IncomingCallNotice.motivoNoMostrar(
                    answerHangupHelper.isEnabled(), answerHangupHelper.getMode());
                resultado = motivo != null
                    ? "no mostrada porque: " + motivo
                    : SpamNotificationManager.showIncomingCallChoice(this, callerNumber);
            } catch (Exception e) {
                // Un fallo del aviso no puede impedir que la llamada suene
                Log.e(TAG, "❌ Error mostrando los botones de pasar a Manolo: " + e.getMessage());
                resultado = "no mostrada porque: error " + e.getClass().getSimpleName() + ": " + e.getMessage();
            }
            logsHelper.logInfo(IncomingCallNotice.lineaDecision(callerNumber, resultado));
            respondToCall(callDetails, new CallResponse.Builder().build());
        }
    }

    /**
     * Muestra un Toast en el hilo principal (para debugging visual)
     */
    private void showToast(String message) {
        new Handler(Looper.getMainLooper()).post(() -> {
            Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
        });
    }

    /**
     * Obtiene el número del caller
     */
    private String getCallerNumber(Call.Details callDetails) {
        if (callDetails.getHandle() != null) {
            String number = callDetails.getHandle().getSchemeSpecificPart();
            return number != null ? number : "Desconocido";
        }
        return "Desconocido";
    }

    /**
     * Verifica si es número de emergencia
     */
    private boolean isEmergencyNumber(String number) {
        if (number == null) return false;

        String cleaned = number.replaceAll("[^0-9]", "");

        return cleaned.equals("112") ||
               cleaned.equals("911") ||
               cleaned.equals("091") ||  // Policía España
               cleaned.equals("080") ||  // Bomberos España
               cleaned.equals("061");    // Urgencias médicas España
    }

    /** Junta los datos y aplica el orden de decisión de FiltroLlamadas. */
    private FiltroLlamadas.Decision decidir(String number) {
        FiltroLlamadas.Decision decision = FiltroLlamadas.decidir(
            number,
            prefsHelper.isInBlacklist(number),
            () -> contactsHelper.esContacto(number),
            leerAjustes());
        Log.d(TAG, "⚖️ Decisión para " + number + ": " + decision);
        if (decision == FiltroLlamadas.Decision.LISTA_NEGRA) showToast("🚫 SPAM DETECTADO (Blacklist)");
        if (decision == FiltroLlamadas.Decision.MODO_RADICAL) showToast("🚫 MODO RADICAL");
        return decision;
    }

    /** Si algo falla al leerlos, valen los valores por defecto de cada ajuste. */
    private FiltroLlamadas.Ajustes leerAjustes() {
        FiltroLlamadas.Ajustes ajustes = new FiltroLlamadas.Ajustes();
        try {
            SharedPreferences prefs = getSharedPreferences("spam_blocker_settings", MODE_PRIVATE);
            ajustes.prefijo400 = prefs.getBoolean(
                CommercialPrefixRule.PREFS_KEY, CommercialPrefixRule.DEFAULT_ENABLED);
            ajustes.modoRadical = prefs.getBoolean("modo_radical", false);
            if (prefs.getBoolean(FiltroLlamadas.PREFS_EXTRANJEROS, FiltroLlamadas.EXTRANJEROS_POR_DEFECTO)) {
                ajustes.paisesPermitidos = FiltroLlamadas.leerPaises(
                    prefs.getString(FiltroLlamadas.PREFS_PAISES, ""));
                ajustes.paises = new Paises(leerAsset(Paises.ASSET));
                // Lo último: sin la tabla no se sabría qué países están permitidos
                ajustes.extranjeros = true;
            }
        } catch (Exception e) {
            Log.e(TAG, "Error leyendo los ajustes: " + e.getMessage());
            logsHelper.logError("Error leyendo los ajustes del filtro: " + e.getMessage());
        }
        return ajustes;
    }

    private String leerAsset(String nombre) throws IOException {
        try (InputStream in = getAssets().open(nombre)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        }
    }

    /**
     * No suena ni deja aviso de llamada perdida, que es el cebo del wangiri, y no pasa
     * a Manolo (docs/specs/extranjeros.md, sección 5).
     */
    private void bloquearExtranjero(Call.Details callDetails, String number) {
        AnswerHangupHelper.Mode modo = answerHangupHelper.getMode();
        boolean rechazar = FiltroLlamadas.rechazarExtranjero(modo);
        respondToCall(callDetails, new CallResponse.Builder()
            .setDisallowCall(true)
            .setRejectCall(rechazar)
            .setSkipNotification(true)
            .build());
        callHistoryHelper.addSpamCall(
            number, FiltroLlamadas.MOTIVO_EXTRANJERO, FiltroLlamadas.ACCION_EXTRANJERO);
        logsHelper.logInfo("🌍 Extranjero desconocido bloqueado sin aviso: " + number
            + " (" + modo.name() + ", " + (rechazar ? "rechazada" : "sin rechazar, para no activar el desvío") + ")");
    }
}
