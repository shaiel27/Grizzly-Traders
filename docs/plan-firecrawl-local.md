# Plan: Firecrawl autoalojado en el servidor

Diagnóstico del 16-dic-2026. Se ejecutó solo la fase 1.

## Resultado de la fase 1: no instalar

| Sitio | Páginas pedidas | Con texto | Respuesta |
|---|---|---|---|
| investing.com | 10 | 0 | 9 con 403; 1 sin respuesta (el servicio aún arrancaba) |
| globenewswire.com | 10 | 0 | 10 con 403 (Access Denied) |

Imagen probada: `ghcr.io/firecrawl/playwright-service@sha256:937fd57c1f093a2117d40ce0493bee4c9743ecc37f79564653b67425750903d6`, con 215 MB de memoria. El contenedor y la imagen se borraron. Con la configuración por defecto, Firecrawl local no reemplaza a la nube en estos sitios. Las fases 2 a 4 quedan descartadas mientras eso no cambie.

## Conclusión

El servidor puede alojarlo, pero no sirve para lo que se usa hoy (ver el resultado de la fase 1). Antes de la prueba: los dos sitios que hoy llegan a Firecrawl responden **403** a la lectura directa desde el servidor, y la versión autoalojada no incluye Fire-engine (la capa del servicio en la nube para sitios que bloquean). Por eso el plan empieza con una prueba que decide si se sigue o no.

## Diagnóstico

### Servidor
Tiene recursos suficientes (CPU, memoria y disco) para alojarlo.

### Uso actual de Firecrawl (2 a 16 de diciembre, 1.350 ejecuciones)
| Sitio | Llamadas | Con texto | Fallidas |
|---|---|---|---|
| investing.com | 417 | 323 | 94 |
| globenewswire.com | 271 | 266 | 5 |
| fdic.gov | 1 | 1 | 0 |
| **Total** | **689** | **590** | **99** |

- Ritmo: unas 49 llamadas al día, cerca de 1.470 al mes.
- 96 de los 99 fallos fueron «Payment required» (sin saldo), del 10 al 13 de diciembre.
- Solo el nodo `Obtener articulo completo` del pipeline usa Firecrawl (operación `scrape`, markdown, espera de 2 s). La web no lo usa.

### Precios del servicio en la nube (página oficial, 16-dic-2026)
| Plan | Créditos al mes | Precio |
|---|---|---|
| Free | 1.000 | 0 |
| Hobby | 5.000 | 19 USD al mes (16 con pago anual) |

Un scrape cuesta 1 crédito; un 403 o 404 también. No se acumulan.

## Hallazgo aparte: avisos de bufetes publicados en el sitio

Desde el 2 de diciembre hay **105 artículos publicados** que son avisos de despachos de abogados (demandas colectivas) llegados por GlobeNewswire, de 1.284 publicados no manuales. El filtro de bufetes solo se aplica a la publicación en X, no al sitio.

Cada uno gasta créditos de Firecrawl, dos llamadas a GPT y una portada. De las 271 lecturas de GlobeNewswire, cerca de 100 parecen avisos de este tipo (por la URL).

**Arreglo (hecho en el mismo PR que este documento):** `Priorizar y limitar` los descarta antes de leer la página. En el historial real descarta 496 de 2.855 comunicados. Ahorro en Firecrawl: como máximo unas 200 llamadas al mes; puede ser menos, porque otra noticia ocupa la plaza.

## Fase 1: prueba de viabilidad (decide)

1. Fuera de una tanda, levantar solo la imagen `playwright-service` publicada en `127.0.0.1`.
2. Antes de llamarla, leer los campos de su `/scrape` en `apps/playwright-service-ts`.
3. Pedir 10 páginas de investing.com y 10 de globenewswire.com tomadas de ejecuciones recientes.
4. Borrar el contenedor y la imagen.

| Resultado | Decisión |
|---|---|
| La mayoría de ambos sitios llega con texto | Seguir con la fase 2 |
| Solo uno de los dos | Seguir en modo híbrido: ese sitio en local, el otro en la nube |
| Ninguno (403 o página de desafío) | No instalar. Quedarse en la nube y aplicar el filtro de bufetes |

No se añadirán proxys ni técnicas para saltarse bloqueos.

## Fase 2: instalación

En su propia carpeta, separado de n8n, con un compose propio derivado del oficial de la misma versión.

- **Versión:** fijar `v2.11.162` (la que usa la guía oficial) tras confirmar que existe su imagen; `playwright-service` y `nuq-postgres` se fijan por digest. Usar imágenes publicadas, sin compilar en el servidor.
- **Puerto:** `127.0.0.1:3002`. Solo local: la API no tiene autenticación.
- **Quitar** `foundationdb` y `foundationdb-init`.
- **Límites** (por debajo de los que trae el oficial): API 1 CPU / 2 GB, Playwright 1 CPU / 1,5 GB, resto 1 GB entre todos.
- **Concurrencia** a 2: `NUM_WORKERS_PER_QUEUE`, `CRAWL_CONCURRENT_REQUESTS`, `MAX_CONCURRENT_JOBS`, `BROWSER_POOL_SIZE`.
- `restart: unless-stopped` en todos los servicios.
- `.env` con permisos 600: `USE_DB_AUTHENTICATION=false`, `POSTGRES_DB=postgres` y una contraseña de Postgres generada en el servidor.
- **Comprobar:** `/health/readiness`, un scrape de prueba, memoria usada y que el puerto 3002 no responde desde fuera.

Memoria esperada: entre 2 y 4 GB (estimación; Firecrawl no publica un mínimo). Se mide antes de conectar el flujo.

## Fase 3: conectar el flujo (PR)

1. Crear en n8n una credencial «Firecrawl local» con Base URL `http://127.0.0.1:3002/v2` y una clave ficticia. Su botón de prueba puede fallar en local; vale el scrape real.
2. Añadir un nodo de lectura local antes del de la nube. **La nube queda de respaldo** solo si lo local falla.
3. Registrar en los logs quién leyó cada nota.
4. Pruebas en `n8n/resiliencia.test.ts`, respaldo del flujo, importación y reinicio entre tandas.

## Fase 4: una semana de observación

- Créditos gastados en la nube frente a las ~49 llamadas diarias de hoy.
- Porcentaje de éxito local por sitio.
- Memoria y CPU durante las tandas; efecto en la web.
- Con los datos, decidir si se baja o se cancela el plan de pago.

**Vuelta atrás:** reimportar el flujo anterior y `docker compose down`. La credencial de la nube no se toca.

## Riesgos

- Un sitio puede bloquear la IP del servidor, que también sirve la web.
- La lectura local usa un navegador automático, distinto del criterio de la lectura directa, que se identifica como bot. El riesgo legal de investing.com ya está anotado en `docs/fuentes.md`.
- Es un sistema más que mantener y actualizar (API, navegador, Redis, RabbitMQ, Postgres).
- Licencia AGPL-3.0: sin problema para uso interno sin modificar el código.

## Fuentes

- https://github.com/firecrawl/firecrawl
- https://docs.firecrawl.dev/contributing/self-host
- https://www.firecrawl.dev/pricing
