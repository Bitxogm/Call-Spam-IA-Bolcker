package com.anonymous.SpamBlockerApp;

import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.CONTACTO;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.EXTRANJERO;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.LISTA_NEGRA;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.MODO_RADICAL;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.NORMAL;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.OCULTO;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.PREFIJO_400;
import static com.anonymous.SpamBlockerApp.FiltroLlamadas.Decision.PREFIJO_ESPANOL;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Before;
import org.junit.Test;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * cd android && ./gradlew :app:testDebugUnitTest --tests '*FiltroLlamadasTest'
 */
public class FiltroLlamadasTest {
    private static final String HOLANDES = "+31619500457";
    private static final String ESPANOL = "+34600000000";
    private static final String JAMAICA = "+18765550143";

    private String json;
    private FiltroLlamadas.Ajustes ajustes;

    @Before
    public void preparar() throws Exception {
        File tabla = new File("../../datos-compartidos/paises.json");   // desde android/app
        json = new String(Files.readAllBytes(tabla.toPath()), StandardCharsets.UTF_8);
        ajustes = new FiltroLlamadas.Ajustes();
        ajustes.paises = new Paises(json);
        ajustes.extranjeros = true;
    }

    private FiltroLlamadas.Decision decidir(String numero, Boolean contacto) {
        return FiltroLlamadas.decidir(numero, false, () -> contacto, ajustes);
    }

    @Test
    public void unExtranjeroDesconocidoSeBloquea() {
        for (String n : new String[] {HOLANDES, "0031619500457", "+31 6 19500457", "+3554000000", "+905320000000"}) {
            assertEquals(n, EXTRANJERO, decidir(n, false));
        }
        assertFalse("no es spam: no puede acabar en Manolo", EXTRANJERO.esSpam());
    }

    @Test
    public void unPrefijoQueNoEstaEnLaTablaTambien() {
        assertEquals(EXTRANJERO, decidir("+88213000000", false));
    }

    @Test
    public void unContactoExtranjeroPasaSiempre() {
        assertEquals(CONTACTO, decidir(HOLANDES, true));
        ajustes.modoRadical = true;
        assertEquals(CONTACTO, decidir(HOLANDES, true));
    }

    @Test
    public void sinPoderLeerLosContactosNoSeBloquea() {
        assertEquals(NORMAL, decidir(HOLANDES, null));
    }

    @Test
    public void unPaisPermitidoPasa() {
        ajustes.paisesPermitidos = FiltroLlamadas.leerPaises("31, 44");
        assertEquals(NORMAL, decidir(HOLANDES, false));
        assertEquals(EXTRANJERO, decidir("+3225550143", false));   // Bélgica, +32
    }

    @Test
    public void permitirEstadosUnidosNoPermiteElCaribe() {
        ajustes.paisesPermitidos = FiltroLlamadas.leerPaises("1");
        assertEquals(NORMAL, decidir("+12025550143", false));
        assertEquals(EXTRANJERO, decidir(JAMAICA, false));
        ajustes.paisesPermitidos = FiltroLlamadas.leerPaises("1876");
        assertEquals(NORMAL, decidir(JAMAICA, false));
    }

    @Test
    public void unEspanolDesconocidoNoSeVeAfectado() {
        for (String n : new String[] {ESPANOL, "0034600000000", "34600000000", "600000000", "+346000000001", "11888"}) {
            assertFalse(n, NumeroTelefono.esExtranjero(n));
        }
        for (String n : new String[] {ESPANOL, "34600000000", "600000000", "+346000000001"}) {
            assertEquals(n, NORMAL, decidir(n, false));
        }
    }

    @Test
    public void conElInterruptorApagadoNadaCambia() {
        FiltroLlamadas.Ajustes defecto = new FiltroLlamadas.Ajustes();
        assertFalse("apagado por defecto", defecto.extranjeros);
        defecto.paises = new Paises(json);
        assertEquals(NORMAL, FiltroLlamadas.decidir(HOLANDES, false, () -> false, defecto));
        defecto.modoRadical = true;
        assertEquals(MODO_RADICAL, FiltroLlamadas.decidir(HOLANDES, false, () -> false, defecto));
    }

    @Test
    public void ordenDeDecision() {
        ajustes.modoRadical = true;
        // La lista manual gana a todo, y ni siquiera hace falta mirar la agenda
        FiltroLlamadas.Contactos nadie = () -> { fail("no hacía falta leer los contactos"); return null; };
        assertEquals(LISTA_NEGRA, FiltroLlamadas.decidir(HOLANDES, true, nadie, ajustes));
        assertEquals(OCULTO, FiltroLlamadas.decidir("Desconocido", false, nadie, ajustes));
        assertEquals(OCULTO, FiltroLlamadas.decidir("", false, nadie, ajustes));
        assertEquals(PREFIJO_ESPANOL, FiltroLlamadas.decidir("+34902123456", false, nadie, ajustes));
        // Después de contactos
        assertEquals(CONTACTO, decidir("+34400123456", true));
        assertEquals(PREFIJO_400, decidir("+34400123456", false));
        assertEquals(EXTRANJERO, decidir(HOLANDES, false));      // antes que el Modo Radical
        assertEquals(MODO_RADICAL, decidir(ESPANOL, false));
        assertEquals(MODO_RADICAL, decidir(ESPANOL, null));      // como antes: sin agenda, no es contacto
    }

    @Test
    public void unPaisPermitidoNoSeLibraDelModoRadical() {
        ajustes.modoRadical = true;
        ajustes.paisesPermitidos = FiltroLlamadas.leerPaises("31");
        assertEquals(MODO_RADICAL, decidir(HOLANDES, false));
    }

    @Test
    public void queSeTrataComoSpam() {
        for (FiltroLlamadas.Decision d : new FiltroLlamadas.Decision[] {
                LISTA_NEGRA, OCULTO, PREFIJO_ESPANOL, PREFIJO_400, MODO_RADICAL}) {
            assertTrue(d.name(), d.esSpam());
        }
        assertFalse(CONTACTO.esSpam());
        assertFalse(NORMAL.esSpam());
    }

    @Test
    public void soloSeRechazaDondeNoHayDesvio() {
        assertTrue(FiltroLlamadas.rechazarExtranjero(AnswerHangupHelper.Mode.HANGUP_IMMEDIATELY));
        assertFalse(FiltroLlamadas.rechazarExtranjero(AnswerHangupHelper.Mode.BACKEND_FIXED));
        assertFalse(FiltroLlamadas.rechazarExtranjero(AnswerHangupHelper.Mode.BACKEND_AI));
    }

    @Test
    public void tablaDePaises() {
        Paises paises = new Paises(json);
        assertEquals(json.split("\n").length - 2, paises.total());   // una entrada por línea, sin [ ni ]
        assertEquals("31", paises.prefijoDe(HOLANDES));
        assertEquals("1876", paises.prefijoDe(JAMAICA));
        assertEquals("1", paises.prefijoDe("+12025550143"));
        assertNull(paises.prefijoDe("+88213000000"));
        assertNull(paises.prefijoDe(ESPANOL));
    }

    @Test
    public void paisesGuardadosConBasura() {
        assertEquals(new java.util.HashSet<>(java.util.Arrays.asList("31", "1876")),
                     FiltroLlamadas.leerPaises(" 31,,1876, abc,+44,"));
        assertTrue(FiltroLlamadas.leerPaises(null).isEmpty());
        assertTrue(FiltroLlamadas.leerPaises("").isEmpty());
    }
}
