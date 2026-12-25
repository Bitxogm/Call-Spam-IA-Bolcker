// ContactsModule.java
package com.anonymous.SpamBlockerApp;

import android.content.SharedPreferences;
import androidx.annotation.NonNull;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.WritableNativeMap;

/**
 * Native Module para gestionar whitelist de contactos y Modo Radical
 */
public class ContactsModule extends ReactContextBaseJavaModule {
    private static final String MODULE_NAME = "ContactsModule";
    private static final String PREFS_NAME = "spam_blocker_settings";
    private static final String KEY_MODO_RADICAL = "modo_radical";

    private final ContactsHelper contactsHelper;

    public ContactsModule(ReactApplicationContext reactContext) {
        super(reactContext);
        this.contactsHelper = new ContactsHelper(reactContext);
    }

    @NonNull
    @Override
    public String getName() {
        return MODULE_NAME;
    }

    /**
     * Verifica si un número está en los contactos del usuario
     */
    @ReactMethod
    public void isInContacts(String number, Promise promise) {
        try {
            boolean isContact = contactsHelper.isInContacts(number);
            promise.resolve(isContact);
        } catch (Exception e) {
            promise.reject("IS_IN_CONTACTS_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Obtiene información completa de un contacto
     */
    @ReactMethod
    public void getContactInfo(String number, Promise promise) {
        try {
            ContactsHelper.ContactInfo contact = contactsHelper.findContactByNumber(number);

            if (contact != null) {
                WritableMap map = new WritableNativeMap();
                map.putDouble("id", contact.id);
                map.putString("name", contact.name);
                map.putString("number", contact.number);
                map.putString("photoUri", contact.photoUri);
                promise.resolve(map);
            } else {
                promise.resolve(null);
            }
        } catch (Exception e) {
            promise.reject("GET_CONTACT_INFO_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Activa o desactiva el Modo Radical
     * Modo Radical = Solo permitir llamadas de contactos
     */
    @ReactMethod
    public void setModoRadical(boolean enabled, Promise promise) {
        try {
            SharedPreferences prefs = getReactApplicationContext()
                .getSharedPreferences(PREFS_NAME, ReactApplicationContext.MODE_PRIVATE);

            prefs.edit()
                .putBoolean(KEY_MODO_RADICAL, enabled)
                .apply();

            promise.resolve(enabled);
        } catch (Exception e) {
            promise.reject("SET_MODO_RADICAL_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Lee el estado actual del Modo Radical
     */
    @ReactMethod
    public void isModoRadicalEnabled(Promise promise) {
        try {
            SharedPreferences prefs = getReactApplicationContext()
                .getSharedPreferences(PREFS_NAME, ReactApplicationContext.MODE_PRIVATE);

            boolean enabled = prefs.getBoolean(KEY_MODO_RADICAL, false);
            promise.resolve(enabled);
        } catch (Exception e) {
            promise.reject("IS_MODO_RADICAL_ENABLED_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Activa o desactiva el bloqueo del prefijo 400 (llamadas comerciales)
     */
    @ReactMethod
    public void setBloquearPrefijo400(boolean enabled, Promise promise) {
        try {
            SharedPreferences prefs = getReactApplicationContext()
                .getSharedPreferences(PREFS_NAME, ReactApplicationContext.MODE_PRIVATE);

            prefs.edit()
                .putBoolean(CommercialPrefixRule.PREFS_KEY, enabled)
                .apply();

            promise.resolve(enabled);
        } catch (Exception e) {
            promise.reject("SET_BLOQUEAR_PREFIJO_400_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Lee el estado del bloqueo del prefijo 400 (activado por defecto)
     */
    @ReactMethod
    public void isBloquearPrefijo400Enabled(Promise promise) {
        try {
            SharedPreferences prefs = getReactApplicationContext()
                .getSharedPreferences(PREFS_NAME, ReactApplicationContext.MODE_PRIVATE);

            boolean enabled = prefs.getBoolean(
                CommercialPrefixRule.PREFS_KEY, CommercialPrefixRule.DEFAULT_ENABLED);
            promise.resolve(enabled);
        } catch (Exception e) {
            promise.reject("IS_BLOQUEAR_PREFIJO_400_ENABLED_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Activa o desactiva el bloqueo de extranjeros que no estén en contactos
     */
    @ReactMethod
    public void setBloquearExtranjeros(boolean enabled, Promise promise) {
        try {
            ajustes().edit().putBoolean(FiltroLlamadas.PREFS_EXTRANJEROS, enabled).apply();
            promise.resolve(enabled);
        } catch (Exception e) {
            promise.reject("SET_BLOQUEAR_EXTRANJEROS_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Lee el bloqueo de extranjeros (desactivado por defecto)
     */
    @ReactMethod
    public void isBloquearExtranjerosEnabled(Promise promise) {
        try {
            promise.resolve(ajustes().getBoolean(
                FiltroLlamadas.PREFS_EXTRANJEROS, FiltroLlamadas.EXTRANJEROS_POR_DEFECTO));
        } catch (Exception e) {
            promise.reject("IS_BLOQUEAR_EXTRANJEROS_ENABLED_ERROR", e.getMessage(), e);
        }
    }

    /**
     * Guarda los países permitidos: prefijos sin +, separados por comas ("31,44")
     */
    @ReactMethod
    public void setPaisesPermitidos(String prefijos, Promise promise) {
        try {
            ajustes().edit().putString(FiltroLlamadas.PREFS_PAISES, prefijos).apply();
            promise.resolve(true);
        } catch (Exception e) {
            promise.reject("SET_PAISES_PERMITIDOS_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getPaisesPermitidos(Promise promise) {
        try {
            promise.resolve(ajustes().getString(FiltroLlamadas.PREFS_PAISES, ""));
        } catch (Exception e) {
            promise.reject("GET_PAISES_PERMITIDOS_ERROR", e.getMessage(), e);
        }
    }

    private SharedPreferences ajustes() {
        return getReactApplicationContext()
            .getSharedPreferences(PREFS_NAME, ReactApplicationContext.MODE_PRIVATE);
    }

    /**
     * Cuenta total de contactos (para stats)
     */
    @ReactMethod
    public void getContactsCount(Promise promise) {
        try {
            // No hay API directa eficiente, devolver -1 o implementar si es necesario
            promise.resolve(-1);
        } catch (Exception e) {
            promise.reject("GET_CONTACTS_COUNT_ERROR", e.getMessage(), e);
        }
    }
}
