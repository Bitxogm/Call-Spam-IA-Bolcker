// CommercialPrefixRule.java
package com.anonymous.SpamBlockerApp;

/**
 * Regla del prefijo 400: desde el 17/10/2026, en España las llamadas comerciales
 * deben llegar desde números 400.
 *
 * Java puro, sin dependencias de Android, para poder probarla con JUnit en la JVM
 * (src/test/.../CommercialPrefixRuleTest.java).
 */
public final class CommercialPrefixRule {
    /** Clave en SharedPreferences "spam_blocker_settings" (la escribe ContactsModule). */
    public static final String PREFS_KEY = "bloquear_prefijo_400";
    public static final boolean DEFAULT_ENABLED = true;

    private static final String PREFIX = "400";

    private CommercialPrefixRule() {}

    /** 400…, +34400… y 0034400…, con o sin espacios. Un extranjero que empiece por 400, no. */
    public static boolean isPrefix400(String number) {
        return NumeroTelefono.nacional(number).startsWith(PREFIX);
    }

    /** Los contactos siempre ganan: un 400 guardado en la agenda no se bloquea. */
    public static boolean shouldBlock(String number, boolean isContact, boolean enabled) {
        return enabled && !isContact && isPrefix400(number);
    }
}
