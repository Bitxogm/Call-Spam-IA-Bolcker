# Spec — "Consultar" con varias fuentes

> Estado: **en producción desde el 06/12/2026**, con las decisiones de la sección 9. URLs de ListaSpam y spamcalls verificadas en el móvil el 06/12/2026.
> Investigación de las fuentes: 06/12/2026, con un User-Agent honesto y pocas peticiones (sección 2). `bd-num.zip` descargado una vez ese día para ver su formato (sección 3.1).

## 1. Objetivo

Que el botón "🔍 Consultar" del historial deje de abrir solo tellows. Tendrá dos partes, cada una con su nombre:

1. **Un dato que da tu servidor**, sin enviar el número a nadie: qué dice el **Registro de Numeración de la CNMC** del rango del número. Sirve para ver:
   - si es móvil, fijo (y de qué provincia), de tarificación adicional o de llamadas comerciales (400);
   - si el rango **no consta asignado**, lo que delata un número falsificado.
2. **Enlaces a otras cuatro fuentes**, que se abren en tu navegador con el número ya puesto. Las consultas tú, no el servidor.

### Fuera de alcance

- **Scraping de cualquier sitio**, y evadir bloqueos (ADR-002): ni CAPTCHA, ni Cloudflare, ni otro User-Agent.
- **Usar las APIs internas de la web de la CNMC** (`/api/numeracion/...`, `/api/portabilidad/...`). Son de su aplicación web, no un servicio publicado para terceros; la portabilidad, además, va con CAPTCHA.
- **Mostrar dentro de la app los resultados de las fuentes del navegador.** Haría falta scraping. Esos resultados se ven en la web de cada fuente.
- **APIs de pago** (la de tellows) y fuentes que exijan registro o tarjeta.
- **El operador actual de un número portado.**
- Que la consulta influya en el bloqueo. Es solo información.
- **El botón fuera del Historial.** Se amplía después si gusta.

## 2. Fuentes

| Fuente | Qué da | Servidor: ¿permite acceso automático? | Condición que lo respalda | En el navegador |
| --- | --- | --- | --- | --- |
| **CNMC, Registro de Numeración** (`bd-num.zip`) | Rango, operador asignado, tipo de numeración, provincia | **Sí** | Ver la nota de abajo | — |
| CNMC, consulta de portabilidad | Operador actual | **No** | CAPTCHA (Cloudflare Turnstile), un número por consulta | Fuera |
| **tellows.es** | Puntuación y comentarios | **No** | Los datos se sirven por una API de pago o un programa de socios | **Sí:** `https://www.tellows.es/num/<n>` |
| **ListaSpam** | Denuncias | **No** | Bloquea a los clientes que no son un navegador (403 y CAPTCHA) | **Sí:** `https://www.listaspam.com/busca.php?Telefono=<n>`. Verificada en el móvil el 06/12/2026 |
| **spamcalls.net** | Denuncias | **No consta** | `robots.txt` lo permite, pero no hay condiciones que lo autoricen de forma expresa | **Sí:** `https://spamcalls.net/es/num/34<n>`. Verificada en el móvil el 06/12/2026, con el 34 delante |
| **Google** | Resultados web | **No** | Su `robots.txt` prohíbe `/search` a los robots | **Sí:** `https://www.google.com/search?q=%22<n>%22` (el número entre comillas) |
| TelefonoSpam | Denuncias | **No** | El scraper de la lista externa respeta sus bloqueos (ADR-002); no autoriza el acceso automático de forma expresa | **Fuera** (abajo) |
| QuiénLlama | Denuncias | **No** | Sus condiciones (punto 9) prohíben robots sin consentimiento | **Fuera** (abajo) |

`<n>` es el número en forma canónica (`normalizarNumero()`): 9 cifras si es español, `+` y su prefijo si es extranjero.

**Extranjeros:** la CNMC solo tiene la numeración española, así que la app no pregunta al servidor y lo dice en la hoja. Solo salen las webs cuya URL admite otro país: spamcalls (`/es/num/31…`) y Google (`"+31…"`).

**Por qué quedan fuera TelefonoSpam y QuiénLlama, también en el navegador:** las dos publican listas de "últimos números buscados". Una consulta de buena fe (tu médico, un vecino) puede acabar apareciendo ahí. Si más adelante se quieren, es una línea en `src/utils/fuentesConsulta.ts`.

**Sobre la CNMC (06/12/2026):**

- La web de numeración (`numeracionyoperadores.cnmc.es`) ofrece el fichero en público con el enlace "Descargar Ficheros de Numeración". Su `robots.txt` lo permite todo.
- Está en el catálogo nacional de datos abiertos (datos.gob.es) como "Registro de Numeración de Telecomunicaciones (CNMC)". Sus condiciones generales de reutilización (Ley 37/2007) autorizan la copia, la extracción y la combinación, con fines comerciales o no.
- **No he encontrado un aviso legal propio de la CNMC:** ni la portada de `cnmc.es` ni la web de numeración lo enlazan. No he probado direcciones al azar. Si aparece uno con condiciones distintas, se revisa esta sección.
- La descarga del 06/12/2026 respondió 200 sin ninguna verificación, con el User-Agent de siempre (`SpamBlockerListas/1.0`).

**Regla para añadir una fuente al servidor:** solo si permite el acceso automático **de forma expresa** (una API pública gratuita, datos abiertos o permiso por escrito). "No consta" no basta.

## 3. Servidor

### 3.1 El fichero de la CNMC

`https://numeracionyoperadores.cnmc.es/bd-num.zip`, unos 120 KB, con `Last-Modified` (el 06/12/2026 traía los datos del 04/12). Dentro, un `.txt` por tipo de numeración:

- **Formato común:** ISO-8859-1, campos separados por `#`, sin cabecera y con fin de línea CRLF o LF según el fichero.
- **Solo lleva rangos con titular**, o que lo tuvieron. Un rango que no aparece en ningún fichero está libre: nadie lo tiene asignado.

| Fichero | Columnas | Prefijo | Tipo que se muestra |
| --- | --- | --- | --- |
| `geograficos.txt` | NDC # bloque # provincia # estado # operador # fecha | NDC + bloque (5-6 dígitos) | "Fijo de <provincia>" |
| `moviles.txt` | prefijo # dígito # dígito # estado # operador # fecha | Los tres primeros juntos (3-5 dígitos) | "Móvil" |
| `tarifasespeciales.txt` | prefijo # bloque # operador # fecha # estado | Prefijo + bloque (6 dígitos) | Según el prefijo (abajo) |
| `llamadas_comerciales.txt` | 400 # bloque # estado # operador # fecha | 400 + bloque (6 dígitos) | "Llamadas comerciales (400)" |
| `svn_nogeo.txt` | prefijo # bloque # operador # fecha # estado | Prefijo + bloque (6 dígitos) | "Servicios vocales nómadas (VoIP, 51)" |
| `personal.txt` | 70x # bloque # operador # fecha # estado | Prefijo + bloque | "Numeración personal (70)" |
| `ai.txt` | prefijo # bloque # operador # fecha # estado | Prefijo + bloque | "Acceso a Internet" |
| `m2m.txt` | prefijo # bloque # operador # uso # fecha # estado | Prefijo + bloque | "Máquina a máquina (no la usan personas)" |

**Ficheros que no se usan:** son códigos cortos, de SMS, de encaminamiento o de preselección, que no son números de 9 dígitos que te llamen. Son `cortos`, `sms_mms`, `nrn2`, `cpsi`, `cpsn`, `irm`, `tetrairm`, `cird`, `svn_geo` y `aut_subasignaciones`.

**Tipo de las tarifas especiales:**

| Prefijo | Tipo |
| --- | --- |
| 800 y 900 | Gratuito para quien llama |
| 901 | Coste compartido |
| 902 | Tarifa nacional (902) |
| 803, 806, 807 y 905 | ⚠️ Tarificación adicional, de pago |

**Estados que trae el fichero:**

| Estado en el fichero | Qué se muestra |
| --- | --- |
| `Asignado`, `Compartido` | "Asignado a <operador>" |
| `Subasignado N` (solo en móviles) | El operador de la línea `Asignado` del mismo rango: es el titular |
| `Libre con Portados` | "Rango liberado, con números portados a otros operadores". **No es señal de falsificación** |

### 3.2 Descarga diaria

Un módulo nuevo, `numeracion.py` (solo librería estándar), y un timer, `manolo-numeracion.timer`, una vez al día a las 05:15 con hasta 30 minutos al azar:

- **Solo si ha cambiado:** `If-Modified-Since` con el `Last-Modified` de la última descarga. Si no ha cambiado (304), no baja nada.
- **Mismo User-Agent honesto** que el scraper (`SpamBlockerListas/1.0`), un solo intento y timeout de 30 s.
- **Carga segura:**
  - se descomprime en memoria (no se escribe nada fuera de `/root/ai_bridge`);
  - se cargan los rangos en `/root/ai_bridge/numeracion.db` (SQLite), en una tabla nueva que se cambia por la vieja al terminar;
  - una descarga a medias o un fichero raro nunca deja la tabla vacía.
- **Validación:** tienen que estar `geograficos`, `moviles` y `tarifasespeciales`, con al menos 5000, 300 y 500 rangos. Si no, es `formato_cambiado`: email, y se siguen usando los datos anteriores.
- **Si la CNMC bloquea** (403, 429, 503, CAPTCHA, verificación de Cloudflare), se aplica la misma política que con TelefonoSpam (ADR-002):
  - no se evade y no se reintenta;
  - queda `bloqueada` y se avisa por email una vez;
  - los datos anteriores se quedan y se vuelve a intentar al día siguiente. No hace falta pausa: es una petición al día y como mucho baja un fichero.
- **Estado** en `/root/ai_bridge/numeracion_state.json`: `ok`, `bloqueada`, `formato_cambiado` o `error_red`, la fecha de los datos y el `Last-Modified`. Emails solo al cambiar de estado.
- **El healthcheck** avisa (check "Numeración CNMC") si no hay datos o llevan 3 días sin una comprobación buena. "Consultar" los sigue dando hasta los 7, así que hay margen para arreglarlo.

### 3.3 Búsqueda

- **Por el prefijo más largo** que encaje con los 9 dígitos, entre todos los ficheros usados.
- **Sin enviar nada a nadie:** todo es local, contra `numeracion.db`.
- **`no_consta`** si ningún rango lo cubre y el número es de un tipo que el registro recoge: empieza por 5, 6, 7, 8 o 9. Solo se dice si hay datos buenos cargados; si no, `sin_datos`.

### 3.4 API

`GET /consulta/<numero>`, con el token de siempre:

```json
{
  "numero": "600000565",
  "fuentes": [
    {
      "fuente": "cnmc_registro",
      "nombre": "CNMC · Registro de numeración",
      "estado": "ok",
      "datos": { "tipo": "Móvil", "operador": "Operador X", "situacion": "Asignado",
                 "prefijo": "6000", "aviso": null },
      "fecha_datos": "2026-12-04"
    }
  ]
}
```

- **Una lista de fuentes, cada una con su nombre y su estado:** nunca una mezcla. Si mañana hay otra fuente permitida, es un elemento más.
- **`estado` de cada fuente:**
  - `ok`;
  - `no_consta`: rango sin asignar;
  - `sin_datos`: aún no hay fichero, o tiene más de 7 días;
  - `error`.
  
  **Que falle una no afecta a las demás.**
- **`datos.aviso`:** `tarificacion_adicional`, `llamadas_comerciales`, `libre_con_portados` o `null`. La app lo usa para el ⚠️.
- **Errores de la petición:** 400 si no es un número español de 9 dígitos tras normalizarlo (los extranjeros incluidos); 401 sin token.
- **Caché:**
  - la CNMC no la necesita: es local;
  - si se añade una fuente remota, cada una lleva la suya por número, de 7 días, para no repetir consultas.

## 4. App

### Botón

- **"🔍 Consultar"** sigue **solo en las tarjetas del Historial** y abre una hoja (modal) en lugar de tellows.
- **No sale en números ocultos** ("Desconocido", "Privado"…), ni en los cortos. En los extranjeros, sí.

### Hoja "Consultar"

```
┌───────────────────────────────────────┐
│ 🔍 600 00 05 65                        │
│                                         │
│ CNMC · Registro de numeración           │
│   Móvil · asignado a Operador X         │
│   Datos del 04/12/2026                  │
│                                         │
│ Consultar en (se abre tu navegador):    │
│   tellows      · tellows.es             │
│   ListaSpam    · listaspam.com          │
│   spamcalls    · spamcalls.net          │
│   Google       · google.com             │
└───────────────────────────────────────┘
```

**Tarjeta de la CNMC, según el estado:**

| Estado | Texto |
| --- | --- |
| `ok` | "Móvil · asignado a Operador X" o "Fijo de Madrid · asignado a…". Con aviso: "⚠️ Tarificación adicional (806): de pago" o "⚠️ Numeración para llamadas comerciales (400)" |
| `ok` con `libre_con_portados` | "Rango liberado, con números portados a otros operadores" |
| `no_consta` | "⚠️ No consta asignado en el registro de la CNMC: probablemente es un número falsificado" |
| `sin_datos` / `error` | "Datos de la CNMC no disponibles ahora" |
| **Sin servidor** (bloqueo de LaLiga, timeout) | "📵 No se pudo contactar con el servidor (¿bloqueo de LaLiga?)". **Los enlaces siguen funcionando**: no dependen del servidor |

**Enlaces:**

- un botón por fuente, con su nombre y **el dominio al que lleva**;
- si `Linking.openURL` falla, se avisa: "No se pudo abrir el navegador";
- la lista de fuentes y sus URLs está en un único fichero (`src/utils/fuentesConsulta.ts`), para cambiarla sin tocar la pantalla.

### Aviso de privacidad (la primera vez)

Antes de abrir el primer enlace sale este aviso, y no vuelve a salir: queda guardado en `app_settings`, clave `aviso_consultar_visto`.

> Al pulsar una fuente, se abre su web en tu navegador con este número. Ese sitio sabrá que lo has buscado, y verá tu IP. Spam Blocker no envía el número a ninguna de ellas.

El destino se ve además en cada botón (el dominio).

## 5. Privacidad: qué se envía a quién

| Acción | Qué viaja | A quién |
| --- | --- | --- |
| Abrir la hoja | El número | Tu servidor (`GET /consulta/<n>`), con el token. Como ya pasa con el historial |
| Dato de la CNMC | Nada por número | El servidor descarga el registro entero una vez al día. La CNMC no sabe qué números consultas |
| Pulsar una fuente | El número, tu IP, tu navegador y sus cookies | Ese sitio y sus rastreadores. Lo abre tu navegador, no Spam Blocker |

## 6. Criterios de aceptación

1. **Dado** un número móvil normal, **cuando** pulso "Consultar", **entonces** veo la tarjeta de la CNMC con "Móvil · asignado a …" y los cuatro enlaces con su dominio.
2. **Dado** un número de un rango que no consta asignado, **cuando** lo consulto, **entonces** la tarjeta avisa de que probablemente es falsificado.
3. **Dado** un 806, **cuando** lo consulto, **entonces** la tarjeta avisa de que es de tarificación adicional.
4. **Dado** que la app no llega al servidor, **cuando** pulso "Consultar", **entonces** veo el aviso de "No se pudo contactar con el servidor" y los enlaces funcionan igual.
5. **Dado** que es la primera vez, **cuando** pulso un enlace, **entonces** sale el aviso de privacidad; la segunda vez, no.
6. **Dado** un número oculto, **entonces** no hay botón "Consultar".
7. **Dado** que la CNMC no ha cambiado el fichero, **cuando** corre el timer, **entonces** no se descarga nada (304).

## 7. Tests previstos

**Python (`unittest`, sin red):**

- **Carga** con un `bd-num.zip` sintético con el formato real (ISO-8859-1, `#`, CRLF):
  - cada fichero con sus columnas;
  - los estados `Subasignado N` y `Libre con Portados`;
  - la tabla se cambia al terminar, y un fichero roto o incompleto no borra la anterior.
- **Descarga:**
  - `If-Modified-Since` y el 304;
  - 403, 429, 503 o Turnstile dan `bloqueada` sin reintentos;
  - siempre el mismo User-Agent;
  - emails solo al cambiar de estado.
- **Búsqueda:** prefijo más largo, `no_consta`, los tipos (móvil, fijo con provincia, 806, 400, 51) y `sin_datos` con datos de más de 7 días.
- **API:** 401, 400 con números raros, el formato de la lista de fuentes, y que una fuente con error no tumba la respuesta.
- **Healthcheck:** el check "Numeración CNMC".

**Vitest:**

- **URLs de cada fuente:** el número normalizado, el 34 de spamcalls y las comillas de Google.
- **Número consultable:** no lo son los ocultos ni los de menos de 9 dígitos.
- **Textos de la tarjeta** por estado y aviso, incluido "sin servidor".
- **`getConsulta()`:** cada fallo con su motivo, nunca una lista vacía.

**En el dispositivo:**

- **Las URLs de ListaSpam y spamcalls:** que abren el número correcto. Verificadas el 06/12/2026.
- **La hoja con red y sin red** (modo avión).
- **El aviso de privacidad:** solo la primera vez.

## 8. Riesgos

| Riesgo | Mitigación |
| --- | --- |
| **El registro da el operador de origen**, no el actual (portabilidad) | La tarjeta dice "asignado a", no "es de" |
| **"No consta" por un fallo del fichero**, no por número falso | Solo se dice con una carga buena y completa (validación de mínimos); si no, `sin_datos`. El texto dice "probablemente" |
| **"Libre con Portados"** se confunde con falsificado | Tiene su propio texto, sin ⚠️ de falsificación |
| **El formato de `bd-num.zip` cambia** | Validación al cargar, email y datos anteriores |
| **La CNMC bloquea la descarga** | ADR-002: no se evade; `bloqueada` y datos anteriores |
| **Una web cambia su URL de búsqueda** | Las URLs están en un solo fichero; se arregla sin tocar la pantalla |
| **Bloqueo de LaLiga** | Solo se pierde la tarjeta de la CNMC; los enlaces no dependen del servidor |

## 9. Decisiones (06/12/2026)

1. `bd-num.zip`: una descarga con el User-Agent honesto para ver el formato. Hecha el 06/12/2026, sin bloqueo.
2. **Fuentes del navegador:** tellows, ListaSpam, spamcalls.net y Google. Fuera TelefonoSpam y QuiénLlama, porque publican los números buscados.
3. **Aviso de privacidad:** la primera vez, con el texto de la sección 4, y el dominio en cada botón.
4. **El botón:** solo en el Historial.
