// FiltroLlamadas.java
package com.anonymous.SpamBlockerApp;

import java.util.HashSet;
import java.util.Set;

/**
 * El orden de decisión de una llamada entrante (docs/specs/extranjeros.md, sección 4).
 * Las emergencias se dejan pasar antes, en CallScreeningServiceImpl.
 *
 * Java puro, sin dependencias de Android, para probarlo con JUnit en la JVM
 * (src/test/.../FiltroLlamadasTest.java).
 */
public final class FiltroLlamadas {
    /** Claves en SharedPreferences "spam_blocker_settings" (las escribe ContactsModule). */
    public static final String PREFS_EXTRANJEROS = "bloquear_extranjeros";
    public static final boolean EXTRANJEROS_POR_DEFECTO = false;
    public static final String PREFS_PAISES = "paises_permitidos";

    /** Lo que queda en el historial local. La app le añade 🌍 y el país (src/utils/paises.ts). */
    public static final String MOTIVO_EXTRANJERO = "Extranjero desconocido, no devuelvas la llamada";
    public static final String ACCION_EXTRANJERO = "Bloqueada sin aviso";

    public enum Decision {
        LISTA_NEGRA, OCULTO, PREFIJO_ESPANOL, CONTACTO, PREFIJO_400, EXTRANJERO, MODO_RADICAL, NORMAL;

        /** Se trata como spam según el modo. EXTRANJERO no: se bloquea sin aviso ni desvío. */
        public boolean esSpam() {
            return this != CONTACTO && this != NORMAL && this != EXTRANJERO;
        }
    }

    /** Leer la agenda tarda: solo se pregunta si las reglas anteriores no han decidido. */
    public interface Contactos {
        /** true o false; null si no se pudo mirar (sin permiso o error). */
        Boolean esContacto();
    }

    public static final class Ajustes {
        public boolean prefijo400 = CommercialPrefixRule.DEFAULT_ENABLED;
        public boolean modoRadical = false;
        public boolean extranjeros = EXTRANJEROS_POR_DEFECTO;
        /** Prefijos de país sin + ("31"). */
        public Set<String> paisesPermitidos = new HashSet<>();
        public Paises paises = new Paises("");
    }

    private FiltroLlamadas() {}

    public static Decision decidir(String numero, boolean enListaNegra, Contactos contactos, Ajustes ajustes) {
        if (enListaNegra) return Decision.LISTA_NEGRA;
        if (esOculto(numero)) return Decision.OCULTO;
        if (NumeroTelefono.prefijoBloqueado(numero) != null) return Decision.PREFIJO_ESPANOL;

        Boolean contacto = contactos.esContacto();
        if (Boolean.TRUE.equals(contacto)) return Decision.CONTACTO;

        if (CommercialPrefixRule.shouldBlock(numero, false, ajustes.prefijo400)) return Decision.PREFIJO_400;
        // Sin poder leer la agenda no se bloquea: podría ser un contacto
        if (contacto != null && ajustes.extranjeros && NumeroTelefono.esExtranjero(numero)
                && !paisPermitido(numero, ajustes)) {
            return Decision.EXTRANJERO;
        }
        if (ajustes.modoRadical) return Decision.MODO_RADICAL;
        return Decision.NORMAL;
    }

    /**
     * En los modos 2 y 3 no se puede rechazar: "ocupado" activa el desvío *67* del
     * operador y la llamada acabaría en el servidor. Se mira el modo guardado, aunque
     * Answer+Hangup esté desactivado: el desvío vive en el operador y puede seguir puesto.
     */
    public static boolean rechazarExtranjero(AnswerHangupHelper.Mode modo) {
        return modo == AnswerHangupHelper.Mode.HANGUP_IMMEDIATELY;
    }

    /** "31, 44" → {"31", "44"} */
    public static Set<String> leerPaises(String guardado) {
        Set<String> prefijos = new HashSet<>();
        if (guardado == null) return prefijos;
        for (String p : guardado.split(",")) {
            if (p.trim().matches("[0-9]{1,4}")) prefijos.add(p.trim());
        }
        return prefijos;
    }

    private static boolean paisPermitido(String numero, Ajustes ajustes) {
        String prefijo = ajustes.paises.prefijoDe(numero);
        return prefijo != null && ajustes.paisesPermitidos.contains(prefijo);
    }

    private static boolean esOculto(String numero) {
        return numero.isEmpty() || numero.equals("Desconocido") || numero.equals("Privado")
            || numero.equals("Número oculto") || numero.equals("Unknown")
            || numero.equals("Oculto") || numero.equals("Privada");
    }
}
