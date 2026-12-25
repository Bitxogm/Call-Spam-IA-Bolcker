// Paises.java
package com.anonymous.SpamBlockerApp;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Prefijos de país de datos-compartidos/paises.json, la misma tabla que usa la app
 * (src/utils/paises.ts). Aquí solo hacen falta los prefijos, no los nombres.
 *
 * Java puro, sin dependencias de Android, para probarlo con JUnit en la JVM
 * (src/test/.../FiltroLlamadasTest.java).
 */
public final class Paises {
    /** Nombre del fichero dentro de los assets del APK. */
    public static final String ASSET = "paises.json";
    private static final int MAX_CIFRAS = 4;
    private static final Pattern ENTRADA = Pattern.compile("\\[\\s*\"([0-9]+)\"");

    private final Set<String> prefijos = new HashSet<>();

    /** @param json contenido de paises.json: [["31", "NL", "Países Bajos"], …] */
    public Paises(String json) {
        Matcher m = ENTRADA.matcher(json);
        while (m.find()) prefijos.add(m.group(1));
    }

    public int total() {
        return prefijos.size();
    }

    /**
     * El prefijo de país de un extranjero, o null si no está en la tabla. Gana el más
     * largo: +1 876… es Jamaica (1876), no Estados Unidos (1).
     */
    public String prefijoDe(String numero) {
        if (!NumeroTelefono.esExtranjero(numero)) return null;
        String cifras = NumeroTelefono.canonico(numero).substring(1);
        for (int n = Math.min(MAX_CIFRAS, cifras.length()); n > 0; n--) {
            if (prefijos.contains(cifras.substring(0, n))) return cifras.substring(0, n);
        }
        return null;
    }
}
