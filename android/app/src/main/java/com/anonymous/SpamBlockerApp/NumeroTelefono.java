// NumeroTelefono.java
package com.anonymous.SpamBlockerApp;

import java.util.Set;

/**
 * La forma canónica de un número, la única que se guarda y se compara:
 * españoles, 9 cifras sin prefijo ("600000000"); extranjeros, E.164 completo
 * ("+31619500457"), que nunca se recortan.
 *
 * Misma función que normalizarNumero() (src/utils/listaNegra.ts) y normalizar()
 * (vps_backend/listas_externas.py). Las tres se prueban con la misma tabla,
 * tests-compartidos/numeros_canonicos.tsv: si cambia una, cambian las tres.
 *
 * Java puro, sin dependencias de Android, para probarlo con JUnit en la JVM
 * (src/test/.../NumeroTelefonoTest.java).
 */
public final class NumeroTelefono {
    private static final int CIFRAS_ES = 9;

    private NumeroTelefono() {}

    /** "+31 6 19500457" → "+31619500457"; "+34 600 000 000" → "600000000"; sin cifras → "". */
    public static String canonico(String numero) {
        if (numero == null) return "";
        String cifras = numero.replaceAll("[^0-9]", "");
        boolean internacional = numero.replaceAll("[^0-9+]", "").startsWith("+");
        if (cifras.startsWith("00")) {
            cifras = cifras.substring(2);
            internacional = true;
        }
        if (cifras.isEmpty()) return "";

        if (cifras.startsWith("34")) {
            String resto = cifras.substring(2);
            if (resto.length() == CIFRAS_ES || (internacional && resto.length() < CIFRAS_ES)) return resto;
        }
        // Más cifras que un número español y sin 0 delante: lleva prefijo de país aunque falte el +
        if (internacional || (cifras.length() > CIFRAS_ES && !cifras.startsWith("0"))) return "+" + cifras;
        return cifras;
    }

    /** ¿Está el número en una lista ya guardada en forma canónica? */
    public static boolean estaEn(Set<String> lista, String numero) {
        return lista.contains(canonico(numero));
    }

    /** Lleva un prefijo de país que no es el 34. Un +34 de longitud rara no es un extranjero. */
    public static boolean esExtranjero(String numero) {
        String canonico = canonico(numero);
        return canonico.startsWith("+") && !canonico.startsWith("+34");
    }

    /** El número español sin prefijo, o "" si es extranjero: para mirar prefijos españoles. */
    public static String nacional(String numero) {
        String canonico = canonico(numero);
        return canonico.startsWith("+") ? "" : canonico;
    }

    /**
     * Prefijo español de tarificación especial (80x, 90x, 118) o de call center
     * (510-515, 86x) por el que se bloquea, o null.
     */
    public static String prefijoBloqueado(String numero) {
        String n = nacional(numero);
        return n.matches("(80[0-9]|90[0-9]|118|51[0-5]|86[0-9])[0-9]*") ? n.substring(0, 3) : null;
    }
}
