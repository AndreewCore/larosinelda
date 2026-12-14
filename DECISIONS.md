# Registro de decisiones (ADR ligero)

Formato: contexto → decisión → consecuencias.

## D-001 · Versiones del stack (2026-12-11)
Verificadas con `pnpm view` y con el generador oficial `create-next-app@latest`:
next 16.5.1, react 19.3.1, tailwindcss 4.3.x, shadcn CLI 4.24 (preset radix-nova), drizzle-orm 0.45.4,
drizzle-kit 0.31.11, @libsql/client 0.18.0, zod 4.6.7, @vercel/blob 2.9.0, vitest 5.1.2,
@playwright/test 1.65.2 (fijada; ver D-016). Todas estables (sin RC/beta).

## D-002 · TypeScript 5.9 en lugar de 7.0
TypeScript 7.0.2 (compilador nativo) es la última estable, pero la plantilla oficial de Next 16.5 fija
`typescript@^5` y el plugin de TS de Next / typescript-eslint se validan contra 5.x. Se usa 5.9.3 en modo
`strict` para no arriesgar la cadena de tipos de Next. Revisable tras el hackathon.

## D-003 · Cache Components activado (default de Next 16.5)
Con `cacheComponents` los datos son dinámicos por defecto y solo se cachea lo marcado con `use cache`.
Encaja con «un cambio de precio se refleja de inmediato»: el panel y el POS leen siempre de Turso. Las
lecturas de sesión (`cookies()`) van detrás de `<Suspense>`, lo que además obliga a tener estados de carga
(criterio de evaluación). El sitio público podrá cachear con `cacheTag` + invalidación desde el panel.

`partialPrefetching: true` se mantiene activado (lo genera `create-next-app` 16.5 junto a `cacheComponents`).
Razones, según la documentación incluida en `node_modules/next/dist/docs` (`partialPrefetching.md`):
dejarlo sin definir equivale a `false` y emite una advertencia cuando `cacheComponents` está activo; `false`
solo se recomienda para apps que adoptaron Cache Components antes de que existiera Partial Prefetching (no es
el caso); con `true` se precarga un App Shell reutilizable por ruta en lugar de una precarga por enlace, lo que
reduce peticiones en el sitio público y en la navegación del panel; las rutas que leen `cookies()` cachean su
shell por sesión en el cliente, así que no mezcla datos de usuarios. Ambas opciones serán el comportamiento
por defecto en la próxima versión mayor.

## D-004 · Desarrollo y pruebas sobre libSQL local
Turso es libSQL; `@libsql/client` acepta `file:` y `libsql://`. Desarrollo, pruebas de integración y e2e usan
un archivo local con las mismas migraciones Drizzle; producción usa Turso. Mismo dialecto SQL, mismo driver.

## D-005 · Fuentes con `next/font`
`next/font/google` descarga la fuente en build y la sirve desde el propio dominio: en tiempo de ejecución no
hay llamadas a servicios externos (regla «no consumir APIs externas»).

## D-006 · pnpm y builds permitidos
Se permite el script de instalación de `esbuild` (tsx, drizzle-kit, vite) y `sharp` (optimización de imágenes)
en `pnpm-workspace.yaml`; el resto queda bloqueado por defecto.

## D-007 · Flujo de Git simplificado
Proyecto individual de 72 h: ramas `main`, `dev` y `feature/*` (`fix/*`, `docu/*`). Integración a `dev` con
merge commit `--no-ff` (sin squash, para conservar el historial progresivo que exigen las bases); `dev → main`
en hitos de despliegue con tag. Sin rama `staging` (el disparador de CI se eliminó; la rama local se conserva
hasta autorización explícita). Toda creación de ramas, commits, push y PR requiere autorización del participante.

## D-008 · Transacciones, guardas y reintentos
Verificado en el código instalado: Drizzle 0.45.4 ignora la config de `transaction()`; `@libsql/client` 0.18.0
usa por defecto `mode = "write"` (`BEGIN IMMEDIATE`) en sqlite3/http/ws. Toda escritura multi-tabla usa
`uow.write()`. Actualizaciones condicionales con `rowsAffected === 1`. `withWriteRetry` (máx. 3) solo para
`SQLITE_BUSY`/`SQLITE_LOCKED`/red antes del `COMMIT`; `COMMIT` ambiguo → verificar antes de reintentar.

## D-009 · Idempotencia con fencing
`checkout_operations` con clave única, hash SHA-256 de la petición normalizada (`checkout:v1|` + JSON
canónico), estado, `generation` (token de fencing), lease y resultado terminal. Toda escritura sobre la
operación —incluida la inserción del intento `PENDING` (`INSERT … SELECT … WHERE state='PROCESSING' AND
generation=?`)— verifica la propiedad de forma atómica. La recuperación incrementa `generation` y cierra como
`FAILED/INTERRUPTED` sin re-ejecutar; el POS reintenta con una clave nueva solo por acción explícita del cajero.

## D-010 · Lease y `maxDuration`
`maxDuration = 30` explícito en las rutas de checkout y anulación (se verifica contra la documentación de
Vercel del plan real en la fase 4). `LEASE_MS = 60 s` = `maxDuration` + 30 s de margen, comprobado por prueba
unitaria. Leases comparados con el reloj de la BD. Presupuesto previo a la transacción: 15 s.

**Verificación (fase 4, 2026-12-11).** Documentación de Vercel, «Configuring Maximum Duration for Vercel Functions»
(https://vercel.com/docs/functions/configuring-functions/duration, actualizada 2026-08-24) y «Vercel Functions
Limits» (https://vercel.com/docs/functions/limitations): con Fluid Compute (activado por defecto), **Hobby: 300 s
por defecto y como máximo**; Pro y Enterprise: 300 s por defecto, 800 s de máximo. En App Router la duración se
declara con `export const maxDuration` en el `route.ts`; al superarla, Vercel termina la función con 504
`FUNCTION_INVOCATION_TIMEOUT`. Por tanto `maxDuration = 30` es válido en Hobby (baja el límite de 300 s a 30 s) y
`LEASE_MS = 60 s` ≥ (30 s + 30 s de margen): una petición que siga viva nunca ve vencer su lease. La guía de Next
16.5 incluida (`route-segment-config/maxDuration.md`) confirma que la opción sigue disponible con Cache Components.
Constantes en `src/modules/sales/application/limits.ts`; `tests/unit/limits.test.ts` comprueba la desigualdad, el
tope de Hobby y que `/api/sales/checkout` y `/api/invoices/[id]/void` exportan el literal `30`. La anulación es de la
fase 5: su ruta existe ya con guardia y responde 501 sin escribir nada.

## D-011 · Revalidación dentro de la transacción
`products.version` (precio, nombre, activo, categoría, receta) y `settings.version` (IVA). La cotización previa
es optimista; dentro de `BEGIN IMMEDIATE` se re-leen y comparan versiones. Si difieren → `CATALOG_CHANGED`
(la aprobación simulada fue por otro importe). La venta usa solo valores leídos dentro de la transacción.

## D-012 · Ledger de inventario con orden monótono
`InventoryLedger` es el único escritor de `supplies.stock_qty`; cada cambio inserta su movimiento en la misma
transacción. `supply_seq` consecutivo por insumo (`UNIQUE(supply_id, supply_seq)`, asignado desde
`supplies.last_movement_seq` en la misma sentencia `UPDATE … RETURNING`) + `id AUTOINCREMENT`. La conciliación
nunca ordena por `created_at`. El stock inicial del seed entra como movimientos `INITIAL`. Movimientos
append-only por triggers.

## D-013 · Semántica de pago y tarjeta de prueba
La decisión simulada (`simulated_decision`) no es un cobro. `CHECKOUT_FAILED` significa que la autorización
simulada no se convirtió en venta; nunca se describe como reembolso ni reverso. Tarjetas: selector explícito
de tarjetas ficticias (`DEMO_APPROVED`, `DEMO_DECLINED_FUNDS`, `DEMO_DECLINED_BLOCKED`); se guarda solo
`test_card_id`, sin números ni últimos 4 dígitos (cumple «no se solicitan ni guardan datos reales de tarjetas»).

## D-014 · Imágenes
Fotos reales del archivo de marca → `scripts/prepare-images.ts` → WebP (1600/480 px) en `assets/images/**`
(versionado, ~5 MB); el zip original (1,2 GB) nunca entra al repo. Producción: Vercel Blob (obligatorio).
Desarrollo: Blob si hay token, si no `LocalDevStorage` en `public/uploads/` (ignorado). Pruebas:
`FakeImageStorage`. Productos sin foto: `image_url = NULL` con placeholder neutro de marca.

## D-015 · Tema provisional — **sustituida por D-018**
Tres tokens `--brand-1/2/3` (provisionales del documento de marca: `#E81F76`, `#6BC4E8`, `#F5CE3E`), reemplazables
por la paleta oficial del Vibe Pack (exactamente 3 HEX), logo en un único componente y micro-interacción en un
único módulo. *Los tres tokens provisionales ya no existen; ver D-018.*

## D-016 · Playwright fijado en 1.65.2 por política de antigüedad mínima de pnpm
El CI falló en `pnpm install --frozen-lockfile` con `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`: Playwright 1.66.0
se publicó el 2026-12-10 19:51 UTC, dentro de la ventana de 24 h que pnpm aplica como control de cadena de
suministro. En lugar de relajar la política, se fija `@playwright/test` en **1.65.2** (2026-12-01, estable) sin
caret. La verificación válida fue el propio CI del PR #1 (paso «Lockfile passes supply-chain policies»).
**Corrección:** una comprobación local posterior mostró que `pnpm install --config.minimum-release-age=1440`
no reproduce la política del CI (aceptó un paquete de menos de 24 h), así que la «verificación local» citada
antes no era concluyente. Regla práctica: no añadir dependencias publicadas hace menos de 24 h y comprobar la
fecha con `pnpm view <pkg> time` antes de fijarlas. Actualizar a 1.66.x cuando supere la ventana, si aporta algo.

## D-017 · Node.js 26 LTS
Verificado (2026-12-11) en la documentación de Vercel (`/docs/functions/runtimes/node-js/node-js-versions`):
versiones disponibles 26.x (predeterminada para proyectos nuevos), 24.x y 22.x; `engines.node` de
`package.json` prevalece sobre la configuración del proyecto y solo se elige la versión mayor. En el índice
oficial de Node.js (`nodejs.org/dist/index.json`) las tres son LTS; 26 (v26.15.0, «Lithium») es la LTS más
reciente y coincide con el entorno local (v26.13.0). Se alinea:
- `package.json` → `"engines": { "node": "26.x" }` (rango que Vercel resuelve a la última 26.x).
- `.nvmrc` → `26` (para nvm/fnm local; la documentación de Vercel no menciona `.nvmrc`, por eso `engines` es la
  fuente que usa Vercel).
- CI → `actions/setup-node` con `node-version: 26`.
- `@types/node` → `26.6.11` exacto: 26.6.12 se publicó el 2026-12-10 11:38 UTC (menos de 24 h) y violaría la
  política de antigüedad mínima del CI (D-016). Se deduplicó el lockfile para que `@types/ws` no arrastre 26.6.12.

## D-018 · Identidad visual oficial: logo SVG, paleta de 7 colores y Myriad Pro (2026-12-11)
**Contexto.** El cliente entregó «Guía visual · La Rosinelda» (PDF), el logo `rosinelda_logo_Color.svg` y
`MyriadPro-Bold.otf`. La guía fija **7 colores** del logo con HEX exactos y Myriad Pro como fuente, con Open Sans
como respaldo si no se puede usar en la web. Las bases (sección 5) describen el Vibe Pack como logo SVG + paleta
de **3** HEX + una micro-interacción, revelado en el stream de inauguración.

**Decisión.**
- Paleta: los 7 HEX de la guía son los únicos colores de marca del tema (`--brand-*` en `globals.css`, espejo en
  `src/components/brand/tokens.ts`): marrón principal `#61340E` (títulos, texto, banner), marrón claro `#875C38`
  (detalles, texto secundario), beige `#D9C090` (fondos suaves, tarjetas), rojo `#BB1F34` (botones, CTA), amarillo
  `#FBD356` (resaltados, promociones), celeste `#7DCBE3` (fondos y detalles frescos), blanco `#FFFFFF` (fondo
  principal, tarjetas). Se mapean a los tokens de shadcn: `primary` rojo/blanco, `secondary` beige/marrón,
  `accent` amarillo/marrón, `foreground` marrón, `muted-foreground` marrón claro, `sidebar` marrón/blanco.
- `muted` es un tinte `color-mix(in srgb, beige 30 %, blanco)` (≈ `#F4ECDE`), no un HEX nuevo: sobre beige
  sólido el texto secundario (marrón claro) solo alcanza 3.29.
- Contraste WCAG AA (verificado por `tests/unit/brand-contrast.test.ts`, que lee `globals.css`): el texto sobre
  amarillo y celeste es siempre marrón principal (blanco: 1.44 y 1.82); marrón claro y rojo no van como texto sobre
  beige (3.29 y 3.54); los botones rojos llevan texto blanco (6.25). Bordes de input y anillos de foco ≥ 3:1.
- Sin modo oscuro: la guía no define colores oscuros y no se inventan. Si el Vibe Pack lo pide como
  micro-interacción, se diseña en la fase 8 con estos mismos tokens.
- Tipografía: **Myriad Pro es obligatoria** (Guía visual y bases). Se usa en **títulos y elementos destacados**
  (menús, botones, precios, etiquetas y antetítulos) mediante el token `--font-brand: "Myriad Pro"`, al frente de
  `--font-heading` y con Open Sans de respaldo en la pila. El texto corrido sigue en **Open Sans** (`next/font/google`,
  D-005) porque el cliente solo entregó el peso **Bold**; por lo mismo, las palabras finas de un título quedan en Open Sans
  y las negritas en Myriad. «Rosinelda» solo aparece como parte del logo, nunca como fuente.
- **Myriad Pro se sirve desde Blob, no desde el repositorio** (decisión del participante, 2026-12-12). Es comercial y el
  repositorio es público: ni el `.otf` ni el `.woff2` entran en git ni en `public/` (`brand-font.test.ts` falla si git
  rastrea un archivo de Myriad). `MyriadPro-Bold.otf` (en `assets-source/`, ignorado) se convierte a WOFF2 (51 KB) fuera
  del repositorio y se sube al almacén público propio con ruta fija y sin sufijo aleatorio:
  `https://e7y17tw6neuks65z.public.blob.vercel-storage.com/brand/fonts/myriad-pro-bold.woff2` (`BRAND_FONT_URL`, no es
  secreta; `content-type: font/woff2`, CORS `*`). La carga es un `@font-face` en `globals.css` (`font-weight: 700`,
  `font-display: swap`) más un `preconnect` al host desde el layout raíz. Con `swap` el texto aparece al instante en Open
  Sans y cambia al llegar la fuente, así que ni el CI ni el e2e dependen de la red. La imagen Open Graph sigue con Open
  Sans porque `next/og` necesita los bytes de la fuente en el repositorio.
- **Volver a subirla:** convertir con fontTools (`TTFont(otf).flavor = "woff2"`, fuera del repositorio) y ejecutar
  `pnpm upload:brand-font <ruta/myriad-pro-bold.woff2>`. El script lee `BLOB_READ_WRITE_TOKEN` y `BLOB_STORE_ID` de
  `.env.production.local` sin imprimirlos, comprueba la firma `wOF2`, falla si el token es de otro almacén y sobrescribe
  la misma ruta, así que la URL no cambia. El smoke comprueba que responde 200 con `font/woff2` y CORS `*`.
- **Protección de bots de Vercel (2026-12-13).** El almacén de Blob responde 403 «Vercel Security Checkpoint»
  (`x-vercel-mitigated: challenge`) a Chrome headless, y durante un rato a toda petición desde una IP que hizo muchas
  peticiones automáticas. Por eso las capturas y el e2e headless muestran Open Sans (el respaldo por `swap`, sin fallar).
  Con `curl` la fuente responde 200, `font/woff2` y CORS `*` también con `Origin`. Falta confirmar en un navegador real
  que se carga.
- Logo: `public/brand/rosinelda-logo.svg`, copia byte a byte del SVG entregado (sin optimizar: conserva su
  manifiesto de procedencia C2PA, que cualquier reescritura invalidaría; 98 KB). `<BrandLogo/>` es el único
  componente que lo muestra, con texto alternativo accesible.
- Materiales fuente (PDF, `.otf`, vista previa JPEG, zips) en `assets-source/`; nunca se versionan.

**Vibe Pack (confirmado por el participante, 2026-12-12).** El Vibe Pack son los **dos zips del cliente**:
`rosinelda_logo_Color.zip` (el logo SVG, idéntico a `public/brand/rosinelda-logo.svg`; «Guía visual · La Rosinelda»
con los 7 HEX; `MyriadPro-Bold.otf`) y el zip de Drive `Rosinelda -20261211T054808Z-1-001.zip` (fotos de producto,
artes, vídeos, recortes y «DOCUMENTO BRANDING ROSINELDA ORIGINAL con mockups.pdf»). No hay otro paquete pendiente. La
mención de las bases a «3 HEX» no aplica: la paleta oficial son los **7 HEX** de la guía; la fuente, Myriad Pro (servida desde Blob, arriba). Los **5 HEX** que lista el PDF de branding original **se descartan**: no coinciden con sus
propias muestras ni con el logo SVG. Ese PDF sigue siendo fuente de lenguaje visual (frutas flotantes, productos
recortados, chorreado de chocolate, «100 % natural · artesanal · calidad · nutritivos»), que usa el rediseño (D-035).
Ninguno de los dos zips define la micro-interacción: la eligió el participante (D-032).

**Consecuencias.** R11 pasa a «logo SVG + paleta oficial de 7 HEX + micro-interacción». Cualquier color nuevo debe salir de
estos tokens; la prueba de contraste falla si aparece un HEX fuera de la paleta en `:root`.

**Actualización (fase 8, D-032).** La micro-interacción elegida por el participante es el menú lateral animado y la espiral
animada del logo. El archivo del logo sigue intacto; `AnimatedBrandLogo` lo muestra junto a `BrandLogo`.

## D-019 · Escrituras locales `file:`: mutex por archivo y reinicio tras SQLITE_BUSY (2026-12-11)
**Contexto (defecto real).** Con el driver local `file:` de `@libsql/client` 0.18.0 (libsql 0.5.29, las últimas
estables), cuando una sentencia falla con `SQLITE_BUSY` la sentencia preparada **no se finaliza ni se resetea**
(`Statement` no tiene `reset()`) y la conexión vuelve al pool. Desde entonces esa conexión rechaza todo `COMMIT`
(«SQLITE_BUSY: cannot commit transaction - SQL statements in progress») hasta que el GC finalice la sentencia, y el
`BEGIN` abandonado puede retener el lock de escritura. Igual con un `COMMIT` que falla por `SQLITE_BUSY`: libsql
devuelve la conexión al pool con la transacción abierta y el archivo queda bloqueado hasta que el proceso termina.
Upstream: [tursodatabase/libsql-client-ts#352](https://github.com/tursodatabase/libsql-client-ts/issues/352) y
[#361](https://github.com/tursodatabase/libsql-client-ts/issues/361) (abiertas). Además el driver nativo es
**síncrono**: el busy handler bloquea el event loop, así que un poseedor del lock en el mismo proceso nunca puede
liberarlo mientras otro espera. Turso en producción (HTTP/WS) no pasa por este código.

Reproducción mínima (también en `tests/integration/local-write-cross-process.test.ts`):
```js
const blocker = createClient({ url }), victim = createClient({ url, timeout: 0 });
const held = await blocker.transaction("write");
await held.execute("UPDATE settings SET version = version + 1");
await victim.transaction("write");            // rechaza: SQLITE_BUSY
await held.commit();                          // el lock ya está libre
const tx = await victim.transaction("write"); // BEGIN funciona…
await tx.execute("INSERT INTO categories (name, slug) VALUES ('x','x')");
await tx.commit();                            // …pero falla: "SQL statements in progress"
```

**Alternativas rechazadas.**
- *Parchear `@libsql/client`* (`pnpm patch` para cerrar la conexión tras BUSY): funciona en sondas, pero cambia
  una dependencia central que hay que mantener en cada actualización; no aprobado.
- *`client.reconnect()` tras BUSY*: cierra también las conexiones de otras transacciones en curso del proceso
  (rollback y fallo de trabajo ajeno). Queda deshabilitado en el cliente local guardado.
- *Forzar GC en caliente*: no fiable (un `gc()` no bastó en las sondas) y es un hack.
- *Reintentar con `withWriteRetry`*: el reintento cae en la conexión contaminada; el COMMIT falla igual.

**Decisión: mutex asíncrono por archivo, en el proceso.**
- `src/shared/db/local-write-guard.ts` envuelve el `Client` de cada base `file:` (lo hace `createDatabase`). Hay
  **un** `AsyncMutex` FIFO por archivo, con clave canónica (ruta absoluta con `realpath`: `file:data/x.db`,
  `file:./data/x.db`, `file:///abs/data/x.db` y symlinks son la misma clave), en un registro en `globalThis`
  compartido por todos los clientes, repositorios, UoW y bundles de Next del proceso.
- Cubre **todas** las escrituras porque está en el cliente, no en la UoW: `execute` que no sea `SELECT`/`EXPLAIN`,
  `batch` (salvo modo `read`), `migrate`, `executeMultiple` y toda transacción (también las de lectura, que en modo
  rollback-journal retendrían un lock SHARED entre `await`s). Así quedan cubiertos claims de checkout, intentos de
  pago, sesiones de auth, inventario, catálogo, ajustes, seed y migrador. Las lecturas autocommit no toman el lock.
- Sin adquisición recursiva: `uow.write()` abre un ámbito (`AsyncLocalStorage`); dentro de él, escribir por `db`
  en vez de `tx`, o abrir otra UoW anidada, lanza `WriteLockReentryError` al instante en vez de bloquearse. Una
  `db.transaction()` directa fuera de una UoW no tiene esa detección y queda cubierta por un tope de espera
  (`WriteLockTimeoutError`, 30 s por defecto). El lock se libera en `commit`, `rollback` o `close`, salga bien o mal.
- **Tras cualquier `SQLITE_BUSY/LOCKED` en un cliente local** (solo puede venir de otro proceso), el cliente queda
  marcado `LocalDatabaseRestartRequiredError`: se registra el error y se rechaza toda operación posterior. No se
  reintenta sobre un cliente posiblemente contaminado: **hay que reiniciar el proceso**. `isRetryableWriteError`
  devuelve `false` para ese error y para los de reentrada y tope de espera.
- `withWriteRetry` se mantiene para el transporte remoto HTTP/WS (Turso). **No** hace recuperable el driver local.

**Límites (el mutex no resuelve todo `SQLITE_BUSY`).** Un mutex en memoria no coordina procesos distintos: otro
proceso que retenga el lock más que el busy timeout (5 s) deja el cliente local en estado de reinicio (probado).
Un **lector** en otro proceso también bloquea el COMMIT con el journal por defecto (`delete`) de libSQL; con
**WAL** ese caso desaparece (investigado en `tests/integration/reader-blocked-commit.test.ts`), pero un escritor
externo sigue causando BUSY. El modo WAL **no** se adopta en esta fase: es una decisión aparte.

**Aislamiento de bases locales (obligatorio).**
- Dos sesiones de trabajo en paralelo (p. ej. dos sesiones de agente) **nunca** escriben a la vez sobre el mismo
  archivo SQLite: cada una usa su propio `TURSO_DATABASE_URL` (`file:data/<sesion>.db`).
- Cada proceso de pruebas usa su propio archivo temporal (ya lo hace `tests/integration/helpers/test-db.ts`); los
  e2e usan un archivo propio, distinto del de desarrollo.
- No ejecutar `pnpm db:migrate` ni `pnpm seed` mientras `pnpm dev` está abierto sobre el mismo archivo.

**Pendiente antes de la fase 4.** Verificar contra un servidor libSQL por HTTP (`sqld` local o `turso dev`) que
`withWriteRetry` y la UoW se comportan como se espera en el transporte remoto (BUSY/red antes de COMMIT
reintentado, COMMIT ambiguo verificado), y decidir allí la estrategia de concurrencia del checkout.

Resuelto en la fase 4: ver D-027.

**Pruebas.** `tests/integration/local-write-lock.test.ts` (una clave y un mutex por archivo, todas las rutas de
escritura pasan por él, N UoW y N clientes concurrentes sin BUSY ni actualizaciones perdidas, orden FIFO, sin
reentrada), `local-write-cross-process.test.ts` (lock externo breve absorbido; lock externo largo → reinicio
requerido, sin reintento; reproducción del defecto) y `reader-blocked-commit.test.ts` (lector externo: `delete`
bloquea el COMMIT, WAL no).

## D-020 · Matriz de roles y sesiones de la fase 1 (2026-12-11)
**Decisión.**
- `can(role, action)` en `src/modules/auth/domain/policy.ts` es la única fuente de permisos. El administrador
  puede todo. El cajero: acceso al POS, leer catálogo e inventario, cobrar, consultar ventas y facturas e imprimir
  facturas. **No** edita catálogo, precios, inventario, ajustes ni sitio, **no** anula facturas, **no** ve el
  panel (M6 es de administración) y **no** recupera operaciones. La matriz completa (15 acciones × 2 roles) está
  escrita a mano en `tests/unit/policy.test.ts`.
- Sesión: token opaco de 32 bytes aleatorios en la cookie `rosinelda_session` (`httpOnly`, `secure`,
  `sameSite=lax`, `path=/`); en la BD solo su SHA-256. Caducidad fija de 8 h (un turno), sin renovación
  deslizante. Logout borra la fila. Desactivar un usuario invalida sus sesiones abiertas.
- Login sin enumeración: correo desconocido, cuenta inactiva y contraseña errónea dan el mismo 401
  `INVALID_CREDENTIALS` y pagan una verificación scrypt (N=2^15, r=8, p=1), con comparación en tiempo constante.
- Mutaciones con `POST` desde otro `Origin` → 403 (`assertSameOrigin`), además de `sameSite=lax`.

**Pendiente.** Sin límite de intentos de login en esta fase; se evalúa junto con el despliegue (fase 9).
*Resuelto en la fase 9: ver D-034.*

## D-021 · Catálogo y ajustes de la fase 2 (2026-12-11)
**Decisión.**
- **Precios de demostración.** Ni el zip de marca ni los PDF del cliente traen lista de precios. Los nombres de las
  líneas salen de las carpetas de la sesión de fotos («01 copa rosinelda» … «20 late frio» y el arte «Mocaccino»);
  sabores, conos y toppings se añaden sin foto para cubrir las categorías que nombran las bases. Los precios del seed
  (`src/db/seed-catalog.ts`, 9 categorías y 37 productos) son valores de demostración en centavos; el administrador
  los cambia desde el panel y el seed nunca los sobrescribe.
- **Versión.** `products.version` sube solo si cambia precio, nombre, categoría o estado (`VERSIONED_FIELDS`, D-011);
  descripción e imagen no la mueven, así que editarlas no invalida un cobro en curso. Un PATCH que no cambia nada no
  escribe. `settings.version` sube solo si cambia la tasa.
- **Concurrencia optimista.** Editar un producto o el IVA exige `expectedVersion`; si no coincide → 409
  `PRODUCT_CHANGED` / `SETTINGS_CHANGED`. La comprobación y el `UPDATE … WHERE version = ?` van en la misma UoW.
  Dos ediciones de descripción o imagen sobre la misma versión no se detectan (no suben versión): gana la última.
- **Sin borrado físico.** No hay `DELETE` de productos ni categorías: se desactivan (`sale_items` los referencia).
  Una categoría inactiva oculta sus productos en la caja sin tocar su `active` (`isSellable`). El slug de la
  categoría no cambia al renombrarla (enlaces del sitio estables).
- **Nombres únicos sin distinguir mayúsculas** (ASCII, `lower()` de SQLite) por categoría, además del `UNIQUE` del esquema.
- **Lecturas sin caché.** Panel, caja y `GET /api/catalog/*` leen Turso en cada petición (sin `use cache`, D-003);
  tras guardar, el cliente llama a `router.refresh()`. La caja muestra ya la lista de productos vendibles con su
  precio (solo lectura; el cobro es de la fase 4) para demostrar M1 «se refleja de inmediato en el POS».
- **Permisos.** `catalog.manage` y `settings.manage` para escribir; `catalog.read` para listar vendibles;
  `?scope=all` (incluye inactivos) exige `catalog.manage`. `GET /api/settings` está abierto a todo el personal
  (la caja necesita el IVA). Las páginas de administración siguen el patrón de la fase 1 (`getPageAccess(["ADMIN"])`).
- **Imágenes de producto.** Solo se aceptan URL de nuestro `ImageStorage` (`owns(url)`; R7: nada de hosts ajenos).
  La subida se valida por la firma de bytes (JPEG, PNG, WebP; nunca SVG) y por tamaño ≤ 4 MB (el límite de cuerpo de
  Vercel Functions es 4,5 MB) y se guarda tal cual, sin recomprimir. Una foto subida y no guardada queda huérfana en
  el almacén (aceptado; limpieza fuera de alcance).

## D-022 · Selección de `ImageStorage` por entorno y respaldo `/uploads` (2026-12-11)
**Decisión.** `resolveImageStorageMode(env)` (`src/shared/images/config.ts`):
- con `BLOB_READ_WRITE_TOKEN` → `VercelBlobStorage` (público, nombre fijo, sobrescribe: el seed es repetible);
- sin token en Vercel producción (`VERCEL_ENV=production`) → `instrumentation.ts` lanza `ImageStorageConfigError`
  al arrancar. Comprobado: `next build` con ese entorno termina bien (la comprobación no corre al compilar) y
  `next start` responde 500 a toda petición;
- sin token en otro despliegue de Vercel (preview) → las subidas fallan con ese mismo error (el disco es de solo
  lectura), el resto funciona;
- fuera de Vercel → `LocalDevStorage` en `public/uploads/` (ignorado). `pnpm seed` contra una base remota exige el
  token; Playwright fija `BLOB_READ_WRITE_TOKEN=""` y `e2e-db` usa `LocalDevStorage` para que las pruebas nunca
  escriban en un almacén real.

**Respaldo `/uploads`.** Comprobado: `next start` solo sirve los archivos de `public/` que existían **al arrancar**;
una foto subida después devolvía 404 hasta reiniciar. `src/app/uploads/[...path]/route.ts` lee de
`public/uploads/` cuando el modo es `local-dev` (si no, 404), con nombres saneados y solo extensiones de imagen. Es
público como las imágenes que sirve y está fuera de `src/app/api` porque es contenido estático, no una API: por eso
no lo recorre la meta-prueba de guardias ni amplía su lista blanca. En `next dev` y con Blob no interviene.

**Actualización (fase 3).** La meta-prueba `route-guards.test.ts` recorre ahora **todas** las `route.ts` de `src/app`,
no solo `/api`, para que una futura ruta pública no pueda colarse sin guardia. `uploads/[...path]/route.ts` entra en
su lista blanca con esta justificación (público como el sitio, solo en modo `local-dev`, 404 en otro caso).

## D-023 · `sharp` como dependencia de desarrollo (2026-12-11)
`scripts/prepare-images.ts` usa `sharp` **0.35.6** (fijada sin caret), publicada el 2026-11-28 (`pnpm view sharp
time`): supera la ventana de antigüedad mínima de 24 h (D-016) y es la misma versión que ya instala Next como
dependencia opcional, así que el lockfile no añade binarios nuevos. Solo `devDependencies`: la app no transforma
imágenes en tiempo de ejecución. **Actualización (fase 8, D-032):** pasa a `dependencies` porque las subidas se decodifican
en el servidor. El script necesita el comando `unzip` del sistema; extrae solo las entradas
elegidas a un directorio temporal del sistema (fuera del repositorio) y lo borra al terminar.

## D-024 · Inventario y recetas de la fase 3 (2026-12-11)
**Decisión.**
- **Cantidades de demostración.** El material del cliente no trae existencias, mínimos ni porciones. Los 32 insumos,
  su stock inicial, su mínimo y las recetas de los 37 productos (`src/db/seed-inventory.ts`) son valores inventados en
  unidades base enteras (bola = 80 g; vasos, copas y conos por unidad). «Canasta de waffle» arranca bajo su mínimo
  (12 ≤ 15) a propósito, para que el panel muestre una alerta desde el primer arranque.
- **Seed idempotente.** Insumos por nombre (`ON CONFLICT DO NOTHING`); solo los nuevos reciben stock, como un
  movimiento `INITIAL` registrado por el `InventoryLedger` en la misma transacción del seed. Las recetas se siembran
  solo en productos **sin ninguna** línea de receta; si el producto ya existía, su `version` sube (cambio de receta,
  D-011). Consecuencia aceptada: un producto cuya receta se vació a propósito en el panel recibe la de demostración
  si se vuelve a ejecutar el seed.
- **`supplies.version`** (migración `0002`, escrita a mano). drizzle-kit generó una reconstrucción de la tabla que
  copiaba `version` desde la tabla vieja (que no la tiene) y confiaba en `PRAGMA foreign_keys=OFF`, que no tiene efecto
  dentro de la transacción del migrador. Se sustituyó por `ALTER TABLE … ADD COLUMN … CHECK(version >= 1)`, que
  conserva filas, FK e índices; el snapshot de Drizzle sí es el generado. `migrations.test.ts` aplica `0002` sobre una
  base con datos de las fases 1–2. `version` sube con nombre, mínimo o estado; editar exige `expectedVersion`
  (409 `SUPPLY_CHANGED`).
- **Ingresos con posición del ledger.** El token de concurrencia del stock es `last_movement_seq`: el formulario envía
  la posición que leyó (`expectedSeq`) y el `UPDATE` del ledger la exige (`WHERE last_movement_seq = ?`). Otro ingreso
  o una venta intermedia, o un doble envío, dan 409 `STOCK_CHANGED` sin escribir nada. Motivo obligatorio (3–200
  caracteres) aunque el esquema solo lo exige en `ADJUST`.
- **Unidad fija.** La unidad (`g`, `ml`, `unit`) se elige al crear y no se edita: cambiarla reinterpretaría el stock y
  el historial. Cantidades siempre enteras; las fracciones (2,5 g) se rechazan, no se redondean.
- **Stock bajo** = insumo **activo** con `stock_qty <= min_stock` (con mínimo 0, solo el stock 0 alerta). Un insumo
  inactivo no alerta. Orden: menor cobertura (`stock/mínimo`) primero.
- **Recetas.** `PUT /api/inventory/recipes/:productId` reemplaza la receta completa con la `version` del producto y la
  sube (misma versión que usa el catálogo, así una edición de catálogo con la versión vieja da 409). Receta idéntica →
  sin escritura. Receta vacía permitida (el producto no descuenta insumos). Insumos inexistentes o inactivos → 422.
  Máximo 20 líneas, sin insumos repetidos. `recipe_items` es configuración, no historia: reemplazar sus filas no pierde
  nada (la anulación devolverá lo registrado en cada `SALE_OUT`, T11).
- **Descuento por receta sin conectar a ventas.** `consumeRecipe()` (`inventory/application/consume-recipe.ts`)
  explota la receta (`StockService` puro), rechaza con `InsufficientStockError` (409 `INSUFFICIENT_STOCK`, con todos
  los faltantes) y aplica un `SALE_OUT` por insumo con la guarda `stock_qty >= ?`. Corre dentro de la UoW del llamador:
  un faltante en un ítem posterior revierte los anteriores. La fase 4 la llamará desde el checkout.
- **Permisos (D-020).** Escribir inventario y recetas exige `inventory.manage` (solo administración); `inventory.read`
  (lectura de insumos, historial, alertas y recetas por la API) sigue abierto al cajero. Las pantallas `/admin/inventario`
  y `/admin/catalogo/:id/receta` son de administración (cajero: «Acceso denegado»).
- **Fuera de alcance.** Ajustes manuales (`ADJUST`) y sugerencias de reposición (anexo opcional) quedan para después
  del proyecto base.

## D-025 · Errores de control de Next en `handleRoute` y `io()` antes de la sesión (2026-12-11)
**Contexto.** (1) Durante `next build`, Next intenta prerenderizar los `GET`; en `/api/auth/session`, `cookies()`
devuelve una promesa que se rechaza con `HANGING_PROMISE_REJECTION` al abandonar el prerender, y `handleRoute` la
capturaba y la registraba como «[route] unexpected error». (2) Con `next start`, las páginas de personal registraban
«Next.js encountered the unstable value `Date.now()` while prerendering»: `resolveSession` compara la caducidad con el
reloj durante el prerender en tiempo de ejecución.

**Decisión.** (1) `handleRoute` llama a `unstable_rethrow(error)` (guía `unstable_rethrow` de la documentación
incluida de Next 16.5) en lugar de la comprobación propia de `digest`: devuelve a Next `redirect`/`notFound`, los
abandonos dinámicos y el rechazo de `cookies()`/`headers()` al prerenderizar, así la ruta queda dinámica (ƒ) sin
ruido en el log. `export const dynamic` no se admite con Cache Components. (2) El DAL ejecuta `await io()` (de
`next/cache`) antes de resolver la sesión: durante una petición resuelve al instante; al prerenderizar suspende.
Comprobado: el log de `pnpm build` y el del servidor e2e tienen 0 apariciones de «unexpected error»,
`HANGING_PROMISE` y «unstable value».

## D-026 · WAL en bases locales `file:` (2026-12-11)
**Contexto.** D-019 dejó documentado (`reader-blocked-commit.test.ts`) que con el journal por defecto de libSQL
(`delete`) un **lector** en otro proceso bloquea nuestro `COMMIT` y deja el cliente local en «requiere reinicio», y
que con WAL ese caso desaparece; el cambio quedó como decisión aparte.

**Decisión.** `createDatabase` aplica `PRAGMA journal_mode = WAL` a toda base local `file:` (no a `:memory:` ni a las
remotas, que no tienen cliente guardado). Se ejecuta una vez por cliente, **bajo el mutex del archivo**, antes de su
primera operación (`init` de `guardLocalClient`); si falla se reintenta en la siguiente operación. Dentro de un ámbito
de escritura que ya tiene el lock del archivo se pospone, porque esperar el lock ahí sería un interbloqueo (el modo
es del archivo y normalmente otro cliente ya lo fijó). El mutex de D-019, la regla de reinicio tras `SQLITE_BUSY` y el
aislamiento de bases por sesión **no cambian**: un escritor externo sigue causando BUSY.

**Pruebas.** `journal-mode.test.ts`: una base `file:` queda en `wal` desde su primera operación y el modo persiste
para otros clientes; `:memory:` sigue en `memory`; `journalMode: "delete"` conserva el journal por defecto; la
inicialización de un segundo cliente dentro de la UoW de otro no se bloquea. `reader-blocked-commit.test.ts` se
conserva tal cual como documentación (crea sus clientes con `journalMode: "delete"`). `local-write-lock.test.ts`
inicializa su segundo cliente antes de contar adquisiciones del mutex (la inicialización WAL es una adquisición
única); sus aserciones no cambian. `.gitignore` cubre `*.db-wal`, `*.db-shm` y, en general, `*-wal` y `*-shm`.

## D-027 · Concurrencia del checkout (2026-12-11)
**Decisión.** El checkout sigue ARCHITECTURE §5–§8 sin cambios de diseño:
- **Una sola transacción `BEGIN IMMEDIATE`** (`uow.write`, D-008) para venta, ítems, ledger, factura, intento
  `APPROVED` y operación `COMPLETED`; fuera de ella solo el reclamo, la cotización, el intento `PENDING` y la decisión
  simulada.
- **Idempotencia (T6)** con `checkout_operations`: clave única, hash SHA-256 de `checkout:v1|` + JSON canónico de la
  petición normalizada, estado explícito, resultado terminal persistido y replay sin re-ejecución; clave reutilizada
  con otro cuerpo → 422 `IDEMPOTENCY_KEY_REUSED`.
- **Lease contra el reloj de la BD** (`unixepoch('subsec')`), `LEASE_MS = 60 s` (D-010).
- **Fencing por `generation` (T5, T7)** en toda escritura sobre la operación, incluido el `INSERT … SELECT` del
  intento `PENDING` y el primer `UPDATE` de la transacción; sin propiedad → `LeaseLostError`, que no escribe nada.
- **Recuperación (T8)** de operaciones `PROCESSING` con lease vencido: toma de control con `generation + 1` y cierre
  como `FAILED/INTERRUPTED`; intentos `PENDING` de generaciones anteriores → `CHECKOUT_FAILED/INTERRUPTED`. Nunca se
  re-ejecuta.
- **`withWriteRetry`** solo ante BUSY/LOCKED o red **antes** del `COMMIT`; nunca ante errores de negocio, de
  restricción, de lease (`LeaseLostError`) ni de filas afectadas (`UnexpectedRowCountError`, `shared/db/guards.ts`,
  añadidos a `isRetryableWriteError`). `COMMIT` ambiguo → `verifyCommitted` busca la venta por
  `checkout_operation_id`; si no está, el error sube sin reintento.

**Lo observado (sondas `tests/integration/helpers/remote-probes.ts`).**
- `turso dev` local (CLI v1.0.34, `sqld 0.24.32`), `tests/integration/turso-dev.test.ts`, 6/6: reintento ante un
  error de lock lanzado antes del `COMMIT` (el primer intento se revierte en el servidor) y ante un fallo de red que
  impide que llegue el `BEGIN`; sin reintento ante negocio, restricción, lease y `rowsAffected` (nada escrito);
  `COMMIT` ambiguo que sí confirmó → la verificación lo encuentra y el cuerpo no se repite; `COMMIT` que nunca llegó →
  `CommitAmbiguousError` tras una única verificación, sin reintento a ciegas.
- Red real contra `larosinelda-dev` (`pnpm test:turso-dev`, `.env.turso-dev` cargado por `node --env-file-if-exists`,
  nunca impreso), `tests/remote/turso-dev-network.test.ts`, 5/5 con las mismas sondas sobre una tabla `_probe_<hex>`
  creada y borrada (comprobado después: 0 tablas `_probe_`; la base sigue sin migrar ni sembrar).
- **Contención en remoto ≠ local.** Por HTTP, `BEGIN IMMEDIATE` viaja en el mismo lote que la primera sentencia y
  sqld **no devuelve `SQLITE_BUSY`** a un segundo escritor: lo hace esperar. Una transacción lenta sola confirma
  (6 s). Pero si otro escritor espera, sqld **corta la transacción que tiene el lock a los ~5 s**
  (`TRANSACTION_TIMEOUT`), el que esperaba confirma y el `COMMIT` del cortado llega como `CommitAmbiguousError` (sin
  escritura; sonda dedicada en `turso-dev.test.ts`). Consecuencia: la transacción del checkout debe ser corta (sin E/S
  externa ni esperas dentro; pedido acotado a 30 líneas) y un `COMMIT` ambiguo se resuelve siempre verificando la
  venta. En local `file:` la contención la absorbe el mutex de D-019 (WAL, D-026) y un BUSY de otro proceso deja el
  cliente en «requiere reinicio», sin reintento.

**Pruebas del checkout.** `tests/integration/checkout.test.ts` (fencing, lease vencido, recuperación, rollback con
fallo inyectado, idempotencia y concurrencia en local).


## D-028 · Detalles del checkout y del POS (2026-12-11)
- **Descuento por pedido** (ARCHITECTURE §7), no por línea. Se reparte en las líneas por el método del resto mayor
  (empates para la línea anterior). Así cada `sale_items` cumple `line_discount ≤ line_subtotal` y la suma de las
  líneas es la venta. El IVA se calcula una sola vez sobre `subtotal − descuento`, redondeado half-up.
- **Códigos que la arquitectura no nombraba:**
  - `PRODUCT_UNAVAILABLE` (409): el producto no existe o está inactivo al cotizar.
  - `DISCOUNT_EXCEEDS_SUBTOTAL` (422).
  - `LINE_QUANTITY_EXCEEDED` (422): la cantidad fusionada pasa de 99.
  - `DB_ERROR` y `TIME_BUDGET_EXCEEDED` responden **503**.

  Todos, salvo los de validación, quedan como resultado terminal de la operación y se repiten con la misma clave.
- **Validación del efectivo:** el DTO exige que el efectivo cubra el `expectedTotalCents`. Si el precio cambió, la
  respuesta es `PRICE_CHANGED`; nunca una venta con efectivo insuficiente.
- **Recuperación (T8):** se dispara al reenviar la misma clave con el lease vencido, y está en
  `CheckoutService.recover()`. La pantalla de admin «Cerrar como interrumpida» queda para la fase del panel.
- **Reintentos del POS:** con la misma clave y el mismo cuerpo, hasta 5 envíos, ante error de red, 409
  `IN_PROGRESS` (respetando `Retry-After`) o un 5xx que no sea terminal. Cualquier cambio del carrito o del pago, o un
  resultado terminal, genera una clave nueva en el siguiente toque.
- **Componente sin uso:** `src/components/catalog/sellable-products.tsx` (fase 2) quedó sin uso al llegar el POS. No
  se borra sin el OK del participante.

## D-029 · Facturación y anulación de la fase 5 (2026-12-11)
**Decisión.**
- **Permisos.** La matriz de D-020 coincide con ARCHITECTURE §10: solo el administrador tiene `invoices.void`; el
  cajero tiene `invoices.read` e `invoices.print`. La ruta de anulación usa `requirePermission("invoices.void")`,
  equivalente a `requireRole(['ADMIN'])` con la matriz actual, así que no hay conflicto que resolver.
- **Rutas de pantalla.** El prompt de la fase hablaba de `/admin/invoices`; se usan rutas en español como el resto del
  panel (`/admin/catalogo`, `/admin/inventario`): `/admin/facturas[/:id]` (solo administrador, con el formulario de
  anulación) y `/pos/facturas[/:id]` (cajero y administrador; el formulario solo aparece con `invoices.void`). El cajero
  no tiene `admin.access`, por eso su consulta vive bajo la caja. Ambas comparten los componentes de
  `src/components/billing/`. Lectura por API: `GET /api/invoices` y `GET /api/invoices/:id` (`invoices.read`).
- **Anulación (`POST /api/invoices/:id/void`, `maxDuration = 30` sin cambios, D-010).** Un único `uow.write()`:
  leer factura y venta → ya `VOIDED` → 409 `INVOICE_ALREADY_VOIDED` sin escribir → `assertTransition` de factura y venta
  → `UPDATE invoices … WHERE status='ISSUED'` (0 filas → el mismo 409) → `UPDATE sales … WHERE status='COMPLETED'`
  (`expectOneRow`) → un `InventoryLedger.reverse()` por cada `SALE_OUT` de la venta, en orden de id. `reverse()` lee el
  `SALE_OUT` dentro de la transacción y escribe un `VOID_RETURN` con su misma cantidad, insumo, venta e ítem y
  `reverses_movement_id` (único); la receta actual no se consulta (T11). Motivo del movimiento: «Anulación de la factura
  N», con el administrador como usuario. El intento de pago no se toca: sigue `APPROVED`. La transacción no contiene
  E/S externa ni esperas (D-027). Ante un `COMMIT` ambiguo se relee la factura: si está `VOIDED` con el mismo motivo se
  devuelve el resultado; si no, el error sube sin reintento.
- **Concurrencia.** Dos anulaciones simultáneas: en local las serializa el mutex de D-019 y en Turso el bloqueo de
  `BEGIN IMMEDIATE` (D-027); la segunda lee `VOIDED` y responde 409. La guarda SQL por estado se mantiene como juez.
- **Motivo.** Obligatorio, normalizado con `normalizeName` (NFC, recorte, espacios colapsados) y validado con Zod
  estricto: 10–300 caracteres tras normalizar. Campos ajenos → 422.
- **Textos (T13).** «Factura anulada. Los insumos de la venta volvieron al inventario. El pago fue simulado: no hubo
  cobro, así que no hay dinero que devolver.» Nunca «reembolso» ni «reverso».
- **Numeración (M4).** Anular no toca `invoice_sequence` ni el número: queda impreso en la factura anulada y nunca se
  reutiliza.
- **Consulta.** 20 facturas por página, de la más reciente a la más antigua por `sequence_value` (no por reloj). Filtros:
  fechas como días de Ecuador (`America/Guayaquil`, UTC−5 fijo, sin horario de verano) con ambos extremos incluidos;
  estado; forma de pago; número completo o su parte final con o sin ceros (`42` = `001-001-000000042`). Filtros
  inválidos → 422 en la API y aviso en la pantalla. Todo se lee de los snapshots de factura, `sale_items` e intento.
- **Impresión.** Los documentos no fijan formato: se usa **ticket de 80 mm** (`@page { size: 80mm auto }`), propio de
  una caja de heladería, con CSS `@media print` y sin librería de PDF. En papel solo queda el ticket (cabecera y
  columna de acciones con `print:hidden`), en negro sobre blanco y con el logo en escala de grises (D-018). La factura
  dice «Factura interna · sin validez tributaria» (R7: sin SRI).
- **POS.** Tras una venta, «Ver e imprimir factura» lleva a `/pos/facturas/:id` (el checkout ya devolvía el id).
- **Sin migraciones.** El esquema de la fase 1 ya tenía los campos de anulación y sus `CHECK`.
- **Pruebas.** `assertLedgerConsistent` ahora también comprueba que cada `VOID_RETURN` refleja a su `SALE_OUT` de una venta
  `VOIDED` y que las ventas anuladas quedan revertidas por completo (TEST_PLAN §16 ya lo pedía).

## D-030 · Panel (M6) y cierre de cobros interrumpidos de la fase 6 (2026-12-11)
**Decisión.**
- **Módulo `dashboard`** (ARCHITECTURE §1): dominio puro (`metrics.ts`: día de Ecuador de un instante, ventana del día,
  las tres formas de pago en orden fijo), puerto `DashboardRepository`, `DashboardService` y `DrizzleDashboardRepository`.
  Solo lee; la única escritura es el cierre, que delega en `CheckoutService.recover()`.
- **Qué cuenta (M6).** Solo ventas `COMPLETED` cuyo `sales.created_at` cae en el día de Ecuador elegido (UTC−5 fijo,
  ventana semiabierta `[00:00, 24:00)`, como los filtros de D-029). Las anuladas quedan fuera de todos los totales y se
  muestran aparte («Anuladas (fuera del total)»); los intentos `REJECTED` y `CHECKOUT_FAILED` no tienen venta, así que no
  pueden entrar. Una venta anulada otro día deja de contar en su día de venta: el panel describe el estado actual.
- **Fórmulas, todas en SQL y en centavos enteros** (sin traer filas a JS):
  - ventas del día: `count(*)` y `sum(total_cents)` de las `COMPLETED` (IVA incluido) + `count(*)` de las `VOIDED`;
  - total por forma de pago: `sales` `COMPLETED` `JOIN payment_attempts ON sale_id = sales.id AND status = 'APPROVED'`
    agrupado por método (ARCHITECTURE §8). `payment_attempts.sale_id` es único y solo existe en `APPROVED`, así que cada
    venta suma una sola vez y la suma de los métodos es el total del día; los métodos sin ventas se muestran en 0;
  - *precisión (fase 7):* el total del día y los dos top filtran solo `sales.status = 'COMPLETED'`, sin unir los intentos de
    pago; descansan en el invariante «toda venta `COMPLETED` tiene exactamente un intento `APPROVED`, creado en la misma
    transacción» (ARCHITECTURE §5, paso 7). Si ese invariante se rompiera, el total del día y la suma por métodos dejarían
    de coincidir;
  - más vendidos: top 5 por unidades y top 5 por importe desde los snapshots de `sale_items` de ventas `COMPLETED`.
    **Importe = `sum(line_total_cents)`**: la línea con el descuento del pedido ya repartido (D-028) y **sin IVA**, porque
    el IVA se calcula sobre la venta y no por producto. Empates: unidades → importe → `product_id` ascendente (y al revés
    para el top por importe), así el orden es determinista. El nombre y la categoría salen del snapshot más reciente del
    día (un producto renombrado a media jornada es una sola fila).
- **Índices.** No hace falta migración: `sales_status_created_idx (status, created_at)` sirve el filtro del día, los
  `UNIQUE`/índices de `sale_items.sale_id` y `payment_attempts.sale_id` sirven las uniones, y
  `checkout_operations_state_lease_idx (state, lease_expires_at_ms)` la lista de vencidas.
- **«Hoy»** se toma del reloj de la BD (`unixepoch('subsec')`), el mismo que fecha las ventas; así la página no lee
  `Date.now()` durante el prerender (D-025). Selector de día: formulario GET `?day=AAAA-MM-DD` validado con Zod (fecha
  inexistente → aviso en la pantalla y 422 en la API), con enlace «Hoy». `GET /api/dashboard?day=` (`dashboard.read`).
- **Stock bajo.** Se reutiliza `InventoryService.lowStock()` y `<LowStockAlert/>` de la fase 3 sin cambios.
- **Cierre de cobros interrumpidos (T8, pendiente de D-028).** El panel lista hasta 50 operaciones `PROCESSING` con
  `lease_expires_at_ms < ahora` (reloj de la BD, misma condición que la toma de control de §6), con cajero, hora y su
  último intento. «Cerrar como interrumpida» pide una segunda pulsación de confirmación y llama a
  `POST /api/sales/operations/:id/interrupt` (`requirePermission("operations.recover")`, solo administrador; ya estaba en
  la matriz de D-020). `DashboardService.closeInterrupted()` lee la operación (no existe → 404; ya terminal → 409
  `OPERATION_ALREADY_CLOSED`) y llama a `recover()`: toma de control con `generation + 1`, intentos `PENDING` de
  generaciones anteriores → `CHECKOUT_FAILED/INTERRUPTED`, operación → `FAILED` 409 `INTERRUPTED`, sin re-ejecutar. Si
  `recover()` responde `IN_PROGRESS` (lease vigente) → 409 `LEASE_ACTIVE` sin escribir. Si otra petición terminó la
  operación entre la lectura y la toma de control, se informa 409 `OPERATION_ALREADY_CLOSED`, nunca un éxito falso.
  *Precisión (fase 7), corrige la frase anterior:* si dos administradores cierran la misma operación a la vez, **los dos
  reciben éxito** (200 `FAILED/INTERRUPTED`): ambos la leen `PROCESSING`, uno gana la toma de control y el otro recibe de
  `recover()` el `INTERRUPTED` ya escrito (replay del resultado terminal, o el resultado actual tras perder la toma de
  control). Es idempotente y no ejecuta nada dos veces (una sola `generation + 1`, un solo cierre), pero el segundo éxito no
  corresponde a una escritura suya. El 409 `OPERATION_ALREADY_CLOSED` solo aparece cuando la operación terminó de otra forma
  (por ejemplo `COMPLETED`) o ya era terminal al leerla. No se cambia el código.
  Texto (T13): «No se registró ninguna venta ni se realizó ningún cobro».
- **Desviaciones.** La ruta se llama `/api/sales/operations/:id/interrupt` (los documentos no la nombraban). El panel
  conserva debajo la tarjeta de sesión y permisos de la fase 1. Los gráficos por hora y por sabor del anexo quedan para la
  fase 10.
- **Borrado.** `src/components/catalog/sellable-products.tsx` (sin uso desde la fase 4, D-028) se borró con el OK del
  participante, en un commit propio.

## D-031 · Sitio promocional (M8), datos públicos del local y SEO siempre noindex (2026-12-12)
**Decisión.**
- **Página pública `/`, sin login.** Presentación, promociones vigentes, carta y contacto, leídos de la BD en cada visita
  (`await connection()` dentro de `<Suspense>`; sin caché, igual que la caja): `shop_info`, productos activos de
  categorías activas (la misma lista de la caja, `CatalogService.listProducts("sellable")`) y promociones activas cuya
  ventana contiene el reloj de la BD. Ningún dato comercial vive en el código. Lo que está en `null` no se muestra: sin
  WhatsApp, correo, Instagram ni TikTok la página no deja huecos, y sin promociones la sección no existe. Pie fijo:
  «Sitio de demostración (VibeThon 2026). Precios ilustrativos» (los precios siguen siendo de demostración, D-021).
- **Módulos `site` y `promotions`** (ARCHITECTURE §1): `SiteService` (información del local con `updated_at` como token de
  concurrencia → 409 `SHOP_INFO_CHANGED`; modelo de lectura de la página) y `PromotionsService` (crear, editar,
  activar/desactivar; sin borrado; 409 `PROMOTION_CHANGED`). El token sube con `MAX(ahora, updated_at + 1)`, así dos
  guardados en el mismo milisegundo no comparten valor. Rutas `GET/PUT /api/site/shop-info`, `POST /api/site/images`,
  `GET/POST /api/promotions`, `GET/PATCH /api/promotions/:id`, todas con `site.manage` (solo administrador, ya en la matriz
  de D-020): el cajero recibe 403 sin escribir y «Acceso denegado» en `/admin/sitio` y `/admin/promociones`. Fechas de
  promoción como días de Ecuador con ambos extremos incluidos (fin = último milisegundo del día). Las imágenes se suben por
  `ImageStorage` a `site/uploads/` y solo se aceptan URL propias (R6, R7); la subida comparte `storeUploadedImage()` con el
  catálogo.
- **Migración `0003_shop_info_city`.** `shop_info.city TEXT` (nullable, `ALTER TABLE … ADD COLUMN`, generada por drizzle-kit
  y probada sobre una fila existente). La ciudad va aparte de la dirección para el `addressLocality` del JSON-LD y para
  mostrar la ciudad cuando no hay dirección.
- **Datos sembrados en `shop_info` (solo públicos; nada inventado).** Editables en `/admin/sitio`; el seed no los pisa si
  la fila ya existe.

  | Campo | Valor | Fuente |
  |-------|-------|--------|
  | Nombre | La Rosinelda | Google Business y el logo del cliente |
  | Presentación | «Heladería, cafetería y frutería en Ibarra desde 1988» | página de Facebook del local |
  | Dirección | Bartolomé García 345 y Av. Teodoro Gómez, Ibarra | Visit Ibarra y Tripadvisor (coinciden) |
  | Ciudad | Ibarra | Google Business (y la dirección) |
  | Teléfono | (06) 264-0108 | Visit Ibarra y Tripadvisor (coinciden) |
  | Facebook | https://www.facebook.com/rosineldaec/ | página oficial del local |
  | Horario | «Cierra a las 19:00» | cierre: Google Business (fuente que manda) |

  Del horario solo se siembra el cierre confirmado. La apertura (09:00) y los días («todos los días») vienen de Tripadvisor,
  **no están confirmados y no se publican**; el administrador los completa en `/admin/sitio` cuando los confirme el local.

  WhatsApp, correo, Instagram, TikTok, coordenadas y «Sobre el local»: `null`. No se siembran promociones: no hay ninguna
  real que publicar. Productos, precios, ventas, clientes y pagos siguen siendo simulados (bases, D-021).
- **SEO: noindex siempre, sin interruptor.** La heladería no ha autorizado la indexación, así que no hay variable que la
  active (se descartó `SITE_INDEXING`). Tres capas con una sola fuente (`src/shared/seo.ts`):
  - `metadata.robots` = `noindex, nofollow` (también `googleBot`) en el layout raíz, repetido en `/admin`, `/pos` y
    `/login` para que esas áreas sigan fuera aunque la política raíz cambie algún día;
  - encabezado `X-Robots-Tag: noindex, nofollow` en todas las rutas (`next.config.ts` `headers()`), que cubre lo que no es
    HTML (JSON de la API, imágenes, robots.txt);
  - `robots.txt` **no** bloquea las páginas públicas: si el rastreador no pudiera entrar, no vería el noindex y la URL podría
    indexarse igual por enlaces externos. `Disallow` solo en `/admin`, `/pos`, `/login` y `/api`.
  - **Sin sitemap**: no existe `app/sitemap.ts` (`/sitemap.xml` da 404) ni línea `Sitemap:` en robots.txt. Un sitemap,
    aunque vacío, solo serviría para pedir rastreo, y aquí no se quiere indexar nada.
- **metadataBase** = `NEXT_PUBLIC_SITE_URL`; si falta, `https://` + `VERCEL_PROJECT_PRODUCTION_URL` (el dominio
  `*.vercel.app` del concurso que Vercel inyecta en el build y en ejecución; no hay dominio propio); en local,
  `http://localhost:3000`. Un valor mal formado hace fallar el build en vez de publicar URL rotas. Se usa para
  `alternates.canonical` (`/`), Open Graph y Twitter Card (`summary_large_image`) y el JSON-LD. `lang="es-EC"` y
  `og:locale` `es_EC`.
- **`opengraph-image.tsx`**: 1200 × 630 con el logo oficial, Open Sans y la paleta (D-018), generado desde archivos del
  repositorio, sin BD. Open Sans (OFL) se versiona como dos `.woff` latinos (400 y 800, 34 KB) con su licencia en
  `assets/fonts/`, porque `next/og` necesita los bytes de la fuente y `next/font` no los expone; Myriad Pro sigue sin
  publicarse.
- **JSON-LD `IceCreamShop`** en la página, solo con los campos que existen: `name`, `url` y, si no son `null`,
  `description` (sobre el local o la presentación), `image` (absoluta), `telephone`, `email`, `address` (`PostalAddress` con
  `streetAddress`/`addressLocality`) y `sameAs` (redes). Se omite `openingHours`: el panel guarda texto libre, no la sintaxis
  de schema.org, y traducirlo sería inventar. Sin país ni coordenadas (no están en `shop_info`). El JSON se serializa con `<`
  escapado.
- **Material de los zips (autorizado por el participante en la fase 7).** Los originales siguen fuera del repositorio
  (`*.zip`, `assets-source/` ignorados; comprobado con `git check-ignore`). Solo entran derivados de `pnpm prepare-images`
  (sharp, D-023):
  - portada del sitio = los círculos de productos de la portada del cliente (`Links/PRODUCTOS-03.png`, con transparencia)
    → `assets/images/sites/productos/principal-{1600,480}.webp` (80 KB), sembrada en `shop_info.hero_image_url` por
    `ImageStorage`;
  - las frutas sueltas de la misma composición (`Links/FRUTAS ALTA-03.png`) → `public/brand/decor/frutas.webp` (23 KB),
    decoración de la plantilla dibujada sobre la portada (`alt=""`, `aria-hidden`);
  - logo de la foto de perfil (`Copia de foto perfil y portada …copia 3.jpg`) → `src/app/icon.png` (192 px) y
    `apple-icon.png` (180 px), 19 KB en PNG con paleta (los navegadores no aceptan todos un favicon WebP).
  - Peso total de los derivados nuevos: **122 KB** (más 34 KB de fuentes para la imagen OG).
  - **No se usa** el banner de portada terminado (`Copia de foto portada …v2.0-07.jpg`): su franja rosa está fuera de la
    paleta oficial (D-018) y su rótulo duplica el título de la página; la portada se recompone con sus capas. Su derivado de
    la fase 2 (`assets/images/sites/portada/*`, 89 KB) se borra. Tampoco la variante rosa del perfil, ni las frutas
    desenfocadas (duplican las nítidas).
  - **Artes fotográficos**: se mantienen los 6 ya seleccionados (Mocaccino es foto de producto). Los otros 15 son pósteres
    con título y la cinta «100 % natural» rosa; en la carta compiten con las fotos limpias y no hay en la BD un lugar para una
    galería sin inventar contenido. Quedan disponibles para subirlos como imagen de una promoción desde el panel.
  - **Vídeos: no se usan.** Pesan 11–20 MB cada uno (los montajes completos 211 y 336 MB). Aun comprimido y corto (≈ 1 MB
    por clip a 720p sin audio) un vídeo duplicaría el peso de una página que es sobre todo una carta consultada desde el
    celular, y muestra los mismos productos que ya enseñan las fotos. Se prefieren las fotos; si el pitch necesita vídeo, se
    graba sobre producción.
  - El seed de fotos del catálogo no cambia: todas las líneas con foto ya la tenían; sabores, conos y toppings no tienen
    material en los zips y siguen con el placeholder de marca.
- **Diseño.** Identidad de D-018: solo los 7 HEX y Open Sans; precio en marrón sobre amarillo, promociones sobre celeste
  con texto marrón, botones rojos con texto blanco (AA, `brand-usage.test.ts` recorre también los componentes nuevos).
  Responsive verificado en escritorio y Pixel 7 sin desplazamiento horizontal (e2e).
- **Riesgos conocidos de imágenes** (se tratan en la fase 8, endurecimiento y pruebas; esta fase no los implementa; ver
  D-032: `owns()` y la decodificación quedan resueltos, los huérfanos siguen en la fase 10):
  - no se borra nada de Blob: quedan objetos huérfanos al abandonar el formulario después de subir, si falla el guardado,
    al reemplazar una imagen y al quitarla. Es el mismo patrón del catálogo desde la fase 2;
  - mitigación futura (fase 13): un script de limpieza con *dry-run* por defecto que liste `site/uploads/` y
    `catalog/uploads/` (nunca `brand/fonts/`, la fuente de D-018, que ninguna tabla referencia; D-035), reste las URL referenciadas en `products`, `shop_info` y `promotions`, y borre solo los objetos no
    referenciados con más de 24 h de antigüedad;
  - `VercelBlobStorage.owns()` acepta cualquier `*.public.blob.vercel-storage.com`, no solo el almacén propio;
  - la validación comprueba la firma y el límite de 4 MB, pero no decodifica: no detecta archivos corruptos ni dimensiones
    excesivas.
- **Borrados.** `src/app/sitemap.ts` (creado y retirado dentro de la fase al cambiar la política); `src/app/favicon.ico`
  (el ícono por defecto de create-next-app, sustituido por `icon.png`/`apple-icon.png` del logo);
  `assets/images/sites/portada/principal-{1600,480}.webp` (ver arriba).
- **Desviaciones.** El pedido mencionaba un interruptor `SITE_INDEXING` y un sitemap condicional; la instrucción posterior
  del participante los retiró. La micro-interacción del Vibe Pack queda para la fase 8.

## D-032 · Vibe Pack, pulido y endurecimiento de imágenes de la fase 8 (2026-12-12)
**Micro-interacción (R11), elegida por el participante.** Dos piezas en `src/components/brand/interaction/`, con los
tokens de D-018 y sin colores nuevos:
- **Menú lateral animado** (`nav-drawer.tsx`): en celular (< 640 px) la navegación del sitio público y de `/admin` y `/pos`
  pasa a un panel que entra deslizándose desde la derecha sobre un velo marrón translúcido. Se construye sobre `Dialog` de
  `radix-ui` (ya instalado con shadcn): foco atrapado mientras está abierto y devuelto al botón al cerrar, Esc y la
  pulsación fuera lo cierran, el botón expone `aria-expanded` y `aria-controls` y el panel es un `dialog` con nombre
  «Menú». Seguir un enlace lo cierra. Enlaces de 48 px; la sección actual en amarillo con texto marrón. En escritorio los
  enlaces siguen en la barra (el drawer no encaja mejor con 2 u 8 enlaces que caben).
- **Cono del logo** (`animated-logo.tsx` + `globals.css`): la espiral «se sirve» una vez al cargar (crece desde la base) y
  se balancea al pasar el cursor, al enfocar su enlace o al tocarla. Sin tocar `public/brand/rosinelda-logo.svg` (conserva
  su C2PA): un `<svg>` apila dos referencias al mismo archivo, el logo con la espiral enmascarada y la espiral sola recortada
  por un polígono medido sobre sus trazados de color, con margen bajo las letras (y ≈ 516) y sobre la banda «desde 1988»
  (y ≈ 1600). En reposo componen el original exacto (comprobado con capturas). Solo `transform` dentro del SVG, con ancho y
  alto fijos: no hay saltos de layout (el e2e compara las cajas del logo y del título durante la animación). Se usa en las
  cabeceras del sitio y del personal y en el login; el ticket impreso sigue con `<BrandLogo/>` estático. D-018 pasa a
  tener dos componentes que muestran el logo: `BrandLogo` (estático) y `AnimatedBrandLogo`.
- **`prefers-reduced-motion`**: la espiral y el drawer no se animan (el drawer aparece y desaparece al instante). El e2e
  detectó que `motion-reduce:animate-none` perdía contra los selectores `data-[state]` del drawer; se marca `!important`.
- Sin modo oscuro: D-018 no define colores oscuros.

**Topes de imagen.** Además de la firma y los 4 MB, `decodeImage()` (`src/shared/images/image-decode.ts`) lee la cabecera
con `sharp` y después decodifica todos los píxeles (`stats()` con `failOn: "error"`); un archivo con firma válida pero
truncado o dañado, o cuyo formato real no coincide con su firma, es 422 `IMAGE_CORRUPT`. **Tope: 8000 px por lado y 40 MP**
(`IMAGE_DIMENSIONS_TOO_LARGE`, 422, con las medidas en el mensaje), comprobado con la cabecera **antes** de decodificar, de
modo que un PNG de pocos cientos de KB que declara 6400 × 6400 no llega a expandirse en memoria. Por qué esos valores: las
fotos de celular habituales (12 MP, 4032 × 3024; 24 MP) pasan; la web solo usa 480 y 1600 px; 40 MP en RGBA son ~160 MB en
el peor caso, holgado para una función de Vercel; y una imagen de más de 40 MP casi nunca cabe en 4 MB salvo que sea un
caso patológico (color plano, bomba de descompresión). `limitInputPixels` repite el tope en el decodificador.
- **`sharp` pasa a `dependencies`** (antes solo de desarrollo, D-023): ahora se usa en tiempo de ejecución. Misma versión
  fijada (0.35.6, la que ya instala Next), sin binarios nuevos en el lockfile.

**`VercelBlobStorage.owns()`.** Acepta solo `https://<id>.public.blob.vercel-storage.com/<ruta>` del almacén propio, no
cualquier `*.public.blob.vercel-storage.com`. El host sale de **`BLOB_STORE_ID`**, la variable pública que el propio SDK
`@vercel/blob` usa para OIDC (el id del almacén es el primer segmento de cada URL pública, no es secreto; admite el prefijo
`store_`), o, si falta, de la URL que devuelve el primer `put()`. **No se lee ni se analiza el token.** Si `BLOB_STORE_ID`
nombra otro almacén distinto del que devuelve `put()`, la subida falla (`BlobStoreMismatchError`) en vez de guardar URL que
luego se rechazarían. En Vercel producción el servidor **no arranca** sin un `BLOB_STORE_ID` válido (igual que sin token,
D-022): sin él, guardar el formulario del sitio con la portada sembrada daría 422 por «imagen ajena». Pasar `BLOB_STORE_ID`
con token no cambia la autenticación del SDK (con `token` explícito usa el token; comprobado en `resolveBlobAuth`). Las URL
ya sembradas del almacén propio siguen siendo válidas con su id. Acción para la fase 9: añadir `BLOB_STORE_ID` en Vercel
(el valor se copia del host de cualquier URL de `catalog/seed/`). Los huérfanos en Blob siguen en la fase 10 (D-031); no se
borra nada.

**Pulido (R10, T3).**
- Responsive: el e2e recorre todas las pantallas en escritorio y Pixel 7 sin desplazamiento horizontal. Encontró
  `/admin/catalogo` desbordando 9 px en Pixel 7 (los ítems del grid sin `min-w-0`), corregido.
- `error.tsx` raíz (sitio público y login, mensaje para visitantes con «Reintentar»), `global-error.tsx` (si falla el
  layout raíz; colores escritos con los HEX de D-018 porque no carga `globals.css`) y `not-found.tsx` en español. `/admin` y
  `/pos` ya tenían `loading.tsx` y `error.tsx`, que cubren sus subpáginas; el sitio y el login tienen su `<Suspense>` con
  esqueleto.
- **axe** (`@axe-core/playwright` 4.14.1, publicado el 2026-11-24, fuera de la ventana de D-016, fijado sin caret): vale la
  pena porque comprueba en el build real contraste, nombres accesibles, roles y estructura de listas, lo que las pruebas de
  contraste por tokens no ven. Reglas WCAG 2.0/2.1 A y AA en `/`, `/login`, `/admin`, `/admin/catalogo`,
  `/admin/catalogo/nuevo`, `/admin/inventario`, `/admin/facturas`, `/admin/sitio` y `/pos`, con movimiento reducido para
  analizar la página asentada. Encontró dos problemas reales, corregidos: la lista de contacto (`<dl>` con un `div` extra
  entre el grupo y `dt`/`dd`, regla `dlitem`) y las tarjetas de la caja, cuyo nombre «Agregar <producto>» no contenía el
  texto visible (WCAG 2.5.3). La tarjeta es ahora un contenedor con el contenido visible y un botón transparente que la
  cubre entera (mismo objetivo táctil y mismo nombre); la foto dentro de ella es decorativa (`ProductImage decorative`).

**Pruebas existentes modificadas** (ninguna se debilita):
- `e2e/catalog.spec.ts`, `e2e/inventory.spec.ts`, `e2e/site.spec.ts`: los 6 clics en enlaces de la cabecera usan
  `goToSection()` (`e2e/support/nav.ts`), que abre el drawer en celular; en escritorio busca el enlace dentro de la
  navegación «Secciones».
- `tests/integration/catalog.test.ts` y `tests/integration/site.test.ts`: el `PNG` de prueba pasa de una firma con 3 bytes
  basura a un PNG real de 1 × 1 (ahora las subidas se decodifican).
- `tests/unit/images.test.ts`: la prueba de `owns()` crea el adaptador con su id de almacén y comprueba además que otro
  almacén se rechaza.

**Borrados.** Ninguno.

## D-033 · Despliegue a producción: scripts, variables y smoke de la fase 9 (2026-12-12)
**Scripts de producción.** `pnpm db:migrate:prod` y `pnpm seed:prod` ejecutan `scripts/prod.ts` con
`node --env-file-if-exists=.env.production.local --import tsx` (mismo patrón que `test:turso-dev`). El archivo queda
ignorado por la regla `.env*` de `.gitignore` (comprobado con `git check-ignore`). El script **nunca carga `.env`**: así
una variable que falte para producción no se rellena con un valor de desarrollo, como haría `dotenv/config`. Antes de
conectar, `productionEnvProblems()` (`scripts/lib/production-env.ts`) comprueba, **nombrando variables y nunca valores**:
- `migrate`: `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` presentes; la URL debe ser remota (`libsql://` o `https://`). Una
  variable del shell gana a la del archivo (`--env-file`), así que un `file:` olvidado sembraría un archivo local;
- `seed`: además `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID` (con formato válido) y los cuatro `SEED_*`. Las contraseñas
  deben ser distintas de las de desarrollo (`SEED_*_PASSWORD` de `.env` y `.env.local`, leídas con `dotenv.parse` sin
  cargarlas en el entorno) y de las del e2e, y distintas entre sí.

`migrate` aplica `drizzle/` con el migrador de `drizzle-orm` (la misma tabla `__drizzle_migrations` que `drizzle-kit
migrate`; `drizzle.config.ts` no sirve aquí porque carga `.env`). `seed` reutiliza el seed idempotente (`runSeed`): no
cambia usuarios, ajustes, productos, stock ni información del local que ya existan; con `BLOB_STORE_ID` la primera subida
falla si el token es de otro almacén (D-032). `scripts/seed.ts` y `prod.ts` comparten `scripts/lib/run-seed.ts`.

**Verificaciones (2026-12-12).**
- `maxDuration = 30` en Hobby (D-010): la documentación de Vercel «Configuring Maximum Duration for Vercel Functions»
  (actualizada 2026-08-24) da para Hobby con Fluid Compute (activado por defecto) 300 s por defecto y como máximo; 30 está
  dentro. La guía incluida de Next 16.5 (`route-segment-config/maxDuration.md`) confirma la exportación en `route.ts`.
  Las dos rutas siguen exportando el literal `30` (`limits.test.ts`).
- `instrumentation.ts` (D-022, D-032): la guía incluida (`file-conventions/instrumentation.md`) dice que `register` se
  llama **una vez** al iniciar cada instancia del servidor y debe terminar antes de atender peticiones, y que el archivo va
  en `src/` si el proyecto lo usa (es el caso). `assertImageStorageConfigured` solo actúa con `VERCEL_ENV=production`:
  sin token o sin un `BLOB_STORE_ID` válido la instancia no arranca; en preview y en local no falla
  (`images.test.ts`, `image-hardening.test.ts`).

**`BLOB_STORE_ID` también en Preview y Development.** Sin él, `owns()` solo conoce el almacén por la URL que devuelve el
primer `put()` de cada instancia: hasta la primera subida, rechaza las URL sembradas, y guardar un formulario que conserva
una imagen existente (producto, local, promoción) da **422**. No es secreto (D-032), así que se añade en los tres
entornos de Vercel. La documentación de Vercel Blob (actualizada 2026-08-26) indica que al conectar un almacén se eligen
los entornos y se añade `BLOB_STORE_ID`; si el almacén se conectó solo a Producción hay que añadirlo a mano en los otros.

**Smoke contra una URL** (`pnpm smoke`, `playwright.smoke.config.ts`, carpeta `smoke/`, fuera de `e2e/` y del CI).
`PLAYWRIGHT_BASE_URL` es obligatoria; no arranca servidor. Comprueba: `/` responde 200 con `meta robots` y
`X-Robots-Tag` `noindex`; `/robots.txt` con los cuatro `Disallow` y sin sitemap; `/login` carga; el administrador y el
cajero inician sesión con el formulario real y abren `/admin` y `/pos` (y cierran sesión); una imagen de `/` se sirve
desde el host del propio almacén (`BLOB_STORE_ID`) con `content-type` de imagen. Credenciales: `SMOKE_*` o, si faltan, los
`SEED_*` de `.env.production.local`; sin ellas las pruebas de login se omiten. Traza, capturas, vídeo e informe HTML
desactivados: guardarían en disco las contraseñas escritas. Solo escribe las filas de sesión que abre y borra. La **venta
de prueba** (el cajero cobra en efectivo el primer producto, el administrador la anula con motivo) solo corre con
`SMOKE_SALE=1`, con el OK explícito del participante.

## D-034 · Límite de intentos de login (fase 9, pendiente de D-020) (2026-12-12)
**Decisión.** Límite persistente en la BD (tabla `login_failures`, migración `0004`), compartido por todas las instancias:
- **Por correo: 5 fallos en 15 minutos.** El intento 5 todavía es 401; el 6 es **429 `TOO_MANY_LOGIN_ATTEMPTS`** con
  `Retry-After` y el mensaje «Demasiados intentos fallidos. Por seguridad, espera N minutos e intenta de nuevo.».
- **Por IP: 20 fallos en 15 minutos.** Más alto que por correo porque el personal, o el jurado en la presentación, puede
  compartir una red (NAT): cinco errores de tipeo entre varias personas no deben bloquear a todos.
- Ventana deslizante semiabierta: cuenta el fallo con `failed_at > ahora − 15 min`; el bloqueo termina cuando el fallo
  más antiguo necesario sale de la ventana (`lockedForMs`, dominio puro). Bloqueado, el servidor responde 429 **sin
  verificar la contraseña** (ni siquiera la correcta) y sin registrar un fallo nuevo.
- Los correos inexistentes cuentan igual que los reales: un 429 no revela qué cuentas existen (D-020).
- Un login correcto **borra los fallos de su correo**, no los de la IP: una cuenta válida no debe desbloquear una IP que
  prueba otras cuentas.
- **Privacidad (R7).** No se guardan ni el correo escrito ni la IP: `bucket` = SHA-256 de `email:<correo>` o
  `ip:<dirección>`. Cada fallo borra las filas fuera de la ventana, así la tabla guarda como mucho 15 minutos.
- **IP.** `x-real-ip` o el primer valor de `x-forwarded-for` (`src/shared/auth/client-ip.ts`). Según la documentación de
  Vercel («Request headers», 2025-12-13), Vercel sobrescribe `X-Forwarded-For` «to prevent IP spoofing» y describe
  `x-real-ip` como idéntica. Fuera de Vercel esas cabeceras no son de fiar; sin IP solo rige el límite por correo.
- **Reloj.** El del servicio (`clock.now()`, inyectable en las pruebas), no el de la BD: la diferencia entre instancias es
  de milisegundos frente a una ventana de 15 minutos.

**Límites aceptados.** Es un límite mínimo: no hay bloqueo progresivo ni CAPTCHA, y peticiones simultáneas pueden pasar
la comprobación antes de que se registre el fallo de la otra (el exceso queda acotado por la concurrencia). Un atacante
puede bloquear 15 minutos una cuenta conocida con 5 fallos; para una demo es preferible a no tener límite.

**Pruebas.** `tests/integration/login-throttle.test.ts` por la ruta real `POST /api/auth/login` sobre libSQL con reloj
inyectado: RBVA intento 5 (401) y 6 (429 con `Retry-After` exacto), la contraseña correcta bloqueada sin llamar a
scrypt, apertura exacta a `T0 + 15 min` (−1 ms sigue en 429), reinicio tras éxito, aislamiento por correo, correos
inexistentes, IP en 20 (401) y 21 (429) y sin reinicio por éxito, solo digests guardados y poda. `tests/unit/login-throttle.test.ts`:
frontera de la ventana, valores documentados, 429 con `Retry-After` y `clientIp`.

*Actualización (fase 11.5): D-043 cambia el 429 por el mismo 401 genérico, guarda los intentos en `login_attempts` con
HMAC y toma la IP de `x-forwarded-for` solo en Vercel. Los umbrales no cambian.*

## D-035 · Rediseño «Audaz cálido» del sitio público y página `/carta` (fase 10) (2026-12-12)
**Contexto.** Referencia visual: lienzo «La Rosinelda — diseño 8 (Audaz cálido)», pantallas `Main.dc.html` y
`Catalogo.dc.html` (`Constructor.dc.html`, «Arma tu helado», es la fase 11). Se reimplementa en Next con los tokens de
`globals.css`; no se copia código del lienzo. Se mantienen noindex (D-031), contraste (D-018), el drawer y su a11y
(D-032) y M8: todo dato comercial sale de la BD.

**Decisión.**
- **Lenguaje visual** (`src/components/site/site-styles.ts`): bordes marrones de 3 px, sombras desplazadas marrón o rojo
  (más cortas en celular), radios de 30–36 px, botones en cápsula; nada inclinado. Solo los 7 tokens, usados como
  `var(--brand-*)` en valores arbitrarios de Tailwind: `:root` no gana colores.
- **Cabecera común** (`site-chrome.tsx`): banda amarilla con «Hecho cada día en {ciudad} · {horario}» de `shop_info`
  (en `<Suspense>` con la banda vacía como respaldo, así la cabecera no se mueve); navegación en cápsula (Inicio, Carta,
  Promociones, Contacto, `aria-current` en la página actual); botón de menú celeste con borde marrón que abre el
  `NavDrawer` de D-032 sin cambiar su comportamiento; botón rojo con texto blanco hacia la carta (en `/carta`, hacia el
  contacto). Pie marrón con el aviso de demostración.
- **Portada `/`**: foto limpia de la Copa Frisky con su etiqueta de **nombre y precio leídos del catálogo**; frutas
  recortadas en los bordes de la foto, nunca sobre la etiqueta ni sobre texto; nombre del local (de la BD) con la última
  palabra en la cápsula roja; frase de la BD como antetítulo; etiquetas «100 % natural · Artesanal · Calidad · Nutritivos»;
  separador de chorreado de chocolate (SVG propio); bento beige «Hoy en la casa» (total de productos y categorías, tres
  fotos con nombre y precio, tarjeta marrón hacia la carta, tarjeta celeste con horario, dirección y «Cómo llegar»);
  «La carta en cuatro bocados»; tarjeta blanca de promociones junto a la tarjeta celeste de contacto (`shop_info`).
- **`/carta`** (nueva): todos los productos vendibles, con categorías laterales y sus conteos (botones `aria-pressed` en
  un `group`; en celular, una fila desplazable), búsqueda sin tildes y grid de tarjetas donde una de cada cuatro es
  ancha. La descripción y la categoría van en marrón claro **solo sobre blanco**. El filtro y la búsqueda corren en el
  navegador sobre la carta ya leída de la BD; sin JavaScript se listan todos. `noindex` heredado del layout raíz y
  `X-Robots-Tag` global; canonical `/carta`; sin sitemap (D-031).
- **Producto de la portada en la BD.** Migración **`0005_shop_info_featured_product`**: `shop_info.featured_product_id
  INTEGER REFERENCES products(id)`, nullable (los productos no se borran, solo se desactivan). Se elige en
  `/admin/sitio` («Producto de la portada»); la API rechaza con 422 un producto que no está a la venta. Si después se
  desactiva, la portada muestra solo la foto y la elección se conserva. La migración rellena las filas existentes con la
  Copa Frisky de «copas» si existe (no-op en una base nueva: ahí el seed la asigna al crear la fila).
- **Imagen de portada.** El seed sube la variante de 1600 px de `products/copa-frisky/p1145865` (ya en `assets/`) a
  `site/seed/copa-frisky.webp`. En una base existente solo sustituye la portada **si sigue siendo la sembrada antes del
  rediseño** (`site/seed/productos.webp`), con un `UPDATE` condicionado al valor viejo que mueve el token de
  concurrencia; una portada cambiada en el panel no se toca. Producción conserva los círculos de productos hasta que se
  ejecute `pnpm seed:prod` o se suba la foto en el panel (no se despliega en esta fase).
- **Sin assets nuevos.** Las frutas son recortes CSS de `public/brand/decor/frutas.webp` (D-031) con sus cajas medidas
  sobre el canal alfa; la foto de portada y las de la carta ya estaban en `assets/` y en la BD.
- **Destacados de la portada** (`pickHighlights`, dominio puro): productos con foto tomados por turnos de cada categoría
  en el orden del catálogo, sin repetir el de la portada.

**Desviaciones del lienzo.**
- «Arma tu helado» (botón de cabecera, tarjeta del bento y texto de la portada) es la fase 11: se sustituye por «Ver la
  carta» y «Cómo llegar».
- El `h1` es el nombre del local de la BD, no «Cada copa, una fiestita», que queda como línea secundaria (sin cursiva:
  no se carga ninguna itálica).
- «Helado del día: Mora · También Frutilla, Coco» no existe en la BD: en `/` se cambia por el total de la carta y en
  `/carta` por la tarjeta amarilla «Visítanos» (horario y dirección).
- Las fotos del bento no son fijas (Copa Tropical, Fresas, Affogato) sino las que elige `pickHighlights`.
- «Precios con IVA» pasa a «Precios sin IVA»: la caja suma el IVA sobre el precio (D-028).
- El botón de menú solo aparece por debajo de `lg` (1024 px); en escritorio está la cápsula (el e2e de D-032 exige
  escritorio sin botón). En el sitio público el drawer pasa de `< 640 px` a `< 1024 px` porque los cuatro enlaces y el
  botón no caben entre 640 y 1023 px; el personal sigue con `sm`.
- Promociones lista todas las vigentes y, sin ninguna, dice que no hay: la sección siempre existe porque la cabecera
  enlaza a ella (antes, D-031, desaparecía).
- «Cómo llegar» abre una búsqueda de Google Maps con la dirección de `shop_info` (enlace externo, sin flecha); se
  mantiene «Llamar». Las flechas solo van en enlaces a otra sección o página.
- El pie no repite teléfono y Facebook (están en el contacto); lleva el aviso de demostración.
- Las categorías no son `tablist`/`tab` (no hay paneles de pestaña) sino botones `aria-pressed`.
- Cuatro frutas del pliego existente en vez de las tres imágenes sueltas del lienzo.

**Pruebas.** Unitarias: `pickFeatured`/`pickHighlights`, DTO con `featuredProductId`, guardia estática «marrón claro o
rojo nunca sobre beige» y recetas de botón en `brand-usage.test.ts`. Integración: elegir, limpiar y rechazar el producto
de la portada (inactivo o inexistente → 422 sin escribir), producto desactivado después, sustitución de la portada
heredada por el seed solo si sigue intacta, y la migración 0005 sobre datos (relleno, FK, no-op sin producto). E2E:
filtros y búsqueda de `/carta`, producto de la portada cambiado en el panel visible en `/` con su precio (M8), `/carta`
en el recorrido sin scroll horizontal y en axe.

**Pruebas existentes modificadas** (ninguna se debilita):
- `e2e/site.spec.ts`: la carta completa está en `/carta`, así que el precio editado se comprueba ahí y la primera prueba
  verifica la portada (producto, precio, banda) en vez del `h2` «Carta»; `restoreShopInfo` restaura también el producto de
  la portada.
- `tests/integration/schema-constraints.test.ts`: 24 claves foráneas en vez de 23 (la nueva de 0005).
- `tests/integration/seed.test.ts`: el resultado del seed incluye `heroImageReplaced`.
- `tests/integration/site.test.ts` y `tests/unit/site.test.ts`: la portada sembrada es la Copa Frisky y la fila trae
  `featured_product_id`.
- `tests/unit/production-env.test.ts` (P3): el token de Blob de ejemplo ya no tiene la forma `vercel_blob_rw_…`, para
  que ningún escáner de secretos lo marque.

**Borrados.** `src/components/site/site-sections.tsx` (sustituido por `site-chrome.tsx`, `home-sections.tsx`,
`carta-browser.tsx` y `decor.tsx`). El derivado `assets/images/sites/productos/*` ya no lo usa el seed; queda en el
manifiesto hasta que `prepare-images` deje de generarlo.
- **Fuente y medios (revisión del PR #12).** Myriad Pro Bold se sirve desde el almacén propio de Blob
  (`brand/fonts/`) en títulos y elementos destacados, con Open Sans en el texto corrido y de respaldo (D-018). Imágenes y
  vídeos del sitio solo salen de los zips del cliente, guardados por `ImageStorage` en el almacén propio, nunca de enlaces
  de Facebook ni de otros sitios: el e2e lo comprueba en `/` y `/carta` (todas las imágenes y fondos del origen propio,
  sin `<video>` ni `<iframe>`). El vídeo llega en la fase 10.1. **Excepción (D-038, aprobada por el participante y
  el revisor el 2026-12-13):** las ilustraciones generadas con IA del constructor (`public/brand/builder/`) también se
  aceptan como imagen de producto de los sabores, bases y toppings sin foto del cliente. Se guardan igual en el almacén
  propio, y nunca se usan fotos de stock.
- **Limpieza de huérfanos (fase 13, D-031).** El prefijo `brand/fonts/` no lo referencia ninguna tabla, así que el script
  de limpieza debe **excluirlo** explícitamente (junto con `catalog/seed/` y `site/seed/`, sembrados), o borraría la fuente.

## D-036 · Enlace «Panel» en la caja para quien puede entrar al panel (fase 10.0) (2026-12-13)
**Contexto.** Bug de producción: el administrador que abría la caja (`/pos`) solo veía «Caja» y «Facturas», sin forma de
volver al panel, y parecía que su rol había cambiado (no cambiaba). `src/app/pos/layout.tsx` pasaba `POS_NAV` fijo a
`StaffShell` para todos los roles.

**Decisión.**
- `posNavFor(role)` (`src/components/staff/nav-items.ts`) devuelve `POS_NAV` y, si `can(role, "admin.access")` (D-020),
  añade al final «Panel» → `/admin`. No se compara el rol a mano: un rol futuro hereda el enlace de la matriz. El cajero
  sigue viendo solo «Caja» y «Facturas», y `/admin` le sigue respondiendo «Acceso denegado»: el enlace no autoriza nada.
- `StaffShell` acepta `navFor`. Lee la sesión, así que la barra y el drawer (D-032) se resuelven dentro de sus
  `<Suspense>` con `getSessionUser()` (en caché por petición, D-025: `io()` suspende al prerenderizar); `POS_NAV` es el
  respaldo prerenderizado y lo que se muestra sin sesión. `/pos` sigue con prerender parcial (◐) y `/admin` no cambia.
  Barra y drawer usan la misma lista.
- Efecto visible: durante el streaming el administrador ve un instante la navegación base y luego aparece «Panel»; React
  mantiene el contenido resuelto en un `<div hidden>` hasta revelarlo, así que el DOM tiene un momento dos botones de menú
  (uno oculto). Los e2e localizan solo el botón visible (`drawerTrigger`) y esperan a que quede uno (`staffNavSettled`).

## D-037 · Redes reales, WhatsApp, vídeo de presentación y ningún campo público vacío (fase 10.1) (2026-12-13)
**Contexto.** El sitio público mostraba solo Facebook (con la barra final de D-031), ocultaba WhatsApp, Instagram,
«Sobre el local» y las promociones por estar en `null`, y no tenía vídeo (D-035 lo dejó para esta fase). El participante
confirmó los enlaces reales del local y pidió que ningún campo público quede vacío.

**Decisión.**
- **Enlaces reales** (confirmados por el participante; nunca inventados), en `SHOP_LINKS` (`src/db/seed-site.ts`):
  Facebook `https://www.facebook.com/rosineldaec`, Instagram `https://www.instagram.com/rosinelda_ec`, WhatsApp
  `https://wa.me/593992579079?text=Hola%2C%20Rosinelda`. Se editan en `/admin/sitio` («Redes sociales y WhatsApp»).
- **Validación (Zod, `UpdateShopInfoSchema`).** Cada enlace va solo por `https` y a su host o un subdominio:
  `facebook.com` (se retira `fb.com`), `instagram.com`, `wa.me` (no `api.whatsapp.com`); TikTok sigue con `tiktok.com`.
  `isUrlOnHost` rechaza además credenciales (`https://facebook.com@evil.test`), puertos explícitos y cualquier otro
  esquema (`javascript:`, `data:`). Un enlace inválido da **422** con el campo en `issues` y no escribe nada.
- **Migración `0006_shop_info_links_video`, solo aditiva (expand/contract).** Añade `whatsapp_url`, `video_mp4_url`, `video_webm_url` y
  `video_poster_url` (nullable) y rellena datos; **no borra** `shop_info.whatsapp` (el número suelto de v1.0.0, sustituido
  por el enlace `wa.me`, que lleva el número y el saludo). Motivo (revisión de la fase): `db:migrate:prod` se ejecuta antes
  de desplegar `main`, y en ese intervalo v1.0.0 sigue leyendo y escribiendo `whatsapp`; un `DROP COLUMN` la rompería.
  La columna queda en el esquema como **obsoleta**: ningún código la lee ni la escribe (el repositorio no la selecciona y
  el PUT estricto no la acepta) y se borrará en una migración posterior al release v1.1.0 (la fase siguiente: contract). Desplegar antes de migrar
  tampoco sirve: el código nuevo necesita `whatsapp_url` y `featured_product_id`. Relleno de la fila existente: un número de WhatsApp escrito en el panel pasa a su enlace `wa.me/<dígitos>`, si no el real;
  Facebook se sustituye solo si es `null` o el valor sembrado antes (`…/rosineldaec/`); Instagram solo si es `null`. El
  token de concurrencia sube como en un guardado del panel; `whatsapp` conserva su valor. La migración la genera
  drizzle-kit (solo `ADD`) con el `UPDATE` de relleno añadido a mano; `drizzle-kit generate` posterior confirma que no hay
  deriva.
- **Dónde aparecen** (todos con `target="_blank"`, `rel="noopener noreferrer"` y «(se abre en otra pestaña)» para lectores
  de pantalla): Facebook e Instagram en el **contacto** (cápsulas con icono) y en el **pie** (iconos blancos sobre marrón,
  en todas las páginas públicas); el botón de **WhatsApp** en la **cabecera** (en celular solo el icono, con nombre
  accesible) y en el **contacto** junto a «Llamar» y «Cómo llegar». Se quita la fila «WhatsApp» del contacto: el botón la
  sustituye. El pie ahora sí repite las redes (desviación de D-035). JSON-LD: `sameAs` con Instagram, Facebook y TikTok;
  WhatsApp no es un perfil y no entra.
- **Iconos propios en `currentColor`** (`social-links.tsx`): la «f» de Facebook y la cámara de Instagram dibujadas en SVG
  y la burbuja de `lucide-react` para WhatsApp. Toman el color de su superficie, así que solo se usan los 7 tokens de
  D-018 (ningún verde ni degradado de las marcas). Botones blancos con texto marrón y sombra roja; en el pie, blanco sobre
  marrón (AA). `brand-usage.test.ts` los recorre como al resto de componentes.
- **Cabecera y pie leen `shop_info`** dentro de `<Suspense>` (respaldo vacío), con `shopInfoForRequest` en `cache()` de
  React: banda, cabecera, página y pie comparten una lectura por petición. `/carta` sigue con prerender parcial (◐).
- **Ningún campo público vacío.** Los datos comerciales que faltan se **inventan como demostración** y están marcados en
  el seed: `DEMO_ABOUT` («Sobre el local»), `DEMO_PROMOTIONS` (dos promociones activas sin ventana; su texto termina en
  «Promoción de demostración.») y las descripciones de producto envueltas en `demo()` en `seed-catalog.ts` (12 productos
  sin descripción: toppings, frutas con crema, bebidas, cafetería y sánduche). **Dirección, teléfono, horario y redes son
  los reales** y nunca entran en ese grupo. Correo y TikTok siguen en `null`: el local no publica ninguno y un dato de
  contacto no se inventa, así que el sitio los omite (no los muestra en blanco).
- **El seed rellena lo existente.** Además de crear la fila, en una base ya sembrada rellena con `coalesce` los campos
  públicos en `null` (`SHOP_INFO_FILLABLE`: frase, sobre el local, dirección, ciudad, teléfono, WhatsApp, horario,
  Instagram, Facebook), cambia el Facebook sembrado antes y pone el vídeo si falta, en un `UPDATE` condicionado que mueve
  el token; da a los productos sembrados sin descripción la suya (sin subir la versión: no es precio, nombre ni receta,
  D-011) y crea las promociones demo cuyo título no existe. Lo que el administrador escribió no se pisa; un campo que
  vació a propósito se vuelve a llenar solo si se ejecuta el seed otra vez. El resultado informa `shopInfoFilled`,
  `descriptionsFilled` y `promotionsCreated`.
- **Vídeo de presentación.** Fuente: «copa rosinelda.mp4» de `VIDEO PRODUCTOS/video individuales horizontal/` del zip
  del cliente (1920 × 1080, 4 s, 16 MB), nunca de Facebook. Se eligió por llevar el nombre del local y ser el clip más
  corto de la serie. Transcodificado **fuera del repositorio** con ffmpeg: 1280 × 720, 30 fps, sin audio; MP4 H.264
  (`-crf 30 -preset veryslow`, `+faststart`, 408 KB) y WebM VP9 (`-crf 42 -b:v 0`, 414 KB), más un póster WebP del
  primer plano (38 KB). Solo esos derivados entran en `assets/videos/` (como los de `assets/images/`); el original no.
  El seed los sube con `ImageStorage` a `site/seed/presentacion-720.{mp4,webm}` y `site/seed/presentacion-poster.webp`
  (rutas fijas: repetir el seed sobrescribe) y guarda las tres URL en `shop_info`. No se editan en el panel: el
  formulario y `GET /api/site/shop-info` no las incluyen, y un guardado no las toca. Sin las tres, la sección no existe.
- **Reproducción** (`presentation-video.tsx`): `<video muted playsinline loop preload="metadata" poster>` con dos
  `<source>` (WebM primero; MP4 para Safari). Sin atributo `autoplay`: un efecto lo inicia solo si **no** hay
  `prefers-reduced-motion: reduce`; con movimiento reducido se queda en el póster. Botón «Pausar el vídeo» /
  «Reproducir el vídeo» (WCAG 2.2.2) cuyo nombre dice lo que hará, sincronizado con los eventos `play`/`pause`.
  `aria-label` describe el vídeo; no lleva subtítulos porque no tiene audio. Sección «Recién servida» entre el bento y
  «La carta en cuatro bocados». `LocalDevStorage` sirve también `.mp4` y `.webm` por la ruta de respaldo `/uploads`.
- Se mantiene: noindex (D-031), sin carrito, sin «Agregar», «N.º», número de pedido ni cuentas de cliente.

**Pruebas.** Unitarias (`site.test.ts`): DTO con `whatsappUrl` y los rechazos por host (`fb.com`, `api.whatsapp.com`,
Instagram en el host de Facebook, http, número suelto, el campo viejo `whatsapp`), `isUrlOnHost` con credenciales,
puerto, `javascript:`, `data:` y URL sin esquema, enlaces reales válidos por la propia regla, `SHOP_INFO_FILLABLE` sin
correo ni TikTok, promociones demo marcadas, todos los productos con descripción y rutas del vídeo. Integración
(`site.test.ts`): la fila sembrada con enlaces y vídeo (archivos < 1 MB con su `content-type`), un enlace inválido da 422
sin escribir (6 casos), el seed rellena una fila con huecos, el Facebook viejo y el vídeo moviendo el token y sin pisar
lo editado, un Facebook del panel se conserva, promociones demo una sola vez, y la migración 0006 sobre datos (relleno,
conversión del número, enlaces propios conservados, `whatsapp` conservada con su valor y escribible como lo hace v1.0.0,
no-op sin fila); ni la siembra ni un guardado del panel escriben `whatsapp`. E2E (`site.spec.ts`, escritorio
y Pixel 7): enlaces reales con `target`/`rel` en cabecera, contacto y pie; vídeo visible, cargado, ≤ 720p, silenciado,
reproduciéndose y pausable; con movimiento reducido no arranca; un Facebook editado en el panel aparece en el contacto y
en el pie de `/` y `/carta`, y uno en `fb.com` se rechaza en el formulario sin guardarse; axe y sin scroll horizontal
siguen en `responsive.spec.ts` y en las pruebas del sitio.

**Pruebas existentes modificadas** (ninguna se debilita):
- `e2e/site.spec.ts`: `expectOwnMediaOnly` acepta `<video>` cuyo `src`, `<source>` y póster sean del origen propio (antes
  exigía 0 vídeos) y sigue rechazando `<iframe>` (ahora también `<embed>` y `<object>`) y hosts de redes; la primera
  prueba espera los enlaces nuevos en vez de «Instagram y WhatsApp ocultos»; `restoreShopInfo` restaura también los
  enlaces.
- `tests/unit/site.test.ts`: `SHOP_INFO_SEED` con enlaces reales y `about` demo; JSON-LD con la descripción demo y dos
  `sameAs`; se retira la prueba de `whatsappHref`, que ya no existe.
- `tests/integration/site.test.ts`: «no se siembran promociones» pasa a «se siembran las demo una vez»; `shopBody`
  excluye las columnas de vídeo y la obsoleta `whatsapp`; la autorización de `PATCH /promotions/:id` toma la promoción por título (ya no es la
  primera fila); las pruebas que cuentan promociones vigentes borran antes las demo.
- `tests/integration/seed.test.ts`: el resultado del seed trae `shopInfoFilled`, `descriptionsFilled` y
  `promotionsCreated`.

**Producción.** No se despliega en esta fase. Al desplegar, `pnpm db:migrate:prod` aplica 0006 (enlaces reales; v1.0.0
sigue funcionando sobre la tabla migrada) y `pnpm seed:prod` sube el vídeo al Blob propio y rellena textos, descripciones
y promociones demo. **Pendiente tras el release v1.1.0 (contract):** una migración que borre `shop_info.whatsapp` y su campo del esquema.

## D-038 · «Arma tu helado»: constructor paso a paso con precios de la BD, y contract de `shop_info.whatsapp` (fase 11) (2026-12-13)
**Contexto.** D-035 dejó fuera la pantalla «Arma tu helado» del lienzo (`Constructor.dc.html`) y sustituyó sus tres
accesos (botón de cabecera, tarjeta del bento y texto de la portada). El participante armó un prototipo en
`prototypes/constructor-helados/` (HTML y JS sin framework, sin versionar) con 26 ilustraciones recortadas y precios
fijos en el cliente. Además, D-037 dejó pendiente el paso *contract* de la columna `shop_info.whatsapp`, que ya se
puede borrar porque v1.1.0, que nunca la lee ni la escribe, está en producción.

**Ilustraciones (inventario aprobado por el participante y el revisor el 2026-12-13).**
- Se versionan **solo las 26 piezas WebP** en `public/brand/builder/`, con los nombres del prototipo, sin volver a
  codificarlas (ya eran WebP con alfa, 720 KB en total). **Son ilustraciones generadas con IA, no fotos de los productos
  del local.**
  - **Google Gemini (22):** `bola-{vainilla,chocolate,frutilla,mora,naranjilla,taxo,guanabana,coco}`,
    `salsa-{chocolate,frutilla}`, `top-{chispas,galleta,barquillo,fresa,kiwi,frambuesa}`, `crema`, `crema-chocolate`,
    `cereza`, `canasta`, `vaso` y `copa`. Se recortaron de ocho láminas `Gemini_Generated_Image_*.png`.
  - **ChatGPT/OpenAI (4):** `cono-0` (cono vacío) y `cono-1`…`cono-3` (miniaturas con 1–3 bolas), recortados de
    `assets-source/Helados.png` (1536 × 1024).
  - Los originales (las láminas de Gemini y `Helados.png`) **siguen sin versionarse**: `assets-source/` está en
    `.gitignore`.
  - Antes de versionar se comprobó que ninguna pieza lleva la marca de agua visible de Gemini (la estrella de la esquina),
    texto ni marcas reales. Las piezas de Gemini llevan la marca invisible SynthID.
- No se añaden el logo ni las fuentes del prototipo, que son copias idénticas (mismo sha256) de `public/brand/` y
  `assets/fonts/`. El código del prototipo no se reutiliza: el constructor se escribió desde cero en Next. Solo se
  tomó del prototipo la idea de apilar las piezas.

**Composición: qué es de código y qué es de la BD.**
- **Todo precio sale de `products.price_cents`.** El cliente recibe las opciones ya resueltas en el servidor, y en el
  código no hay ninguna constante de precio (`ice-cream-builder.test.ts` lo vigila). El código
  (`src/modules/site/domain/ice-cream-builder.ts`, dominio puro) fija solo la *composición*:
  - qué producto va en cada paso, identificado por **slug de categoría + nombre**, la misma identidad que usan el seed y
    las recetas;
  - cuántas bolas lleva cada base;
  - con qué ilustración se dibuja.
- **Bases** (la base incluye sus bolas, como en la caja, donde un «Cono doble» se cobra solo): Cono simple (1), Cono
  doble (2), **Cono triple** (3), Canasta de waffle (2, como dice su descripción sembrada), **Vaso de helado** (2) y
  **Copa de cristal** (3).
- **Sabores:** los productos activos de `sabores` que tienen ilustración `bola-<slug del nombre>`. Son los 8 sembrados.
  No suman precio porque son las bolas de la base. Un sabor nuevo sin ilustración no aparece (limitación aceptada: no se
  dibuja con la pieza de otro sabor).
- **Extras:** cada uno es un producto de `toppings` con su precio. Salsa (una): chocolate y frutilla. Toppings (varios):
  chispas, galleta, barquillo, fresa picada, kiwi picado y frambuesa. Corona (una): crema chantilly y crema con
  chocolate. Adorno: cereza.
- **Lectura:** `SiteService.builderMenu()` lee en cada petición los productos activos de categorías activas
  (`listBuilderCatalog`) y `resolveBuilderMenu` los cruza con la composición.
  - Un producto desactivado, renombrado o movido de categoría en el panel quita su opción.
  - Un paso sin opciones se salta.
  - Sin bases o sin sabores no hay constructor: la página muestra un aviso y enlaza a la carta.
- **Total** = suma de las **líneas que cobra la caja**: la base y cada extra, una unidad. Es exactamente el subtotal de
  `quoteOrder` para esas líneas (prueba unitaria). Es el precio sin IVA, como en todo el sitio (D-028/D-035).

**Catálogo: el constructor no se limita.** El seed añade, en una base nueva o ya sembrada:
- **Cono triple** (en `conos`).
- La categoría **«Vasos y copas»** (`vasos-y-copas`, orden 85) con **Vaso de helado** y **Copa de cristal**.
- En `toppings`: **Salsa de frutilla, Barquillo, Fresa picada, Kiwi picado, Frambuesa, Crema con chocolate y Cereza**.
- 4 insumos (Barquillo, Kiwi, Frambuesa y Cereza en almíbar) y la receta de cada producto nuevo.
- Precios de demostración (D-021) y descripciones marcadas con `demo()` (D-037).
- Pasa de 9 a 10 categorías, de 37 a 47 productos y de 32 a 36 insumos.

Como siempre, el seed inserta con `ON CONFLICT DO NOTHING`, así que en producción **crea lo que falta y no pisa nada**
editado en el panel (precio, activo, versión ni recetas). Lo comprueba `seed.test.ts` con un catálogo sembrado como
v1.1.0 y editado.

**Pantalla `/arma-tu-helado`** (`src/components/site/builder/`):
- **Pasos:** Base → Sabores (un grupo de radios por bola) → Salsa → Toppings → Corona → Adorno → «Tu helado».
  - Los pasos están en una navegación con `aria-current="step"`.
  - Cada opción es un radio o checkbox real dentro de su tarjeta, con la ilustración, el nombre y el precio de la BD
    («Incluida» en las bolas).
  - Al cambiar de paso, el foco va al título del paso.
- **Dibujo** (`builder-layout.ts`, puro):
  - Las piezas se apilan en unidades, se escalan para llenar un escenario 4:5 y se colocan en porcentajes: sin
    JavaScript de medidas y animables con CSS.
  - Cono: las bolas van delante.
  - Canasta: la bola de abajo va detrás de la pared de waffle.
  - Vaso y copa: las ilustraciones no son transparentes, así que el recipiente va detrás de las bolas y una copia al 40 %
    de opacidad va delante como pared de cristal.
  - Es una sola imagen para lectores de pantalla (`role="img"`), con el nombre del helado («Copa de cristal de Mora y
    Coco con salsa de chocolate…»). Las piezas llevan `alt=""`.
- **Precio en vivo:** `<output aria-live="polite">` en el pie de la imagen, que es fija (sticky).
  - En celular ocupa una franja de `25svh`.
  - En escritorio mide `min(640px, 100svh − 10rem)`, para que el total nunca quede fuera de una pantalla baja.
  - Nunca se usa `100vh`.
- **Movimiento:** las piezas caen (`animate-in` de tw-animate-css) y se reacomodan con una transición, ambas **solo
  con `motion-safe`**. Con `prefers-reduced-motion: reduce` aparecen en su sitio. No hay ningún otro atajo.
- **Final:** «Así queda tu helado · Pídelo así en la caja».
  - Muestra la frase del helado, las líneas con su precio (la base con sus bolas por nombre) y el total sin IVA.
  - Botones: «Cambiar algo», «Empezar de nuevo» y «Ver la carta».
  - No hay carrito, «Agregar», pedido en línea, «N.º», número de pedido, formulario ni cuentas de cliente.
- Solo los 7 tokens de D-018 y las recetas de `site-styles.ts`; `:root` no gana colores. Títulos, botones, pasos y
  precios en Myriad Pro (`font-heading`); el texto corrido en Open Sans. `noindex` heredado (D-031); canonical
  `/arma-tu-helado`; sin sitemap. La página tiene prerender parcial (◐).

**Accesos recuperados** (los que D-035 había sustituido):
- La cabecera vuelve a llevar el botón rojo «Arma tu helado» en `/` y `/carta`. En el constructor, ese botón es «Ver la
  carta», y en `/carta` sustituye a «Cómo llegar».
- La portada añade el botón «Arma tu helado» junto a «Ver la carta».
- La primera tarjeta del bento pasa a ser «Arma tu helado» (amarilla, con el cono de dos bolas). El total de productos y
  categorías se muestra ahora dentro de la tarjeta marrón de la carta.
- El menú lateral y el pie incluyen «Arma tu helado». La cápsula de escritorio no lo incluye, porque ya está el botón
  rojo y cinco enlaces no caben a 1024 px.

**Migración `0007_shop_info_drop_whatsapp` (contract de D-037).** Contiene un solo `ALTER TABLE shop_info DROP COLUMN
whatsapp`, generado por drizzle-kit con un comentario añadido. SQLite lo hace en el sitio: la columna no tiene índice
ni restricciones, así que la tabla conserva sus `CHECK` y la FK de `featured_product_id`. El esquema de Drizzle ya no
tiene el campo.
- Orden en producción: primero `pnpm db:migrate:prod` y después desplegar.
- v1.1.0 sigue funcionando sobre la tabla migrada, porque no selecciona la columna (el repositorio lista sus columnas)
  y su PUT estricto no la acepta.
- `seed:prod` después del despliegue añade el catálogo del constructor.

**Seed.** `pnpm seed` y `pnpm seed:prod` imprimen además `shopInfoFilled`, `heroImageReplaced`, `descriptionsFilled`
y `promotionsCreated` (`seedSiteReport`), también cuando valen «no» o 0.

**Ilustraciones como imagen de producto (revisión del PR de la fase 11).** Antes, 26 productos sembrados no tenían
foto (`image_url` NULL): los 8 sabores, 6 bases y 12 toppings. Ahora usan la pieza del constructor, como excepción a
D-035 («imágenes solo de los zips del cliente»). Son ilustraciones de IA (Gemini y ChatGPT, ver arriba) y no fotos de
stock. Correspondencia final (`illustration` en `seed-catalog.ts`):

| Producto | Pieza |
|---|---|
| Los 8 sabores | `bola-<slug>` (`bola-chocolate` … `bola-vainilla`) |
| Cono simple · Cono doble · Cono triple | `cono-1` · `cono-2` · `cono-3` (el cono con sus bolas; `cono-0`, el cono vacío, solo lo dibuja el constructor) |
| Canasta de waffle · Vaso de helado · Copa de cristal | `canasta` · `vaso` · `copa` |
| Crema chantilly · Crema con chocolate | `crema` · `crema-chocolate` |
| Salsa de chocolate · Salsa de frutilla | `salsa-chocolate` · `salsa-frutilla` |
| Chispas de colores · Galleta · Barquillo | `top-chispas` · `top-galleta` · `top-barquillo` |
| Fresa picada · Kiwi picado · Frambuesa | `top-fresa` · `top-kiwi` · `top-frambuesa` |
| Cereza | `cereza` |
| **Fruta picada** | **ninguna**: sigue con el marcador de marca hasta que el participante genere su pieza con Gemini en el mismo estilo; se declarará aquí y en AI_USAGE cuando entre |

De los 26 productos sin foto (8 sabores, 6 bases y 12 toppings), 25 tienen pieza; a Fruta picada no se le pone la de
otro producto.
- **Seed:** sube la pieza con `ImageStorage` a una ruta fija, `catalog/seed/illustrations/<categoría>/<producto>.webp`,
  igual que las fotos (antes de la transacción, sin E/S dentro), y guarda la URL.
  - Producto nuevo: la URL entra en el INSERT.
  - Producto existente: `UPDATE … WHERE image_url IS NULL`, así que nunca pisa una foto subida en el panel, ni siquiera si
    el administrador la guarda mientras el seed sube.
  - No sube `version`: la imagen no es precio, nombre ni receta (D-011). `updated_at` avanza.
  - El resultado trae `imagesFilled`, que `pnpm seed` y `seed:prod` imprimen. Otra ejecución no sube ni cambia nada.
- **Cómo se ven:** las fotos del cliente siguen igual (`object-cover`). Una URL con el prefijo `catalog/seed/illustrations/`
  (`isIllustrationUrl`, puro) es un recorte transparente: `ProductImage` lo dibuja entero (`object-contain` con margen)
  sobre el fondo `brand-beige/40` que ya tenía. Aplica en `/carta`, la caja, el panel y la portada.
  - Los destacados de la portada (mosaico a sangre) siguen tomando solo fotos del cliente.
  - El smoke de producción no cambia: sigue buscando fotos de Blob en `/`.
- **Limpieza de huérfanos (fase 13):** `catalog/seed/illustrations/` está bajo `catalog/seed/`, ya excluido.

**Pruebas.**
- **Unitarias** (`ice-cream-builder.test.ts`):
  - toda referencia del constructor existe en `CATALOG_SEED`;
  - menú resuelto con 6 bases, 8 sabores y los extras, con los precios del seed;
  - un precio cambiado es el de la opción;
  - opciones que caen si el producto se desactiva, se renombra o cambia de categoría; un sabor sin ilustración; `null`
    sin bases o sin sabores; pasos vacíos;
  - selección inicial, cambio de base (recorta o rellena sabores) y normalización de ids;
  - líneas de caja y total igual al subtotal de `quoteOrder`, y frase del helado;
  - las 26 ilustraciones son las piezas conocidas, con sus medidas reales leídas con `sharp`;
  - cada base con todo encima cabe en el escenario, y el orden de capas de cono, canasta y cristal;
  - ninguna constante de precio en los archivos del constructor;
  - `seedSiteReport`.
- **Integración:**
  - `site.test.ts`: `builderMenu()` con los ids y precios de `products`; un precio y una desactivación hechos por la ruta
    del panel cambian el menú; una categoría desactivada quita sus opciones y, sin sabores, no hay constructor;
    migración 0007 sobre datos (solo cae `whatsapp`, de 21 a 20 columnas, los demás valores y el token intactos, conteos
    de `shop_info`, `products` y `promotions` iguales, FK y `CHECK` vigentes, no-op en una base vacía); la base de
    prueba migrada no tiene la columna y el panel guarda la fila.
  - `seed.test.ts`: sobre un catálogo v1.1.0 editado, el seed crea 1 categoría, 10 productos, 4 insumos con su
    movimiento `INITIAL` y 10 recetas, deja idéntico cada producto existente y una tercera ejecución no cambia nada.
- **E2E** (`builder.spec.ts`, escritorio y Pixel 7):
  - la portada, el bento y la cabecera (el menú lateral en celular) llevan al constructor, que es noindex;
  - recorrido completo con el total igual a la suma de los precios de la API del catálogo, el número de piezas dibujadas
    y el resumen con sus 6 líneas;
  - sin textos de carrito, pedido ni cuenta, sin `<form>` y medios solo del origen propio;
  - un precio editado y un topping desactivado en el panel se ven en el constructor (y se restauran);
  - teclado: radios con flechas, checkbox con espacio, y el foco en el título del paso;
  - cada paso sin scroll horizontal y sin errores de axe;
  - con movimiento reducido, `animation: none` y transición de 0 s; con movimiento permitido, las piezas se animan;
  - la imagen fija cabe en la pantalla.
  - `responsive.spec.ts` añade `/arma-tu-helado` al recorrido sin scroll horizontal y a axe.

**Pruebas de las ilustraciones como imagen de producto.**
- Unitarias:
  - cada pieza asignada existe en `public/brand/builder/`, y ningún producto tiene foto e ilustración a la vez;
  - sabores, bases y extras llevan la misma pieza que el constructor; solo Fruta picada queda sin imagen;
  - `isIllustrationUrl` reconoce la URL en Blob y en `/uploads`, y nada más;
  - `pickHighlights` nunca elige una ilustración;
  - `seedSiteReport` imprime `imagesFilled`.
- Integración (`seed.test.ts`):
  - base nueva: cada producto ilustrado lleva su URL y el WebP almacenado;
  - sobre un catálogo sembrado como v1.1.0, con Mora con imagen puesta en el panel: se rellenan solo los NULL; la foto
    del panel, las fotos del cliente, el precio, la versión y la activación no cambian; Fruta picada sigue en NULL; otra
    ejecución no sube ni cambia nada;
  - una imagen guardada en el panel mientras el seed sube no se pisa.
- E2E (`builder.spec.ts`):
  - `/carta` muestra la ilustración de Mora, Cereza y Cono triple (`object-fit: contain`, origen propio), el marcador en
    Fruta picada y la foto de Copa Frisky aún con `cover`;
  - `expectOwnImages` y sin scroll horizontal; el panel y la caja también la muestran.
- Smoke (`production.spec.ts`, solo lectura): `/arma-tu-helado` carga, muestra un total en $ y sirve `cono-0.webp`
  desde el origen propio.

**Pruebas existentes modificadas** (ninguna se debilita):
- `tests/integration/site.test.ts`: `NOT_IN_FORM` y la prueba de la fila sembrada ya no nombran `whatsapp`, que no
  existe. Se quita la comprobación de que un guardado no la escribe: ahora la cubre la prueba de 0007, que verifica que
  la columna no existe. Las pruebas de 0006 siguen aplicando 0000–0006 y comprueban que la columna existía en ese punto.
- `tests/unit/seed-inventory.test.ts`: 47 productos en vez de 37, cada uno con su receta.

## D-039 · Pulido visual: constructor fiel al prototipo y como sección del inicio (fase 11.1) (2026-12-13)
**Contexto.** El participante pidió el 13 de diciembre una fase adicional antes de la 12, con decisiones cerradas: un
constructor fiel al prototipo (`prototypes/constructor-helados/`, sin versionar), el constructor como sección del
inicio, una portada nueva con hero de vídeo, una cabecera y un pie nuevos, y el fondo «Tarde de cielo». Se entrega en
tres pasos (A: constructor; B: portada, cabecera y pie; C: fondo), cada uno aprobado por el revisor. Esta decisión recoge
las desviaciones de D-035, D-037 y D-038.

### Entrega A · Constructor (puntos 1 y 2)
**Geometría del prototipo** (`builder-layout.ts`, puro; sustituye la pila de D-038 y la copia del recipiente al 40 %).
Se portan `layout()`, `rimClip()` y `sheenMask()` del prototipo, reescritos (no copiados) en TypeScript, en unidades
desde el suelo y escalados al escenario 4:5 como antes:
- **Canasta y copa:** 3 bolas. Las dos de abajo van dentro, lado a lado (`cx − sw + 6` y `cx − 6`), delante del
  recipiente y recortadas por su borde. La 3.ª va arriba, al centro (`low + sw × 0,45`), y recibe la salsa, los
  toppings, la corona y la cereza. Las medidas son las del prototipo: recipiente de 190 (canasta) o 196 (copa) unidades,
  bolas de 104 o 100, y la fila de abajo a 0,36 o 0,58 de la altura del recipiente.
- **Vaso:** 2 bolas. La 1.ª en el fondo (`0,05` de su altura), vista a través del cristal; la 2.ª sube `sw × 0,55` y
  asoma por el borde.
- **Cono:** proporciones de `Helados.png`: la bola mide 1,1 veces el ancho del cono, se hunde un tercio y cada bola
  sube 0,6 anchos de bola.
- Salsa, toppings, corona y cereza: los tamaños y desplazamientos del prototipo (salsa 1,12 veces la bola; toppings
  1,02 + 0,04 por cada uno; corona 0,92 y hundida un 32 %; cereza de 36 unidades).

**Máscaras CSS** (`mask` y `-webkit-mask` en línea, calculadas por funciones puras):
- `rimClipMask` (bolas de abajo): se suman tres capas. La primera es la zona por encima de la línea central del borde,
  con un borde suave de 6 unidades. La segunda es la elipse de la boca (`RIM`, medida por el prototipo para canasta,
  vaso y copa). La tercera, solo en cristal, es la silueta del recipiente (`url(/brand/builder/copa.webp)` o `vaso`),
  que deja ver la bola a través de la pared. La canasta es opaca y no lleva esa capa.
- `sheenMask` (pared delantera del vaso y de la copa, opacidad 0,35 como en el prototipo): todo lo que queda bajo la
  línea del borde menos la boca, con `mask-composite: subtract` (en WebKit, `-webkit-mask-composite: source-out`).
- **Unidades:** las capas se miden en `cqw`. El escenario es un contenedor (`container-type: inline-size`), así que las
  máscaras escalan con él igual que los porcentajes de las piezas y no hace falta JavaScript de medidas, como en D-038.
- `black` en las capas no es un color visible: una máscara solo lee el alfa.

**Sin colores nuevos.** Los fondos HEX del prototipo se cambian por tokens (`builder-styles.ts`):
- foco radial de `--brand-white` a `--brand-beige`, pasando por `color-mix` de ambos;
- mostrador de `--brand-brown-light` a `--brand-brown`, con su canto en `color-mix` de beige;
- sombra del suelo, una elipse de `color-mix(--brand-brown 45 %, transparent)` bajo la base que sigue su ancho. Es un
  `div`, no una imagen, así que no cambia el número de piezas dibujadas.

**Canasta de 3 bolas en el dominio y el seed** (la receta cambia, así que la versión sube por D-011):
- `BUILDER_BASES`: canasta con 3 bolas.
- Seed: descripción «Canasta crocante con tres bolas.» y receta con 3 bolas de 80 g (frutilla, vainilla y chocolate).
  El precio no cambia.
- En una base ya sembrada, `upgradeBasket` actúa solo si la descripción y la receta siguen **exactamente** como se
  sembraron («Canasta crocante con dos bolas.»; canasta 1, frutilla 80 y vainilla 80). Entonces:
  - cambia la descripción con un `UPDATE` condicionado a la descripción antigua;
  - añade la línea de chocolate;
  - sube `version` y avanza `updated_at`.
- Si el administrador editó la descripción o la receta, no se toca nada; un precio editado no impide el cambio y se
  conserva. Una canasta creada en esa misma ejecución ya es la nueva. Otra ejecución no hace nada.
- `pnpm seed` y `seed:prod` imprimen `basketUpgraded`.

**Etiquetas de cada bola** (`scoopPosition`, el `where()` del prototipo): en canasta y copa, «Bola 1 · izquierda»,
«Bola 2 · derecha» y «Bola 3 · arriba, al centro»; en cono y vaso, «abajo», «medio» y «arriba» (sin etiqueta si hay
una sola bola). Antes eran «Bola 1 (abajo)».

**El constructor es una sección del inicio** (desviación de D-038, que lo tenía en su propia página):
- `<section id="arma-tu-helado">` (`BuilderSection`) va justo después del hero. La portada lee el menú del constructor
  junto con el resto, en paralelo (`Promise.all`) y en cada petición.
- `src/app/arma-tu-helado/page.tsx` se borra. En `next.config.ts`, `redirects()` envía `/arma-tu-helado` a
  `/#arma-tu-helado` con un **308** permanente.
- Su título es un `h2` («Arma tu helado») bajo el `h1` de la portada, así que el título de cada paso y «Así queda tu
  helado» pasan de `h2` a `h3`.
- **Desplazamiento al ancla** (`ScrollToHash`, cliente): la sección llega en streaming después de que el navegador o el
  router intenten saltar al ancla, y antes la visita se quedaba arriba (lo encontró el e2e). Al montarse la sección, si
  el hash la nombra, se desplaza a ella de forma instantánea (nunca animada).
- Enlaces a `/#arma-tu-helado`: botón rojo de la cabecera, menú lateral, pie (`SITE_LINKS`), botón del hero y tarjeta
  del bento. `SitePage` pierde `"arma"`, y la cabecera ya no cambia su botón por «Ver la carta».
- Sin sitemap ni canonical propios: la sección hereda los de `/` (noindex, D-031).

**Pruebas** (entrega A):
- Unitarias (`ice-cream-builder.test.ts`):
  - la canasta tiene 3 bolas;
  - todas las bases caben en el escenario, y la sombra también;
  - geometría del prototipo: proporciones del cono (1,1 y 0,6), dos bolas lado a lado a la misma altura y una arriba
    entre ambas en canasta y copa, y la subida de 0,55 en el vaso;
  - las bolas de abajo llevan máscara de borde y la de arriba ninguna; solo el cristal lleva la silueta; pared
    delantera con `subtract` y opacidad 0,35 en vaso y copa, y ninguna en la canasta; orden de capas de la copa;
  - `rimClipMask` y `sheenMask` capa por capa, con valores calculados a mano, incluida una bola entera bajo el borde de
    la canasta, que solo conserva la boca;
  - `scoopPosition`;
  - `basketUpgraded` en el informe;
  - la búsqueda de constantes de precio incluye `builder-section.tsx` y `builder-styles.ts`.
- Integración (`seed.test.ts`):
  - una canasta sembrada con 2 bolas pasa a 3: descripción, receta, versión 2, precio intacto y `updated_at` mayor; otra
    ejecución no cambia nada;
  - con la descripción o la receta editadas en el panel no se toca nada.
- E2E (`builder.spec.ts`):
  - la sección es la segunda de `main`, justo tras el hero;
  - hero y bento enlazan a `/#arma-tu-helado`; la cabecera (o el menú lateral en Pixel 7) lleva desde `/carta` a la
    sección, que queda en pantalla;
  - `/arma-tu-helado` responde 308 con `Location: /#arma-tu-helado`;
  - etiquetas de las tres bolas de la copa; 2 piezas con máscara de borde, 1 con la pared, ambas con un `mask-image`
    calculado, y la sombra del suelo.
- Smoke (`production.spec.ts`, solo lectura): comprueba el 308 y el constructor dentro de `/`, con su total y
  `cono-0.webp` del origen propio.

**Pruebas existentes modificadas** (ninguna se debilita):
- `builder.spec.ts`:
  - las visitas a `/arma-tu-helado` pasan a `/#arma-tu-helado`, recargando si ya se estaba en `/`, porque cambiar solo
    el hash no recarga la página;
  - el título del paso y el del resumen se buscan como `h3` (la sección tiene su `h2`);
  - «Bola 1 (abajo)» pasa a «Bola 1 · izquierda»;
  - la prueba de navegación comprueba además el orden de las secciones, el 308 y que la sección quede en pantalla.
- `responsive.spec.ts` (sin scroll horizontal y axe): `/arma-tu-helado` pasa a `/#arma-tu-helado`, que es la portada
  con el constructor dentro.
- `ice-cream-builder.test.ts`: la prueba de capas («detrás de la pared de waffle» y la «copia tenue» al 40 %) se
  sustituye por la geometría y las máscaras del prototipo, más estrictas; `GLASS_FRONT_OPACITY` pasa a ser
  `SHEEN_OPACITY` (0,35).
- `seed.test.ts`: la prueba del catálogo v1.1.0 siembra la canasta como era entonces (2 bolas) y comprueba que se
  actualiza con su precio editado intacto; las dos pruebas que comparan el resultado completo del seed incluyen
  `basketUpgraded: false`.

### Entrega B · Portada, cabecera y pie (puntos 3 y 4)
**Portada** (en este orden; desviación de D-035, que tenía la foto, el bento y la tarjeta de contacto):
1. **Hero de vídeo a lo ancho** (`HomeHero`).
   - Reutiliza `PresentationVideo` con `variant="hero"`: el mismo póster y `preload="metadata"`, sin reproducción
     automática con movimiento reducido, y el botón de pausa (WCAG 2.2.2). El botón va abajo a la izquierda, lejos del
     WhatsApp flotante.
   - Encima, centrados: la frase del local, «La Rosinelda» con la cápsula roja, «Cada copa, una fiestita» y los botones
     «Arma tu helado» (rojo, sombra amarilla) y «Ver la carta» (amarillo, sombra roja).
   - **Velo marrón** `bg-brand-brown/75`: el peor caso, un fotograma blanco, queda como una mezcla de 75 % marrón y
     25 % blanco, y el texto blanco conserva un contraste ≥ 5:1. Sin vídeo se usa la foto del hero, y sin foto, marrón
     liso.
   - **`PillName` corregido:** antes las palabras se alineaban por el centro de su caja y la cápsula tenía relleno
     desigual, así que «Rosinelda» quedaba alto. Ahora las palabras comparten la línea base, la línea va centrada (en
     celular se parte en dos) y el relleno compensa el espacio de descendentes de Myriad, que «Rosinelda» no usa:
     `pt-[0.2em] pb-[0.08em]`. En las capturas a 1024 quedan 26 px arriba y 28 px abajo.
   - Se quitan del hero las cuatro promesas de marca y el párrafo «about», que pasa al pie.
2. **Arma tu helado** (entrega A).
3. **Promociones vigentes** (`PromotionsSection`, `id="promociones"`; sustituye al bento «Hoy en la casa», que queda
   como antetítulo).
   - Cada tarjeta lleva la imagen de la promoción o, si no tiene, una foto del cliente acorde, elegida por
     `promotionPictures` (dominio puro):
     - la foto del producto cuyo nombre aparece en el título o la descripción (sin tildes ni mayúsculas; gana el
       nombre más largo): «la segunda Copa Rosinelda» lleva la Copa Rosinelda y «Café y waffle» lleva el Waffle;
     - si no nombra ninguno, la siguiente foto destacada;
     - nunca una ilustración ni la foto del producto destacado, y sin repetir una foto mientras quede otra.
   - **Sin promociones vigentes,** el producto elegido en el panel (Copa Frisky en el seed) con su foto y su precio
     (`featured-product`). Con promociones, ese producto va el primero en la carta de abajo: la foto de la Copa Frisky
     baja del hero a las promociones o a la carta, como pidió el participante.
   - Se elimina la sección de promociones de abajo.
4. **La carta en cuatro bocados:** se mantiene, sin repetir las fotos usadas en las promociones.
5. **La tarjeta de Contacto se elimina:** su contenido pasa al pie.
- También se eliminan el bento, la sección aparte del vídeo, el goteo de chocolate y las frutas sueltas. Se borra
  `decor.tsx`, que ya nadie usaba; `public/brand/decor/frutas.webp` se conserva porque lo genera
  `scripts/prepare-images.ts`.

**Fotos pixeladas: el seed sube la variante de 1600 px** (opción b). Se descartó quitar `unoptimized` con
`images.remotePatterns` (opción a): la optimización de Next reduce y recodifica, pero no puede devolver el detalle de
una fuente de 480 px estirada a 860 px, así que no arreglaba el problema y además gastaba la cuota de transformaciones
de Hobby. La variante de 1600 px ya estaba en `assets/images/` (`prepare-images`) y pesa unos 55 KB de media.
- Producto nuevo: la foto se sube a `catalog/seed/<categoría>/<producto>-1600.webp`.
- Producto existente cuya `image_url` sigue siendo la foto sembrada de 480 px (`catalog/seed/<categoría>/<producto>.webp`):
  se sube la de 1600 px antes de la transacción y se hace un `UPDATE … WHERE image_url = <la URL antigua>`, así que una
  foto puesta en el panel, incluso mientras el seed sube, no se pisa.
- No sube `version`: la imagen no es precio, nombre ni receta (D-011). `updated_at` avanza.
- Se informa `photosSharpened`, y otra ejecución no hace nada.
- La foto antigua de 480 px queda en Blob, sin referencias, para la limpieza de huérfanos de la fase 13 (está bajo
  `catalog/seed/`).

**Cabecera** (`SiteHeader`):
- Rejilla `grid-cols-[1fr_auto_1fr]`: a la izquierda, el logo (y por debajo de lg el botón celeste del menú lateral,
  que no cambia, D-032); en el centro, la cápsula de navegación, centrada de verdad porque las dos columnas laterales
  miden lo mismo; a la derecha, un solo CTA grande «Arma tu helado» (rojo, `min-h-14`, sombra amarilla con la nueva
  tonalidad `yellow` de `pillButtonClass`).
- El botón de WhatsApp sale de la cabecera.

**WhatsApp flotante** (`WhatsAppFloat`, desde `SiteFooter`, así que solo aparece en las páginas públicas):
- Fijo abajo a la derecha, respetando el área segura.
- Fondo marrón y glifo oficial de WhatsApp en SVG con `currentColor`, en blanco: nunca verde (D-018). El icono
  `MessageCircle` deja de usarse.
- Nombre accesible «WhatsApp (se abre en otra pestaña)».
- No tapa la pausa del vídeo (abajo a la izquierda) ni el total del constructor, que en celular está arriba porque la
  imagen es fija, y en escritorio en la columna izquierda.

**Pie** (`SiteFooter`):
- A la izquierda, la marca (antetítulo, nombre del local y «about», leídos de `shop_info`) y la navegación.
- A la derecha, `<section id="contacto">` con dirección, horario, teléfono, «Cómo llegar», «Llamar», Facebook e
  Instagram. Lo que es `null` no se muestra.
- Abajo, a todo el ancho y centrado, «Sitio de demostración…».
- `#contacto` sigue existiendo en cada página pública, y el enlace «Contacto» lleva al pie del inicio.
- `mapsHref` pasa de la portada al dominio (`shop-info.ts`).

**Pruebas** (entrega B):
- Unitarias (`site.test.ts`): `promotionPictures` (imagen propia, producto nombrado sin tildes con el nombre más largo,
  sustitución sin ilustraciones ni la foto destacada y sin repetir).
- Integración (`seed.test.ts`):
  - en una base nueva, cada foto se guarda en la ruta de 1600 px y mide 1600 px de ancho (leído con `sharp`);
  - sobre una base sembrada con fotos de 480 px, y con la Copa Frisky con una foto del panel: se cambian solo las
    demás, con la versión y el precio intactos; otra ejecución no cambia nada.
- E2E nuevo (`home.spec.ts`, escritorio y Pixel 7):
  - orden de las secciones (hero, constructor, promociones, carta) y contacto solo en el pie;
  - hero con vídeo, nombre y eslogan centrados y los dos botones;
  - la cápsula, centrada a ±2 px en 1440 y 1024, y el CTA rojo con sombra amarilla; sin WhatsApp en la cabecera;
  - el botón flotante: fijo, con nombre, glifo, marrón y blanco, sin tapar la pausa (que se puede pulsar) ni el total
    del constructor al desplazarse;
  - las fotos de las promociones son del origen propio y no son ilustraciones, y «Martes de copas» lleva la Copa
    Rosinelda;
  - sin promociones vigentes, la Copa Frisky con su precio en las promociones, no repetida en la carta y sin errores
    de axe (las promociones se restauran).

**Pruebas existentes modificadas** (ninguna se debilita):
- `site.spec.ts`:
  - el contacto se busca en el pie (`contentinfo` → `#contacto`), con las mismas comprobaciones de dirección, horario
    y teléfono, más «Llamar» y «Cómo llegar»;
  - antes Facebook e Instagram aparecían dos veces (`social-*` en la tarjeta y `footer-*` en el pie), y ahora hay un
    solo enlace de cada uno en el pie, que se comprueba igual (href, nueva pestaña y `rel`);
  - WhatsApp se comprueba en el botón flotante (`whatsapp-float`) en vez de en la cabecera y la tarjeta;
  - de los ausentes se quita `social-tiktok`, que ya no existe; `footer-tiktok` sigue comprobado;
  - el producto elegido en el panel se busca donde está ahora (primero en la carta, o en las promociones), con su
    precio exacto, y aparece una sola vez (antes, cero veces en la carta porque estaba en el hero).
- `builder.spec.ts`: el enlace del bento, que ya no existe, se sustituye por el del botón de la cabecera.

### Entrega C · Fondo «Tarde de cielo» (punto 5)
- `skyAfternoonBgClass` en `site-styles.ts`:
  `linear-gradient(160deg, color-mix(sky 35 %, white) 0 %, white 45 %, color-mix(yellow 35 %, white) 100 %)`, escrito
  con `var(--brand-sky)`, `var(--brand-white)` y `var(--brand-yellow)`. Sin HEX y sin colores nuevos en `:root`.
- Se aplica al contenedor de las páginas públicas (`/` y `/carta`, `data-testid="public-page"`), en lugar de
  `bg-brand-white`. Las tarjetas siguen blancas. El panel y la caja no cambian.
- Contraste: en la peor parada, el marrón claro (texto secundario) queda en ≥ 4,5:1.
  - `brand-contrast.test.ts` lee la clase, calcula cada parada con `mixSrgb` y comprueba el marrón y el marrón claro
    con AA en cada una, además de la ausencia de HEX.
  - El e2e comprueba el degradado en `/` y `/carta` (con las paradas diluidas, nunca el token puro), las tarjetas
    blancas y que `/admin` y `/pos` no tengan ningún degradado de 160°.
  - axe sigue limpio en `responsive.spec.ts`.

**Corrección tras la revisión de B y C (CTA de la cabecera):** a 1024 px el CTA «Arma tu helado» se partía en dos
líneas y descompensaba la cabecera. Ahora lleva `whitespace-nowrap` y, entre lg y xl (`lg:max-xl:`), menos relleno,
texto `base` y sin flecha. Las columnas laterales de la rejilla pasan a `minmax(0,1fr)`, así que nada en ellas desplaza
la cápsula del centro. `home.spec.ts` comprueba, a 1024 y 1280, que el texto del CTA es una sola línea
(`getClientRects().length === 1`), que no se solapa con la cápsula y que esta sigue centrada a ±2 px.

## D-040 · Correcciones del sitio: navegación por anclas, cápsulas de título, bolas sin «Incluida» y constructor compacto (fase 11.2) (2026-12-13)
**Contexto.** Tras ver la v1.3.0, el participante pidió cuatro correcciones del sitio público. La distribución de
colores de las secciones queda para la fase siguiente; aquí no cambia ningún color.

### 1 · Navegación de la cabecera
**Causas encontradas** (reproducidas con Playwright en un servidor de producción, siguiendo `scrollY` y la posición de la
sección cada 250 ms durante 2 s):
- **«Inicio» bajaba solo hasta el constructor.** Con `cacheComponents`, el router guarda la página que se deja dentro de
  un `<Activity>` oculto. Al volver a ella, React vuelve a ejecutar sus efectos. El efecto del constructor que da el foco
  al título del paso (`moved`) tenía la marca puesta desde que el visitante avanzó un paso. Al volver, el título recibía
  el foco y el navegador desplazaba la página hasta él, con el margen de celular (`25svh + 6rem`). Por eso «ni siquiera
  llegaba del todo». Ahora la marca se borra en cuanto se usa.
- **Los enlaces con ancla desde `/carta` no llegaban.** `#promociones` se quedaba arriba (la sección llega en streaming
  después del salto del router) y `#contacto` se quedaba a medio camino (el pie crece cuando llegan sus datos).
  `ScrollToHash` solo cubría `#arma-tu-helado` y solo actuaba al montar.
- **En el menú lateral, ningún ancla llegaba desde `/`.** Al cerrarse, Radix devuelve el foco al botón del menú, y ese
  `focus()` desplazaba la página de vuelta arriba.
- En un navegador real, el cambio a Myriad (`font-display: swap`) y las imágenes mueven el diseño después del salto; en
  headless Myriad no siempre carga (D-018), así que el e2e no lo reproduce, pero el mismo mecanismo lo cubre.

**Corrección:**
- `ScrollToHash` (`scroll-to-hash.tsx`) pasa a la cabecera de cada página pública y cubre cualquier ancla. Actúa al
  montar (carga directa, llegada desde `/carta` o página mostrada de nuevo desde la caché del router), al pulsar un
  enlace con ancla de la misma página (después del router) y con `popstate` o `hashchange`.
- Mantiene el borde superior de la sección en su `scroll-margin-top` durante 4 s, cuadro a cuadro y siempre de forma
  instantánea. Así corrige el streaming, el cambio de fuente y las imágenes. Para en cuanto el visitante desplaza la
  página (rueda, toque, tecla o puntero) o cuando el ancla cambia. Una sección que no puede subir tanto (el contacto del
  pie) se queda con la página al final.
- Los enlaces sin ancla («Inicio») los resuelve el router, que va arriba.
- `NavDrawer`: al seguir un enlace, el foco vuelve al botón con `preventScroll` (`onCloseAutoFocus`). El foco no cambia
  para el teclado.
- El constructor da el foco al título del paso solo una vez por cambio de paso.
- El hero ya reservaba su alto: `min-h-[min(78svh,760px)]`, el vídeo en `absolute inset-0` y el esqueleto de carga con
  el mismo alto. El e2e lo comprueba ahora.
- **«Justo bajo la cabecera».** La cabecera no es fija (D-039), así que la sección queda en su margen de desplazamiento
  (`scroll-mt-4`, 16 px) y la tolerancia es de ±8 px. `#contacto` está al final de la página y no puede subir hasta
  ahí: el e2e acepta la página al final con la sección entera en pantalla.

### 2 · Un solo título con cápsula
- `PillTitle` (`pill-title.tsx`) es el único título con cápsula: lo usan el nombre del hero (`pill-name`), «Arma tu
  helado» (`pill-builder`) y «La carta» (`pill-carta`). Las palabras finas comparten la línea base con la palabra de la
  cápsula, como el `PillName` de D-039, que se elimina.
- **El relleno se calcula con la tinta de la palabra,** no con la caja de línea de la fuente:
  - la tinta se mide con las métricas del canvas (`actualBoundingBox*`) en la fuente de la cápsula, con su
    `letter-spacing`;
  - la línea base, con una sonda de tamaño cero;
  - con eso se ajusta el relleno de cada lado para que la tinta quede centrada, con al menos 0,16 em arriba y abajo y
    0,42 em a los lados.
- Así queda centrada con Myriad y con Open Sans, cuyas cajas de línea difieren. Un relleno fijo solo valía para una
  fuente y una palabra (en headless se ve Open Sans, D-018).
- Se vuelve a medir cuando cambia la fuente o el tamaño (`ResizeObserver`, `document.fonts`). Antes del script, la
  cápsula usa el relleno de D-039 (`pt-[0.2em] pb-[0.08em]`).
- `h2` y `h1` conservan su nombre accesible («Arma tu helado», «La carta», «La Rosinelda»): un espacio separa las
  palabras para los lectores de pantalla.

### 3 · Bolas sin «Incluida»
Las tarjetas de sabor no llevan etiqueta de precio (`unpriced` en lugar de `included`). El texto del paso ya dice que
la base incluye sus bolas.

### 4 · Constructor más compacto
No cambian la geometría ni las máscaras de D-039.
- Sección: `pt-6 pb-10 sm:pt-8 sm:pb-12` (antes `pt-10 pb-16 sm:pt-14 sm:pb-20`), título `text-4xl sm:text-5xl` y menos
  margen bajo él.
- Escenario en escritorio: `lg:h-[min(540px,calc(100svh-21rem))]` (antes `min(640px, 100svh-10rem)`). A 1440×900 caben
  el escenario, el total, los pasos y el primer paso con su «Siguiente».
- Celular: 12 px entre escenario y opciones (antes 24) y entre los pasos y la tarjeta del paso. El escenario sigue en
  `25svh`.
- Tarjetas de opción: imagen de `h-14` (antes `h-20`) o `h-11` en las bolas (antes `h-14`), `px-2 py-1.5` y `gap-1`.
  La tarjeta del paso pasa de `p-5 sm:p-7` a `p-4 sm:p-5`, y su título de `text-3xl sm:text-4xl` a `text-2xl sm:text-3xl`.

### Pruebas
- E2E nuevo, `navigation.spec.ts` (escritorio y Pixel 7, 8 pruebas por proyecto):
  - todos los enlaces de la cabecera y del menú lateral, desde `/` y desde `/carta`, medidos a 1,5 s y otra vez 1 s
    después;
  - carga directa de `/#promociones`, `/#arma-tu-helado` y `/#contacto`;
  - la regresión de «Inicio» tras usar el constructor y visitar `/carta`;
  - el alto del hero al cargar el vídeo;
  - el centrado de las tres cápsulas a ±2 px a 1440, 1024 y Pixel 7;
  - las bolas sin precio ni «Incluida»;
  - el constructor compacto.
- Los localizadores de la prueba filtran por visibles: el router mantiene oculta en el DOM la página que se dejó.
- **Pruebas existentes modificadas: ninguna.** El test de `home.spec` que localiza la línea del nombre
  (`h1 > span`) sigue valiendo con `PillTitle`.

## D-041 · Distribución de colores: propuesta B «Cielo con acentos amarillo y celeste» (fase 11.3) (2026-12-13)
**Contexto.** La fase 11.2 dejó para después la distribución de colores de las secciones (D-040). El participante eligió
el 13 de diciembre la propuesta B: el fondo «Tarde de cielo» de D-039 sigue como fondo general y las secciones se
alternan con acentos amarillos y celestes diluidos. No cambian el contenido, los textos, la navegación, el constructor
(geometría, máscaras, pasos y precios), el panel ni la caja.

**Distribución:**
1. **Franja superior** («Hecho cada día en Ibarra…»): amarilla, sin cambios.
2. **Cabecera:** blanca (`--brand-white`) a todo el ancho, con un borde inferior marrón de 3 px. El `<header>` pasa a
   ocupar todo el ancho y su rejilla `1fr auto 1fr` (D-039) va en un `div` interior con el mismo `containerClass`, así que
   la cápsula sigue centrada. Lo heredan `/` y `/carta`.
3. **Hero de vídeo:** el velo pasa de `bg-brand-brown/75` a la variable `--hero-veil`, con la misma opacidad (75 %).
   El texto sigue blanco.
4. **«Arma tu helado»:** sin banda propia, sobre el cielo, con el escenario y el panel del paso blancos. Su borde marrón
   inferior (de D-039) separa la sección de las promociones.
5. **Promociones** (`#promociones`, antes `bg-brand-beige`): banda de amarillo diluido (`bg-band-yellow`) con su borde
   inferior marrón de 3 px. Las tarjetas son blancas y todas llevan sombra marrón: antes alternaban marrón y roja. La
   tarjeta del producto destacado (sin promociones vigentes) pasa de `shadow.redLarge` a `shadow.brownLarge`, igual que el
   resto de la banda.
6. **«La carta en cuatro bocados»:** banda de celeste diluido (`bg-band-sky`, `data-testid="menu-teaser"`) a todo el
   ancho. El contenido va en un `div` interior con `containerClass`. Las tarjetas son blancas y todas llevan sombra roja:
   antes alternaban. La banda llega hasta el pie. Arriba la separa el borde de las promociones y abajo el pie marrón.
7. **Pie:** sigue marrón. El texto pasa de beige a blanco (`text-brand-white`) y los antetítulos («Heladería · Frutería
   · Cafetería», «Visítanos») de celeste a amarillo. Enlaces blancos (amarillo al pasar el puntero), «Cómo llegar»
   amarillo y «Llamar» blanco, ambos con texto marrón, y redes con borde y texto blancos.

**Bordes.** Las bandas conservan los bordes marrones de 3 px que ya tenían. No se añade un borde superior a las
promociones porque el borde inferior del constructor ya ocupa ese lugar: un `border-y` lo habría duplicado (6 px).

**Mezclas exactas** (en `:root` de `globals.css`, solo `color-mix` sobre `var(--brand-*)`; registradas en `@theme` como
`--color-band-yellow`, `--color-band-sky` y `--color-hero-veil`):
- `--band-yellow: color-mix(in srgb, var(--brand-yellow) 45%, var(--brand-white))` → `#FDEBB3`;
- `--band-sky: color-mix(in srgb, var(--brand-sky) 35%, var(--brand-white))` → `#D2EDF5`;
- `--hero-veil: color-mix(in srgb, var(--brand-brown) 75%, transparent)`: marrón con alfa 0,75.

No hay HEX, `rgb()`, `hsl()` ni `oklch()` nuevos. `:root` sigue con los 7 HEX oficiales, y la prueba comprueba que no
contiene ninguna función de color literal.

**Opacidad del velo: 75 %.** El peor caso es un fotograma blanco puro: el velo compuesto sobre blanco es la mezcla de 75 %
marrón y 25 % blanco (`#89674A`), y el texto blanco queda en **5,12:1**. Con 70 % (`#907156`) quedaría en 4,48:1, por
debajo de AA, así que 75 % es la opacidad mínima que pasa con margen entre los múltiplos de 5. El póster es un fotograma
del vídeo, más oscuro que el blanco puro, así que también pasa.

**Contrastes medidos** (`tests/unit/brand-contrast.test.ts`, mezclas calculadas como `color-mix` en sRGB):

| Pareja (texto o borde / fondo) | Ratio | Umbral |
|---|---|---|
| Marrón / amarillo diluido `#FDEBB3` | 8,83 | 4,5 |
| Marrón claro / amarillo diluido | 4,89 | 4,5 |
| Marrón / celeste diluido `#D2EDF5` | 8,56 | 4,5 |
| Marrón claro / celeste diluido | 4,75 | 4,5 |
| Rojo (puntero en «Ver la carta completa») / celeste diluido | 5,11 | 4,5 |
| Blanco / marrón (pie y botón de WhatsApp) | 10,47 | 4,5 |
| Amarillo / marrón (antetítulos y puntero del pie) | 7,26 | 4,5 |
| Marrón / amarillo («Cómo llegar») | 7,26 | 4,5 |
| Marrón / blanco («Llamar», cabecera, tarjetas) | 10,47 | 4,5 |
| Marrón claro / blanco (categoría en las tarjetas) | 5,80 | 4,5 |
| Blanco / velo del hero sobre blanco puro `#89674A` | 5,12 | 4,5 |
| Borde marrón / amarillo diluido, celeste diluido y blanco | 8,83 / 8,56 / 10,47 | 3 |

**Pruebas:**
- Unitaria (`brand-contrast.test.ts`): las dos bandas y el velo son exactamente esas mezclas, `:root` no contiene
  funciones de color literales, cada pareja de la tabla cumple su umbral y las cifras medidas, y el velo se comprueba
  sobre blanco puro (5,12:1; al 70 % fallaría).
- E2E nuevo (`home.spec.ts`, escritorio y Pixel 7):
  - en `/` y `/carta`, la cabecera es blanca, a todo el ancho y con el borde marrón de 3 px, la franja sigue amarilla, y
    el pie es marrón con texto blanco y antetítulo amarillo;
  - en `/`, el velo es marrón con alfa 0,75 y el constructor no tiene fondo propio (el paso sigue blanco);
  - las promociones van sobre `#FDEBB3` con tarjetas blancas y sombra marrón, y el teaser sobre `#D2EDF5` con tarjetas
    blancas y sombra roja;
  - el teaser llega al pie.
  - Los colores calculados se leen como `rgb()` o `color(srgb …)` (la forma en que Chrome da un `color-mix`), con
    ±1 de tolerancia por canal.
- axe (con `color-contrast`) sigue limpio en `responsive.spec.ts`: `/`, `/carta` y `/#arma-tu-helado`, en escritorio y
  Pixel 7.

**Pruebas existentes modificadas: ninguna.** Ninguna prueba miraba `bg-brand-beige` ni la sombra alterna.
`navigation.spec.ts` (F11.2) pasa sin cambios.

## D-042 · Barra lateral del personal en `/admin` y `/pos` (fase 11.4) (2026-12-13)
**Contexto.** La cabecera del panel tenía scroll horizontal y no mostraba sus 8 enlaces (`ADMIN_NAV`). El participante
pidió una barra lateral izquierda, también en la caja. No cambian el sitio público, las páginas del personal, la
autorización (cada página sigue comprobando el acceso, D-020) ni la decisión de mostrar «Panel» en la caja, que sigue
siendo `can(role, "admin.access")` (D-036).

**Comportamiento por ancho** (`StaffShell`, `src/components/staff/staff-shell.tsx`):
1. **Escritorio (≥ 1280 px):** barra desplegada (256 px) con logo, nombre del área, enlaces con icono y, al pie, nombre,
   rol y «Salir». El botón de plegado (`PanelLeftClose`/`PanelLeftOpen`, con `aria-expanded` y `aria-controls`) la deja
   en solo iconos (72 px). La elección se guarda en `localStorage` (`staff-sidebar`).
2. **Tableta horizontal (1024–1279 px):** empieza plegada para dejar sitio a la cuadrícula y al carrito de `/pos`. Se
   puede desplegar, pero solo durante la visita: al recargar vuelve a plegarse.
3. **Celular y tableta vertical (< 1024 px):** sin barra fija. Una barra superior mínima (logo, nombre y rol, «Salir» y
   ☰) abre los mismos enlaces en el cajón de Radix de D-032, ahora desde la izquierda (`side="left"`). Esc y tocar fuera
   cierran. Al cerrar por cualquier vía, el foco vuelve al ☰ con `preventScroll`, de modo que la página no salta. Antes,
   esto solo pasaba al seguir un enlace (D-040). El sitio público hereda el cambio sin efecto visible.
4. El contenido ocupa el resto. Desde 1024 px tiene su propio scroll vertical (`main` con `overflow-y-auto` dentro de un
   marco de `100svh`), y la barra no se mueve. Por debajo, la página desplaza la ventana y la barra superior es
   `sticky`. Las tablas anchas conservan su scroll dentro de su caja. Al imprimir, el marco vuelve a ser un bloque normal y
   la barra se oculta, así que el ticket de D-029 no cambia.

**Sin parpadeo al cargar.** El ancho se decide en CSS con la variante `sidebar-collapsed` de `globals.css`, a partir de
dos atributos de `<html>`: `data-staff-sidebar="collapsed"` (la elección del escritorio) y
`data-staff-sidebar-tablet="expanded"` (la tableta desplegada). Un `<script>` en línea dentro del marco, antes de la
barra, lee `localStorage` y pone el atributo mientras se analiza el HTML, antes de pintar. Al entrar por navegación de
cliente, donde ese script no se ejecuta, lo aplica un `useLayoutEffect` del botón de plegado. `<html>` lleva
`suppressHydrationWarning` porque ese atributo puede existir antes de hidratar. El marco sigue siendo estático
(prerenderizado): leer una cookie lo habría vuelto dinámico.

**Enlaces.** `NavItem` gana `icon`, el nombre de un icono de `lucide-react`. Va por nombre porque los elementos pasan de
servidor a cliente y no pueden llevar componentes: Panel `LayoutDashboard`, Catálogo `IceCreamCone`, Inventario `Boxes`,
Facturas `ReceiptText`, Sitio `Globe`, Promociones `BadgePercent`, Ajustes `Settings` y Caja `Store`. Los iconos son
decorativos (`aria-hidden`). Con la barra plegada, el texto queda como nombre accesible (`sr-only`) y aparece como
tooltip de Radix a la derecha, al pasar el puntero o con el foco de teclado. El enlace activo lleva `aria-current="page"`.
Al pie, plegada, las iniciales sustituyen al nombre, que sigue disponible para los lectores de pantalla, y «Salir» queda
solo con su icono.

**El cajero no ve el panel (corrección de la revisión).** Un cajero que abría `/admin` a mano veía, junto a «Acceso
denegado», las 8 secciones del panel en la barra. Ya pasaba con la cabecera vieja, pero con la barra lateral se notaba
mucho más, y contradecía D-036. No era un agujero de seguridad, porque cada página valida con el DAL.
- El marco de `/admin` usa ahora `adminNavFor(role)` (`nav-items.ts`): `ADMIN_NAV` si `can(role, "admin.access")` y, si
  no, `posNavFor(role)`, que da al cajero «Caja» y «Facturas». Decide la política, nunca una comparación de rol
  (D-020).
- La navegación se resuelve en la parte que ya lee la sesión (`RoleNav`, dentro de su `Suspense`). El fallback
  prerenderizado del panel queda vacío (`nav={[]}`), así que ningún enlace del panel parpadea antes de leer la sesión.
- El logo y el nombre del área enlazan a la primera sección del rol (`HomeLink`): `/admin` para el administrador y
  `/pos` para el cajero. Hasta leer la sesión, el logo se muestra sin enlace.
- `StaffShell` recibe `home` explícito en lugar de deducirlo de `nav[0]`.
- Unitaria (`staff-nav.test.ts`): `adminNavFor` da las 8 secciones al administrador y al cajero ningún enlace a
  `/admin`, para cada rol según `can()`.
- E2E (`staff-sidebar.spec.ts`):
  - a 1440, 1280, 1024 y 768 px, el cajero en `/admin` ve «Acceso denegado» con solo «Caja» y «Facturas», y no queda en
    el DOM ningún `a[href^="/admin"]` (ni en la barra, ni en la barra superior, ni en un fallback);
  - en Pixel 7 pasa lo mismo con el cajón abierto;
  - el administrador sigue viendo las 8 secciones en `/admin/inventario`, en escritorio y en Pixel 7;
  - como el fallback del panel ya no trae enlaces, el lector de etiquetas de la prueba espera al primer enlace que llega
    por streaming.

**Colores.** La barra usa los tokens `--sidebar-*` que ya existían, derivados de `--brand-*`, y ya cubiertos por
`brand-contrast.test.ts`:
- fondo marrón y texto blanco (10,47:1);
- enlace activo amarillo con texto marrón (7,26:1);
- puntero sobre marrón claro con texto blanco;
- anillo de foco amarillo.

El logo va sobre una pastilla blanca. No hay colores nuevos.

**Pruebas:**
- E2E nuevo (`staff-sidebar.spec.ts`), con administrador y cajero:
  - a 1440, 1280, 1024 y 768 px en el proyecto de escritorio, y en Pixel 7, cada sección se sigue desde la barra o el
    cajón y la página no tiene scroll horizontal. Son 8 secciones del panel y 3 de la caja para el administrador, y 2
    para el cajero;
  - el marco corresponde al ancho: desplegado en 1440 y 1280, plegado en 1024 y cajón en 768. El nombre y el rol están
    visibles en todos los anchos, y la caja lleva `aria-current`;
  - a 1440 y 1280, plegar y desplegar. La elección se conserva tras recargar, y el ancho medido en `DOMContentLoaded`
    (antes de hidratar) ya es el correcto. También se comprueba el tooltip;
  - a 1024, empieza plegada, se despliega y vuelve a plegarse al recargar;
  - a 768 y en Pixel 7, el cajón: Esc y clic fuera lo cierran, el foco vuelve al ☰ y `scrollY` no cambia. Al seguir un
    enlace, se llega a la sección con el foco en el ☰;
  - axe limpio con la barra desplegada, plegada (también sobre `/pos`) y con el cajón abierto.

**Pruebas existentes modificadas** (solo localizadores; ninguna aserción se debilita):
- `auth.spec.ts` (2 líneas) y `catalog.spec.ts` (4 líneas): `getByTestId("user-name")` y `getByTestId("user-role")`
  pasan a `.filter({ visible: true })`. **Motivo:** el nombre y el rol están ahora en la barra lateral y en la barra
  superior del celular, y siempre hay una de las dos oculta con `display: none`. El localizador estricto encontraba dos
  elementos. Se sigue exigiendo el nombre y el rol visibles con el texto exacto, como ya hacía `pos-nav.spec.ts`.
- `auth.spec.ts`, el localizador `logo()`: `getByTestId("brand-logo").first()` pasa a
  `.filter({ visible: true }).first()`. **Motivo:** en el marco hay ahora dos logos, el de la barra lateral y el de la
  barra superior. En Pixel 7, el primero del DOM es el de la barra lateral, oculta, y la prueba fallaba en el celular. Se
  sigue exigiendo un logo visible.
- `home.spec.ts`, la prueba de colores de D-041 (estabilizada, petición de la revisión). **Motivo:** falló de forma
  intermitente con `boundingBox()` nulo en `menu-teaser` o `contentinfo`. Mientras la página llega por streaming, o
  cuando el router oculta la página que se deja, hay en el DOM una segunda copia oculta, y el localizador tomaba esa.
  Además, la distancia entre el teaser y el pie se medía antes de que la maquetación se asentara (7,5 px en una
  ejecución).
  - La cabecera, el pie y el teaser pasan por un `onlyVisible()`: `.filter({ visible: true })`, `toHaveCount(1)` y
    `toBeVisible()` antes de medir.
  - La distancia del teaser al pie se mide con `expect.poll`, con la misma cota de 1 px.
  - No se relaja ninguna aserción de color ni de posición. Con `--repeat-each=10` pasa 20 de 20 (escritorio y Pixel 7);
    antes fallaba 8 de 8 contra la misma base.
- `vibe.spec.ts`, la prueba del cajón del personal: tras el login como administrador, se añade
  `await staffNavSettled(page)` antes de abrir el ☰, igual que ya hacía con el cajero en `/pos`. **Motivo:** con
  `adminNavFor`, los enlaces del panel llegan por streaming con la sesión, como los de la caja. La prueba pulsaba el ☰
  del fallback justo antes de que React lo sustituyera, y el cajón no llegaba a abrirse (falló una vez en Pixel 7).
  Las aserciones no cambian.
- `pos-nav.spec.ts`, `navigation.spec.ts`, `responsive.spec.ts` y `e2e/support/nav.ts` pasan sin
  cambios. El ☰ sigue siendo `nav-drawer-trigger`, y los enlaces siguen en una navegación «Secciones».

## D-043 · Usuarios y acceso: gestión de usuarios, contraseña temporal, «Mi cuenta» y límite de intentos con HMAC (fase 11.5) (2026-12-13)
**Contexto.** Existían los roles ADMIN y CASHIER (D-020) y `users.active`, pero ninguna pantalla para gestionar usuarios:
debió estar desde la fase 1. Decisiones del participante (13 dic): contraseña temporal generada y mostrada una sola vez,
con cambio obligatorio en el primer acceso; los usuarios nunca se borran, solo se desactivan; «Mi cuenta» para todos;
límite de intentos de login.

**Migración `0008_users_must_change_password_login_attempts`, solo aditiva (expand/contract, D-037).**
- `users.must_change_password INTEGER NOT NULL DEFAULT 0` con `CHECK IN (0, 1)`, por `ALTER TABLE … ADD COLUMN`
  **escrito a mano**. drizzle-kit proponía reconstruir `users` (tabla nueva, copia, `DROP TABLE users`, renombrar), y
  su `INSERT … SELECT` leía `must_change_password` de la tabla vieja, donde aún no existe: habría fallado, y además
  tocaba la tabla a la que apuntan `sessions`, `sales` y el resto. El snapshot de drizzle sí describe la restricción;
  `drizzle-kit generate` posterior confirma que no hay deriva («No schema changes»).
- Tabla `login_attempts` (`id`, `key_kind` `'email'|'ip'`, `key`, `at`, `success`), con `CHECK` de tipo, de 64 hex y
  de booleano, e índices `(key_kind, key, at)` (el que usa la consulta, comprobado con `EXPLAIN QUERY PLAN`) y `(at)`
  (la poda).
- `login_failures` (D-034) queda **obsoleta** en el esquema: v1.4.0 ni la lee ni la escribe, pero v1.3.3 la usa entre
  `db:migrate:prod` y el despliegue. **Pendiente (contract):** una migración posterior al release v1.4.0 la borra.
- Los usuarios existentes y los del seed quedan con `must_change_password = 0`; el seed no cambia y sigue idempotente.

**Ensayo de la migración (nunca contra Turso).** Copias de solo lectura (`sqlite3 … ".backup"` con `mode=ro`) de dos bases
locales que estaban en 0007, en el scratchpad de la sesión, con el migrador de drizzle-orm sobre la carpeta `drizzle/`:
- copia de `data/e2e.db` (2 usuarios, 944 sesiones, 126 ventas y facturas, 4 filas en `login_failures`): 8 → 9
  migraciones en 5 ms;
- copia de `data/f114.db` (2 usuarios, 44 sesiones): 8 → 9 en 12 ms.
En las dos: usuarios, sesiones, ventas, facturas y `login_failures` con los mismos recuentos; ambos usuarios con
`must_change_password = 0`; `PRAGMA foreign_key_check` vacío e `integrity_check` «ok»; un `INSERT` como el de v1.3.3
(sin la columna nueva) funciona y deja 0; `UPDATE … = 2` falla con `users_must_change_password_bool`; repetir la
migración no hace nada (sigue en 9). La migración la aplica el revisor en el release.

**Límite de intentos (rehace D-034).**
- Mismos umbrales: **5 fallos en 15 minutos por correo** y **20 por IP** bloquean esa clave hasta que los fallos que lo
  causaron salen de la ventana, es decir, 15 minutos (`lockedForMs`). Ventana semiabierta: a los 15 min − 1 ms sigue
  bloqueado; a los 15 min y a los 15 min + 1 ms ya no.
- **Mensaje genérico:** bloqueado, el login responde el **mismo 401 `INVALID_CREDENTIALS` «Correo o contraseña
  incorrectos.»** que un fallo normal, sin `Retry-After`. Sustituye al 429 de D-034, que delataba el bloqueo (y, al
  existir el correo o no, nada; pero sí que alguien lo estaba atacando). Para que tampoco lo delate el tiempo, paga una
  verificación scrypt contra un hash ficticio; la contraseña real nunca se comprueba mientras dura (ni la correcta) y el
  intento bloqueado no se registra. Se retiran `TooManyLoginAttemptsError` y el tipo de error 429.
- **Historial con resultado:** cada intento no bloqueado inserta una fila por correo y otra por IP con `success`. Un
  login correcto **no borra nada**: reinicia la cuenta del correo (solo cuentan los fallos posteriores a su último
  éxito, `countedFailures`) y no la de la IP, así que no borra el historial de fallos de otra IP ni desbloquea una IP
  que prueba otras cuentas. Las filas de más de 15 minutos se purgan al escribir.
- **HMAC en lugar de SHA-256 (R7):** `key` = HMAC-SHA-256 de `<tipo>:<valor>` con una clave derivada por HKDF-SHA-256
  (`info` «rosinelda/login-attempts/v1») de una **variable nueva, `AUTH_SECRET`**. Con el SHA-256 simple de D-034 una
  tabla filtrada se invertía probando las ~4 000 millones de IPv4. También el correo va con HMAC: un correo mal tecleado
  puede ser otra cosa (a veces la contraseña). No había un secreto del servidor reutilizable: `TURSO_AUTH_TOKEN` es una
  credencial de la base (rotarla no debería tocar esto) y no existe con `file:`.
- **`AUTH_SECRET`:** al menos 32 caracteres (`openssl rand -base64 32`). En Vercel producción (`VERCEL_ENV=production`)
  `instrumentation.ts` impide arrancar sin ella o si es corta, como el token de Blob (D-022), con un mensaje que nombra
  la variable y nunca su valor. **Nunca hay un valor por defecto en producción**: si faltara en tiempo de ejecución,
  `resolveAuthSecret` lanza el mismo error. Fuera de producción (local, e2e, un preview sin ella) cada proceso usa una
  aleatoria de 32 bytes: el límite dura lo que el proceso, suficiente fuera de producción. El participante la añade en
  Vercel (Production, y otra distinta en Preview) antes del release.
- **IP:** el primer valor de `x-forwarded-for`, que Vercel sobrescribe «to prevent IP spoofing», y **solo en Vercel**
  (`VERCEL=1`). Fuera de Vercel nadie reescribe la cabecera: un cliente podría inventarse una IP para esquivar el límite
  o bloquear la de otro, así que se ignora y rige solo el límite por correo. Antes se leía primero `x-real-ip` (D-034).
- **Reloj** inyectable (`clock.now()` del servicio), como en D-034.

**Gestión de usuarios.**
- Permiso nuevo **`users.manage`**, solo ADMIN, con su `ACTION_LABEL`; la matriz completa son ahora 16 acciones × 2 roles
  (`policy.test.ts`).
- **`/admin/usuarios`** (enlace «Usuarios», icono `UsersRound`, en `ADMIN_NAV` entre Promociones y Ajustes): lista
  nombre, correo, rol, estado y «Debe cambiar la contraseña», activos primero. Crear (nombre, correo, rol), editar
  nombre y rol (el correo no: `UpdateUserSchema` estricto lo rechaza), desactivar y reactivar, restablecer contraseña
  (con confirmación, porque cierra sus sesiones).
- **Rutas:** `GET`/`POST /api/users`, `PATCH /api/users/[id]` (`name`, `role`, `active`), `POST
  /api/users/[id]/password-reset`, todas con `requirePermission("users.manage")`, Zod estricto y `handleRoute`; un cajero
  recibe 403 por `fetch` directo. Las respuestas llevan `Cache-Control: no-store`.
- **Contraseña temporal:** la genera el servidor (`generateTemporaryPassword`, dominio puro, con `crypto.randomInt` en
  producción): 14 caracteres de un alfabeto de 55 sin ambiguos (`0 O o 1 l I i`), unos 81 bits. Se guarda solo con scrypt
  y `must_change_password = 1`, y aparece **una sola vez**: en la respuesta del `POST` que la crea (o del
  restablecimiento). No va en logs, URL ni respuestas posteriores (`GET /api/users` no la trae, la prueba lo comprueba).
  En la UI vive solo en el estado del aviso, con «Copiar» y «Listo», que la descarta.
- **Salvaguardas (dominio puro, `user-safeguards.ts`):** nadie se desactiva ni se cambia el rol a sí mismo, y siempre
  queda al menos un ADMIN activo (no se desactiva ni se degrada al último). Además, **nadie restablece su propia
  contraseña desde la lista**: cerraría su propia sesión; para eso está «Mi cuenta». Responden 409 con el código
  (`SELF_DEACTIVATION`, `SELF_ROLE_CHANGE`, `SELF_PASSWORD_RESET`, `LAST_ACTIVE_ADMIN`).
- **Concurrencia (D-019, D-027):** cada escritura es una UoW (`BEGIN IMMEDIATE`) que relee dentro de la transacción al
  usuario afectado, el número de otros administradores activos y **al propio actor** (activo y con `users.manage`).
  Con dos administradores que se desactivan a la vez, el segundo en escribir ve que el primero ya lo desactivó (403) o
  que no quedaría ningún administrador (409); probado por la ruta y por el servicio. El hash scrypt se calcula antes de
  la transacción para que esta sea corta.
- Desactivar borra las sesiones del usuario en la misma transacción (antes solo dejaban de resolverse, D-020);
  restablecer también.

**Primer acceso y «Mi cuenta».**
- Con `must_change_password = 1`: el login devuelve `redirectTo: /cuenta/contrasena` («Elige tu contraseña»);
  `getPageAccess` redirige allí desde cualquier página del personal; `requireUser`, `requireRole` y `requirePermission`
  responden **403 `PASSWORD_CHANGE_REQUIRED`**, salvo donde se pide explícitamente `requireUser({
  allowPendingPasswordChange: true })`: `GET /api/auth/session` y `PUT /api/account/password` (la meta-prueba de guardias
  sigue viendo `requireUser(`). El marco no ofrece secciones mientras tanto. «Elige tu contraseña» no pide la temporal
  otra vez (acaba de usarse para entrar); la nueva **no puede ser igual** a la actual, comprobado contra su hash. Al
  guardarla, `must_change_password = 0`, se cierran las demás sesiones del usuario y se va a la caja o al panel.
- **«Mi cuenta» (`/cuenta`)**, para administrador y cajero: enlace al pie de la barra lateral (en el celular, un botón de
  icono con nombre accesible junto a «Salir»). Muestra nombre, correo y rol y cambia la propia contraseña **pidiendo la
  actual** (422 en `currentPassword` si no coincide); cierra las demás sesiones y conserva la actual. El marco de
  `/cuenta` usa la navegación del rol (`adminNavFor`). `/cuenta` entra en el `matcher` de `proxy.ts`, lleva `noindex` y
  se añade a los `Disallow` de `robots.txt` como las otras áreas del personal.
- **Contraseñas:** de 10 a 128 caracteres contados en puntos de código, sin otras reglas de composición
  (`password-rules.ts`). Los usuarios del seed conservan su contraseña aunque tenga menos (el seed sigue pidiendo 8).

**Detalle pendiente de la F11.4.** El nombre del marco de `/admin` sigue al rol igual que los enlaces: `adminAreaFor`
(«Administración» con `admin.access`, si no «Caja»), resuelto dentro del `Suspense` que ya lee la sesión (`RoleHomeLink`).
Hasta leerla, el logo se muestra sin enlace y sin nombre, así que un cajero nunca ve «Administración».

**Límites aceptados.** Como en D-034, peticiones simultáneas pueden pasar la comprobación antes de que se registre el fallo
de la otra (exceso acotado por la concurrencia), y un atacante puede bloquear 15 minutos una cuenta conocida. Fallar
la contraseña actual en «Mi cuenta» no cuenta para el límite: exige una sesión válida de esa misma cuenta.

**Pruebas existentes modificadas** (ninguna aserción se debilita):
- `tests/integration/login-throttle.test.ts` y `tests/unit/login-throttle.test.ts`: reescritas. **Motivo:** el
  participante pidió el mensaje genérico, así que el bloqueo ya no es 429 con `Retry-After`; ahora se exige que la
  respuesta bloqueada sea **idéntica** a un fallo (estado, código, mensaje y sin `Retry-After`), además de lo que ya se
  comprobaba (apertura exacta, sin verificar la contraseña real, aislamiento por correo, correos inexistentes, IP en
  20, sin reinicio de IP por éxito). La tabla y las claves cambian a `login_attempts` con HMAC; la IP llega por
  `x-forwarded-for` con `VERCEL=1`. Se añaden RBVA 19/20 por IP, 15 min + 1 ms, el historial de otra IP intacto tras un
  éxito y que `login_failures` ya no se escribe. Se quitan las pruebas de `TooManyLoginAttemptsError` (la clase ya no
  existe).
- `tests/integration/auth.test.ts`: el usuario devuelto por el login incluye `mustChangePassword: false`.
- `tests/unit/policy.test.ts`: la matriz gana la fila `users.manage` y una prueba de navegación tras el login.
- `tests/unit/staff-nav.test.ts`: el administrador tiene 9 secciones (antes 8), con «Usuarios»; se añade `adminAreaFor`.
- `tests/integration/schema-constraints.test.ts` y `helpers/rows.ts`: fila válida de `login_attempts` y casos de sus
  `CHECK` y del de `must_change_password` (la meta-prueba exige un caso por cada `CHECK`).
- `tests/unit/seo.test.ts` y `e2e/site.spec.ts`: `/cuenta` entre los `Disallow`.
- `e2e/staff-sidebar.spec.ts` y `e2e/vibe.spec.ts`: «Usuarios» en la lista de secciones del panel; en el primero, además,
  el cajero en `/admin` no ve el texto «Administración» y el nombre del marco es «Caja».
- `scripts/e2e-db.ts` vacía `login_attempts` de la base del e2e al prepararla: la prueba de credenciales erróneas de
  `auth.spec.ts` falla dos veces por ejecución con el administrador sembrado, y tres ejecuciones seguidas lo habrían
  bloqueado.

**Pruebas nuevas:** `tests/unit/users.test.ts`, `tests/integration/users.test.ts`, el bloque de la 0008 en
`tests/integration/migrations.test.ts` y `e2e/users.spec.ts` (detalle en TEST_PLAN, fase 11.5).

## D-044 · Responsive, esqueletos, README con mockups y QR de turno (fase 11.6) (2026-12-13)

- **QR de turno (anexo).** Al final del ticket, «Turno N.º XX» = secuencia de la factura módulo 100 con 2 cifras
  (`turnNumber`, sin migración; la 100 da «00»). El QR (paquete `qrcode`) se dibuja en el servidor como un solo
  `<path>` SVG en `currentColor`; codifica «Rosinelda · Turno XX · Factura … · Código de demostración». En impresión
  mide 30 mm y sale en negro como el resto del ticket. Lo ven `/pos/facturas/[id]` y `/admin/facturas/[id]`.
- **Esqueletos del sitio.** `src/components/site/site-skeletons.tsx`: `HomeSkeleton` (portada, constructor,
  promociones y 4 tarjetas) y `CartaSkeleton` (título, buscador, categorías, tarjeta de visita y 6 tarjetas), con
  alturas reservadas, `aria-busy` y pulso solo con `motion-safe`. Los usan el `Suspense` interno de cada página y los
  `loading.tsx` de `/` y `/carta`. El inicio pasó a `src/app/(home)/` (grupo de rutas, misma URL) para que su
  `loading.tsx` no se aplique a `/login` ni a otras rutas sin el suyo.
- **Responsive.** Recorrido automático de `/`, `/carta`, `/login`, `/admin` y sus 8 secciones, `/cuenta`, `/pos` y
  `/pos/facturas` a 360, 768 y 1024 (admin y cajero): ningún elemento desborda ni hay scroll horizontal. Único
  arreglo: la franja amarilla (`site-band`) pasa de `<div>` a `<aside aria-label="Horario">`, landmark para el aviso
  `region` de axe, con el mismo aspecto.
- **Mockups del README.** `pnpm screenshots` (`scripts/screenshots.ts`, fuera de CI): copia `data/f114.db` (fotos en
  `public/uploads`; el Blob da 403 a Chrome sin interfaz) a `data/mockups.db`, la migra, fija contraseñas propias solo
  en la copia, vende un producto con la tarjeta demo para el ticket y enmarca cada pantalla en marcos genéricos
  HTML/CSS (grises solo en el script). Salida WebP en `docs/screenshots/`.
- Pruebas: unitaria del número de turno y del texto del QR; `invoices.spec` comprueba el turno y el SVG del QR en el
  detalle y en impresión.
- Pruebas existentes modificadas: `seo.test` lee la portada en su nueva ruta `(home)/page.tsx` (mismas aserciones).
  `site.spec` fallaba en `dev` desde la v1.3.4 (6 pruebas: el mapa del pie es un `<iframe>` y el ayudante prohibía
  todos): ahora admite solo el `iframe[data-testid=shop-map]` y exige que su `src` sea exactamente
  `SHOP_LOCATION.embedUrl`; cualquier otro `iframe`, `embed` u `object` sigue fallando.

## D-045 · Anexo: gráficos de ventas y helado del día (fase 12) (2026-12-13)

- **Gráficos en `/admin`** (solo ADMIN), los primeros bajo el selector de día: total, tickets y ticket promedio;
  tickets por hora de 09:00 a 19:00 (barras; lo vendido fuera del horario se suma a la primera o la última barra) y
  los 8 más vendidos por unidades (barras horizontales). Rango «Día / 7 días» con `?rango=7d` (los 7 días que
  terminan en el día elegido). Agregación SQL sobre ventas COMPLETED (`hourlySales`, hora local con desfase fijo
  UTC−5). Sin librería: divs con `var(--brand-*)` y `color-mix`; `role="img"` con `aria-label` que resume los datos.
- **Valores de demostración.** Con menos de 10 facturas reales en el rango, `demoCharts` dibuja una serie
  determinista calculada en el código (pico a las 15:00, sabores y copas del catálogo alternados, ×7 en la semana)
  bajo la etiqueta «Valores de demostración». Nunca se escribe en ninguna base: la secuencia de facturas no se mueve.
- **Helado del día.** Migración **0009 solo aditiva**: `shop_info.daily_product_id` (FK a products) y `daily_note`.
  Se elige en el panel (sabores o copas a la venta, texto opcional de 120 caracteres, «Quitar») vía
  `PUT /api/site/daily` con el permiso `site.manage`; solo toca esas dos columnas, así que no mueve el token
  `updated_at` del formulario del sitio. La portada lo muestra entre el constructor y las promociones, con foto o
  ilustración, nombre y precio vigente; sin elección o con el producto inactivo no muestra nada. La portada se lee en
  cada petición (`connection()`), sin caché que invalidar. El seed elige «Copa Amor» solo si el campo está NULL.
- Pruebas: unitarias de `hourlyBuckets`, `demoCharts` (determinista, pico) y del umbral de `resolveCharts`;
  `e2e/annex.spec.ts` (los dos gráficos, el rango y el helado del día en la portada). Pruebas existentes
  modificadas: `schema-constraints` cuenta 25 claves foráneas (antes 24) y `site.test` deja las dos columnas nuevas
  fuera del cuerpo del formulario y comprueba el helado del día sembrado.

## D-046 · Reposición sugerida (fase 12b) (2026-12-13)

- Cada insumo de la alerta «Stock bajo» (panel e inventario) muestra cuánto reponer y por qué, p. ej. «Reponer
  1,700 g: el consumo de 7 días es de 2,450 g y el mínimo es 800 g».
- Regla pura `suggestRestock` (`inventory/domain/restock.ts`): consumo diario = consumo neto de venta de 7 días ÷ 7;
  objetivo = máx(2 × mínimo, consumo diario × 7); sugerida = objetivo − stock, redondeada hacia arriba a 100 (g, ml)
  o a 1 (u.), nunca negativa. Sin ventas, objetivo = 2 × mínimo. El doble del mínimo deja margen sobre el umbral.
- Consumo en SQL (`saleConsumption`): SALE_OUT menos VOID_RETURN (una venta anulada devuelve sus insumos) agrupado
  por insumo, en los 7 días de Ecuador que terminan hoy según el reloj de la base, como el panel. Sin migración.
- «Registrar entrada» abre la ficha del insumo con `?reponer=N` y la cantidad precargada, solo mientras siga bajo
  (así la recarga tras el ingreso no ofrece la misma entrada dos veces).
- Pruebas: unitarias de la regla (sin ventas, con ventas, sobre el objetivo, redondeo) e integración del borde de la
  ventana. Ninguna prueba existente modificada.

## D-047 · Pantalla de cocina mínima (fase 12c) (2026-12-13)

- **0010, solo aditiva y escrita a mano:** `sales.kitchen_status` TEXT NOT NULL DEFAULT 'DELIVERED' con CHECK
  (PREPARING, READY, DELIVERED) en un solo `ALTER TABLE ADD COLUMN`. drizzle-kit generaba la reconstrucción entera de
  `sales` (por el CHECK), que borraba el trigger `sales_no_delete` de la 0001; por eso se reemplazó. El default deja
  fuera de cocina a las ventas anteriores; el checkout fija PREPARING en las nuevas.
- **Dominio** (`kitchen/domain/kitchen.ts`): PREPARING → READY → DELIVERED, solo hacia delante y de un paso.
- **API** `PATCH /api/kitchen/:saleId` `{ status }`, permiso nuevo `kitchen.manage` (ADMIN y CASHIER). UPDATE
  condicional al estado leído: un toque repetido o simultáneo da 409 `KITCHEN_STATUS_CHANGED`; saltar un paso, 422;
  venta anulada o inexistente, 404.
- **/pos/cocina** (enlace «Cocina» en la caja y el panel): tres columnas («En preparación», «Listo», «Entregado
  (últimas 10)») de las ventas COMPLETED de hoy (día de Ecuador, reloj de la base), apiladas en celular; tarjeta
  con «Turno N.º XX» (`turnNumber`), líneas y hora; botón de 48 px; `router.refresh()` cada 5 s, sin websockets.
- Pruebas: unitarias de la máquina; integración (nace PREPARING → READY → DELIVERED, 409 simultáneo y repetido, 422
  al saltar, anulada fuera de la lista); `e2e/kitchen.spec.ts`. Pruebas existentes modificadas: la matriz de
  permisos (`kitchen.manage`), las listas de enlaces de `staff-nav`, `pos-nav`, `vibe` y `staff-sidebar` (nuevo
  «Cocina») y un caso del CHECK nuevo en `schema-constraints`.
- Arreglo de la fase 12 (D-045): el gráfico «más vendidos» era un `<ol role="img">` con `<li>`; axe marca
  `listitem` (el rol img quita el de lista), lo que rompía `staff-sidebar.spec` con el panel abierto. Ahora son `<div>`.
