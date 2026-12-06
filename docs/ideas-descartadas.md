# Ideas valoradas y descartadas por riesgo (oct. 2026)

Descartadas bajo el criterio "solo cambios que no puedan romper lo que ya funciona".
Siguen siendo buenas ideas; lo que las frena es el riesgo, no el valor.

- **Whitelist por número + toggle de números ocultos.** *Riesgo: medio.* Es el agujero real de la app: `shouldShowNotification()` bloquea todos los números ocultos sin excepción y no hay whitelist por número, solo contactos — una llamada legítima con número oculto se contesta y se cuelga sin remedio. Toca el núcleo de decisión de spam, así que exige prueba en dispositivo con número oculto real. **El de más valor de los descartados.**
- **Bloquear desde la notificación.** *Riesgo: bajo-medio.* La notificación ya tiene `addAction`, así que es extender un patrón; el riesgo es el `PendingIntent` y el rebuild de `/android/`. El botón del historial ya cubre el caso principal.
- **Score de reputación** (`2bef944`, `b91e23f`, `f697767` de `claude/modo1-optimized`). *Riesgo: **alto**.* Los tres apilan cambios sobre `CallScreeningServiceImpl.java`, el fichero más caliente, con diez meses de divergencia. Es el único punto donde se puede romper la detección de spam. Si se quiere algo: coger solo `SpamPatternDetector.java` (fichero nuevo, 214 líneas, entra sin conflicto) y decidir la integración aparte.
- **Tests de la capa de llamadas.** *Riesgo: nulo; coste alto.* Ver la deuda de cobertura en la sección 9 de `CLAUDE.md`.

"Degradar a Modo 2 si cae Deepgram o Groq" estaba aquí y se hizo el 18/10/2026: ver `HISTORIAL.md`.


# Fuentes de números de spam descartadas (nov.-dic. 2026)

Investigadas para la lista negra externa y para "Consultar". Regla: solo fuentes gratuitas; un servidor solo las consulta si permiten el acceso automático **de forma expresa**; nunca se evade un bloqueo (ADR-002).

| Fuente | Para el servidor | Para el navegador del usuario |
| --- | --- | --- |
| **QuiénLlama** | Descartada: sus condiciones (punto 9) prohíben robots y scripts sin consentimiento | Descartada: publica los números más buscados, y una consulta de buena fe podría aparecer ahí |
| **ListaSpam** | Descartada: bloquea a los clientes que no son un navegador (403 y CAPTCHA) | Sí, en "Consultar" |
| **TelefonoSpam** | En uso (lista externa), con sus bloqueos respetados. Su ranking devuelve 0 números desde el 05/12/2026 | Descartada: publica los números buscados |
| **tellows** | Descartada: sus datos se sirven por una API de pago o un programa de socios | Sí, en "Consultar" |
| **spamcalls.net** | Descartada: no consta permiso expreso para el acceso automático | Sí, en "Consultar" |
| **Google** | Descartada: su `robots.txt` prohíbe `/search` a los robots | Sí, en "Consultar" (el número entre comillas) |
| **CNMC, consulta de portabilidad** (operador actual) | Descartada: CAPTCHA (Turnstile) y un número por consulta | Descartada: no admite el número en la URL |
| **APIs internas de la web de numeración de la CNMC** | Descartadas: son de su aplicación web, no un servicio publicado para terceros | — |
| **CNMC, Registro de Numeración** (`bd-num.zip`) | **En uso** ("Consultar"): datos abiertos, reutilización autorizada | — |
