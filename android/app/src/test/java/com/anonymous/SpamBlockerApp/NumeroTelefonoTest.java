package com.anonymous.SpamBlockerApp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * cd android && ./gradlew :app:testDebugUnitTest --tests '*NumeroTelefonoTest'
 */
public class NumeroTelefonoTest {

    /** La misma tabla que prueban la app (listaNegra.test.ts) y el servidor (test_listas_externas.py). */
    private static List<String[]> casos() throws Exception {
        List<String[]> casos = new ArrayList<>();
        File tabla = new File("../../tests-compartidos/numeros_canonicos.tsv");   // desde android/app
        for (String linea : Files.readAllLines(tabla.toPath(), StandardCharsets.UTF_8)) {
            if (!linea.isEmpty() && !linea.startsWith("#")) casos.add(linea.split("\t", -1));
        }
        assertTrue(casos.size() > 20);
        return casos;
    }

    @Test
    public void formaCanonica() throws Exception {
        for (String[] caso : casos()) {
            assertEquals(caso[0], caso[1], NumeroTelefono.canonico(caso[0]));
            assertEquals("dos veces: " + caso[0], caso[1], NumeroTelefono.canonico(caso[1]));
        }
        assertEquals("", NumeroTelefono.canonico(null));
    }

    @Test
    public void laLlamadaEntranteCoincideConLaEntradaGuardada() {
        Set<String> lista = new HashSet<>();
        lista.add(NumeroTelefono.canonico("+31 6 19500457"));
        assertTrue(NumeroTelefono.estaEn(lista, "+31619500457"));
        assertTrue(NumeroTelefono.estaEn(lista, "0031619500457"));
    }

    @Test
    public void unEspanolConLasMismasCifrasNoCoincide() {
        Set<String> lista = new HashSet<>();
        lista.add(NumeroTelefono.canonico("+31619500457"));
        assertFalse(NumeroTelefono.estaEn(lista, "619500457"));
        assertFalse(NumeroTelefono.estaEn(lista, "+34619500457"));
    }

    @Test
    public void loGuardadoAntesSigueBloqueando() {
        Set<String> lista = new HashSet<>();
        lista.add("600000000");
        assertTrue(NumeroTelefono.estaEn(lista, "+34600000000"));
        assertTrue(NumeroTelefono.estaEn(lista, "600000000"));
    }

    @Test
    public void losPrefijosEspanolesSiguenIgual() {
        for (String n : new String[] {"800123456", "+34800123456", "0034900123456", "902 123 456",
                                      "806123456", "909123456", "11888", "510123456", "515123456",
                                      "860123456", "+34869123456"}) {
            assertEquals(n, NumeroTelefono.nacional(n).substring(0, 3), NumeroTelefono.prefijoBloqueado(n));
        }
        for (String n : new String[] {"600000000", "+34911234567", "516123456", "870123456", "Desconocido", null}) {
            assertNull(n, NumeroTelefono.prefijoBloqueado(n));
        }
    }

    @Test
    public void unExtranjeroNoSeTomaPorUnPrefijoEspanol() {
        assertNull(NumeroTelefono.prefijoBloqueado("+90 532 000 00 00"));   // Turquía: no es un 905
        assertNull(NumeroTelefono.prefijoBloqueado("+8613800000000"));      // China: no es un 861
        assertNull(NumeroTelefono.prefijoBloqueado("+5111234567"));         // Lima: no es un 511
        assertFalse(CommercialPrefixRule.isPrefix400("+40012345678"));      // Rumanía: no es un 400
    }
}
