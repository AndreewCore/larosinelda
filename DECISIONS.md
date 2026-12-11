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

## D-018 · Identidad visual oficial: logo SVG, paleta de 7 colores y Open Sans (2026-12-11)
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
- Tipografía: Myriad Pro es comercial (Adobe) y no hay licencia web, así que **no se publica** (el `.otf` queda en
  `assets-source/`, ignorado). Open Sans con `next/font/google` (coherente con D-005) en títulos, menús, botones y
  texto. «Rosinelda» solo aparece como parte del logo, nunca como fuente.
- Logo: `public/brand/rosinelda-logo.svg`, copia byte a byte del SVG entregado (sin optimizar: conserva su
  manifiesto de procedencia C2PA, que cualquier reescritura invalidaría; 98 KB). `<BrandLogo/>` es el único
  componente que lo muestra, con texto alternativo accesible.
- Materiales fuente (PDF, `.otf`, vista previa JPEG, zips) en `assets-source/`; nunca se versionan.

**Diferencia con las bases.** La guía oficial del cliente trae 7 colores, no 3. Se usa la guía porque es la
fuente de la marca; si el Vibe Pack revelado en la inauguración trae 3 HEX distintos, se reconcilia en la fase 8 y
se documenta aquí. La micro-interacción queda **pendiente** en `src/components/brand/interaction/` (fase 8): no
se inventa antes de conocerla.

**Consecuencias.** R11 pasa a «logo SVG + paleta oficial + micro-interacción». Cualquier color nuevo debe salir de
estos tokens; la prueba de contraste falla si aparece un HEX fuera de la paleta en `:root`.
