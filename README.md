# La Rosinelda

Sistema de gestión (POS, pagos simulados, facturación interna, inventario, panel) y sitio promocional para
la heladería **La Rosinelda** de Ibarra · VibeThon 2026 (IEEE Computer Society UTN SBC).

**Producción:** https://larosinelda.vercel.app · Vercel + Turso + Vercel Blob.

![La Rosinelda en laptop, tableta y celular: el inicio del sitio y el constructor de helados](docs/screenshots/portada.webp)

> Datos de demostración: productos, precios, ventas, clientes y pagos son simulados. No hay pasarela de pago real ni
> SRI; las tarjetas son ficticias y la factura es interna, sin validez tributaria. El sitio es `noindex`.

## Entrega 

| Recurso | Enlace o dato |
|---------|---------------|
| Sitio en producción (Vercel) | [https://larosinelda.vercel.app](https://larosinelda.vercel.app) |
| Panel de Administración (Vercel) | [https://larosinelda.vercel.app/login](https://larosinelda.vercel.app/login) |
| Video de presentación | [https://youtu.be/SHuXFZspMHs](https://youtu.be/SHuXFZspMHs) |
| Carpeta de Google Drive | [https://drive.google.com/drive/folders/1ayfBAJtDwG03mXCgKfnOql3kXO6mp6bx?usp=sharing](https://drive.google.com/drive/folders/1ayfBAJtDwG03mXCgKfnOql3kXO6mp6bx?usp=sharing) |

### Credenciales de demostración

| Rol | Correo | Contraseña | Entra a |
|-----|--------|------------|---------|
| Administrador | admin@larosinelda.test | larosinelda | `/admin` (todo: panel, catálogo, inventario, facturas, sitio, promociones, usuarios y ajustes) |
| Cajero | cajero@larosinelda.test | lacajera | `/pos` (caja, facturas y cocina) |

Tras 5 contraseñas erróneas en 15 minutos para un correo (o 20 desde una misma IP), ese correo (o esa IP)
queda bloqueado 15 minutos, con el mismo mensaje que una contraseña errónea (D-043).

## Pantallas

| | |
|---|---|
| ![Inicio del sitio en una laptop: franja de horario, menú y portada con la copa de la casa](docs/screenshots/inicio.webp) | ![Constructor «Arma tu helado» en un celular: vista previa del cono, total y pasos base, sabores y salsa](docs/screenshots/constructor.webp) |
| **Inicio** (laptop) | **Constructor de helados** (celular) |
| ![Carta en una tableta vertical: buscador, categorías y tarjetas de productos con foto y precio](docs/screenshots/carta.webp) | ![Caja en una tableta horizontal: productos con foto a la izquierda y el carrito con descuento, cliente y forma de pago a la derecha](docs/screenshots/caja.webp) |
| **Carta** (tableta) | **Caja** (tableta horizontal) |
| ![Panel de administración en una laptop: aviso de stock bajo, ventas del día y total por forma de pago, con la barra lateral de secciones](docs/screenshots/panel.webp) | ![Ticket de 80 mm en un celular con el detalle de la venta y el turno 01 con su código QR de demostración](docs/screenshots/ticket.webp) |
| **Panel** (laptop) | **Ticket con turno y QR** (celular) |

Las imágenes se regeneran con `pnpm build && pnpm screenshots` (fuera de CI, D-044): copia la base local de
demostración a `data/mockups.db`, la migra, levanta `next start` en el puerto 3210 (`MOCKUP_PORT`) y dibuja los
marcos genéricos en HTML/CSS. Nunca usa Turso.

## Usuarios y acceso (fase 11.5, D-043)
- **`/admin/usuarios`** (solo administrador, enlace «Usuarios» en la barra lateral): lista nombre, correo, rol, estado y
  si la persona debe cambiar su contraseña. Se **crean** con nombre, correo y rol: el servidor genera una **contraseña
  temporal** de 14 caracteres sin caracteres ambiguos, que se muestra **una sola vez** con un botón «Copiar» y nunca se
  guarda en claro. Se editan el nombre y el rol (el correo no), se **desactivan y reactivan** (no se borran nunca; al
  desactivar se cierran sus sesiones) y se **restablece la contraseña** (nueva temporal, cierre de sesiones).
- Nadie puede desactivarse ni cambiarse el rol a sí mismo, y siempre queda al menos un administrador activo.
- **Primer acceso:** con una contraseña temporal, cualquier página del personal lleva a **«Elige tu contraseña»**
  (`/cuenta/contrasena`); la nueva no puede ser la temporal.
- **«Mi cuenta»** (`/cuenta`, al pie de la barra lateral; en el celular, el icono de persona junto a «Salir»): nombre,
  correo, rol y cambio de la propia contraseña pidiendo la actual. Cambiarla cierra las sesiones en otros equipos.
- Contraseñas de 10 a 128 caracteres, sin otras reglas: una frase fácil de recordar sirve.
- Los usuarios sembrados (`SEED_*`) no tienen que cambiar su contraseña.

## Stack
Next.js 16.5 (App Router, Route Handlers, Cache Components) · React 19 · TypeScript strict · Tailwind CSS 4 ·
shadcn/ui (Radix) · Turso (libSQL) + Drizzle ORM · Zod · Vercel Blob · Vitest · Playwright + axe · Vercel (Node 26,
Fluid Compute). Versiones y motivos en [DECISIONS](DECISIONS.md) (D-001, D-017).

## Uso de IA
El proyecto se construyó con **Claude Code** como asistente de ingeniería, fase por fase, con revisión del
participante en cada paso: qué se le pidió, qué verificó y cómo se comprobó cada fase está en
**[AI_USAGE.md](AI_USAGE.md)**. Ningún secreto pasó por la IA: las credenciales se cargan con `node --env-file` y los
comandos que las usan los ejecuta el participante.

## Mapa de la base de datos
18 tablas en Turso (libSQL). Dinero en centavos enteros; ventas, facturas, intentos de pago y movimientos nunca se
borran (triggers). Detalle de columnas, `CHECK` y máquinas de estado en [DATA_MODEL](DATA_MODEL.md).

```mermaid
erDiagram
  users ||--o{ sessions : "inicia"
  users ||--o{ checkout_operations : "cobra"
  users ||--o{ sales : "registra / anula"
  users ||--o{ inventory_movements : "registra"
  categories ||--o{ products : "agrupa"
  products ||--o{ recipe_items : "receta"
  supplies ||--o{ recipe_items : "insumo de"
  supplies ||--o{ inventory_movements : "historial (ledger)"
  checkout_operations ||--o{ payment_attempts : "intentos"
  checkout_operations ||--o| sales : "produce"
  customers ||--o{ sales : "compra"
  sales ||--|{ sale_items : "detalle (snapshot)"
  products ||--o{ sale_items : "vendido como"
  sales ||--|| invoices : "factura"
  sales ||--o| payment_attempts : "pago aprobado"
  sales ||--o{ inventory_movements : "SALE_OUT / VOID_RETURN"
  sale_items ||--o{ inventory_movements : "consume"
  inventory_movements ||--o| inventory_movements : "revierte"
  users ||--o{ settings : "edita IVA"
  users ||--o{ shop_info : "edita sitio"
  invoice_sequence {
    int last_value "numeración 001-001-NNNNNNNNN"
  }
  promotions {
    text title
    int starts_at
    int ends_at
  }
  login_attempts {
    text key_kind "email | ip"
    text key "HMAC-SHA-256 de correo o IP"
    int at
    int success
  }
```

| Área | Tablas |
|------|--------|
| Acceso | `users` (con `must_change_password`), `sessions`, `login_attempts` (límite de intentos, D-043); `login_failures` queda obsoleta hasta su borrado |
| Configuración y sitio | `settings` (IVA 15 %), `shop_info`, `promotions` |
| Catálogo | `categories`, `products` |
| Inventario | `supplies`, `recipe_items`, `inventory_movements` (ledger append-only) |
| Ventas | `checkout_operations` (idempotencia), `payment_attempts`, `customers`, `sales`, `sale_items`, `invoices`, `invoice_sequence` |

## Cómo probarlo (sobre producción)
1. **Sitio público** (`/`, sin login): portada con el producto destacado y su precio, «Hoy en la casa», promociones
   vigentes y contacto; la carta completa en **`/carta`**, con categorías, conteos y búsqueda.
2. **Administrador** (`/login` → `/admin`): el panel muestra ventas del día, total por forma de pago, más vendidos y
   stock bajo (hay un insumo bajo su mínimo desde el seed).
3. **Catálogo** (`/admin/catalogo`): cambia el precio de un producto y ábrelo en `/pos` y en `/`: se ve al instante (M1, M8).
4. **Caja** (cajero, `/pos`): agrega productos, aplica un descuento y cobra en efectivo (vuelto), con la tarjeta demo
   aprobada o rechazada (el rechazo no crea venta) o por transferencia con referencia (M2, M3).
5. **Factura** («Ver e imprimir factura»): número secuencial, imprimible en ticket de 80 mm. Como administrador,
   **anula** la factura con un motivo en `/admin/facturas`: el stock vuelve (historial en `/admin/inventario`) y el
   número no se reutiliza (M4, M5).
6. **Inventario** (`/admin/inventario`): ingresa stock con motivo; cada venta descuenta los insumos de la receta y sin
   stock no se vende.
7. **Roles**: el cajero ve «Acceso denegado» en `/admin` y la API le responde 403 (M7).
8. **Sitio** (`/admin/sitio`, `/admin/promociones`): un cambio (frase, contacto, producto de la portada, promoción)
   aparece en `/` al recargar.
9. **Gráficos de ventas** (`/admin`): total, tickets, ticket promedio, ventas por hora y más vendidos, por día o 7 días.
   Con menos de 10 facturas reales en el rango se muestran «Valores de demostración» calculados en código (D-045).
10. **Helado del día** (`/admin`): elige un producto y aparece destacado en la portada (D-045).
11. **Reposición sugerida**: cada insumo bajo su mínimo muestra cuánto reponer y por qué, con «Registrar entrada»
    precargado (D-046).
12. **Ticket con turno y QR** y **pantalla de cocina** (`/pos/cocina`): cada venta lleva un «Turno N.º XX» con QR de
    demostración y aparece en cocina como «En preparación» → «Listo» → «Entregado» (D-044, D-047).
13. **Usuarios** (`/admin/usuarios`): crea un cajero con contraseña temporal, entra con ella y elige la suya (D-043).

El panel y la caja se recorren con una barra lateral izquierda con iconos (D-042). En escritorio está desplegada y se
puede plegar a solo iconos (se recuerda la elección). En una tableta horizontal empieza plegada para dejar sitio a la caja.
En el celular y en la tableta vertical, el botón ☰ abre un menú lateral animado. La espiral del logo se «sirve» al cargar
(Vibe Pack, D-032).

## Desarrollo local
```bash
pnpm install                 # Node 26 LTS (ver .nvmrc)
cp .env.example .env.local   # lo lee Next (pnpm dev / start)
cp .env.example .env         # lo leen los scripts (db:*, seed); completar SEED_*_PASSWORD (mín. 8)
pnpm db:migrate              # aplica drizzle/*.sql a TURSO_DATABASE_URL (local: file:data/local.db)
pnpm seed                    # usuarios demo, IVA 15 %, facturas, catálogo con fotos, insumos, recetas e información del local; idempotente
pnpm dev                     # http://localhost:3000 (sitio público) · personal: /login
```

### Variables de entorno
| Variable | Uso |
|----------|-----|
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Base de datos (`file:` en local, `libsql://` en Turso). |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob. Obligatoria en Vercel producción (sin ella el servidor no arranca) y para sembrar una base remota. En local, vacía: las imágenes van a `public/uploads/` (D-022). |
| `BLOB_STORE_ID` | Id público del almacén de Blob: el primer segmento de sus URL (`https://<id>.public.blob.vercel-storage.com/…`); no es secreto. Obligatoria en Vercel producción: solo se aceptan imágenes de ese almacén (D-032). |
| `SEED_ADMIN_*`, `SEED_CASHIER_*` | Credenciales demo que crea el seed (contraseña mín. 8). |
| `AUTH_SECRET` | Secreto del servidor para las claves HMAC del límite de intentos de login: ni la IP ni el correo se guardan en claro. Mínimo 32 caracteres (`openssl rand -base64 32`). Obligatoria en Vercel producción (sin ella el servidor no arranca); en local puede quedar vacía (cada proceso usa una aleatoria) (D-043). |
| `NEXT_PUBLIC_SITE_URL` | Opcional. URL pública del sitio para canonical, Open Graph y JSON-LD; si falta, se usa el dominio `*.vercel.app` de producción que da Vercel (`VERCEL_PROJECT_PRODUCTION_URL`) y en local `http://localhost:3000` (D-031). |

### Imágenes y catálogo
```bash
pnpm prepare-images [zip]    # fotos del zip de marca → assets/images/** (WebP 1600/480) + manifest.json,
                             # decoración del sitio → public/brand/decor/, íconos → src/app/{icon,apple-icon}.png
```
El zip de la raíz (`Rosinelda -20261211T054808Z-1-001.zip`, ignorado) solo se lee; se extraen las fotos elegidas a una
carpeta temporal del sistema y se borra al terminar (requiere `unzip`). Los WebP generados (31 imágenes, 2,63 MB) sí
se versionan, igual que la decoración del sitio (23 KB) y los íconos (19 KB); nunca los originales (D-031). `pnpm seed` sube la variante de 480 px de cada producto por `ImageStorage` (solo
para productos que aún no existen) y crea 10 categorías y 47 productos (incluidas las bases y los toppings de «Arma tu helado», D-038); sin foto → placeholder de marca. Los precios
son de demostración (D-021) y se editan en **/admin/catalogo**; el IVA en **/admin/ajustes**.

### Inventario
**/admin/inventario**: insumos con stock y mínimo (unidad base entera: g, ml o unidades), ingresos con motivo,
historial de movimientos (solo se agregan) y alerta de stock bajo (también en **/admin**). La receta de cada producto se
edita en **/admin/catalogo/:id/receta**. El seed crea 36 insumos con su stock inicial y las recetas de los 47 productos;
las cantidades son de demostración (D-024) y el seed no cambia stock ni recetas que ya existan.

### Sitio público
**/** (sin login, D-039): hero con el vídeo de presentación a lo ancho (póster, botón de pausa y sin reproducción
automática con «reducir movimiento»); la sección **«Arma tu helado»** (`/#arma-tu-helado`), un constructor paso a paso
(base, sabores, salsa, toppings, corona y cereza) dibujado con la geometría del prototipo y con el precio en vivo leído
del catálogo, que termina en «Así queda tu helado · Pídelo así en la caja» (sin carrito ni pedido en línea, D-038);
las promociones vigentes con su imagen o una foto del cliente acorde (sin promociones, el producto elegido en el panel
con su precio); y «La carta en cuatro bocados». El contacto está en el pie de todas las páginas públicas y WhatsApp es
un botón flotante. **/carta**: todos los productos a la venta con filtro por categoría y búsqueda.
`/arma-tu-helado` redirige (308) a `/#arma-tu-helado`. Los enlaces con ancla (`/#arma-tu-helado`, `/#promociones`,
`/#contacto`) dejan la sección arriba de la pantalla aunque la página termine de cargar después, e «Inicio» deja la
página arriba (D-040). Fondo «Tarde de cielo» (degradado diluido de celeste a amarillo
con los tokens) con cabecera blanca, hero bajo un velo marrón, promociones sobre amarillo diluido, «La carta en cuatro
bocados» sobre celeste diluido y pie marrón con texto blanco (D-041). Las 26 ilustraciones del constructor están generadas con IA (Gemini y ChatGPT) y lo declara
[AI_USAGE.md](AI_USAGE.md). Todo se lee de la base en cada visita y lo que está vacío no se muestra. Diseño «Audaz
cálido» con los 7 colores oficiales (D-035). La información del local se edita en **/admin/sitio** y las promociones en **/admin/promociones**
(solo administración; activas y dentro de sus fechas, días de Ecuador incluidos). El seed carga solo datos públicos del
local con su fuente en D-031 (del horario solo se publica el cierre confirmado; apertura y días los completa el administrador). Los precios son de demostración.

**Vibe Pack (D-032):** en celular la navegación del sitio y del personal es un menú lateral animado (Esc o tocar fuera lo
cierran); la espiral del cono del logo se sirve al cargar y se balancea al pasar el cursor o tocarla. Con «reducir
movimiento» del sistema nada se anima.

**Tipografía (D-018):** Myriad Pro Bold en títulos, menús, botones, precios y etiquetas, servida desde el Blob propio
(es comercial y nunca entra al repositorio); Open Sans en el texto corrido y de respaldo. Para volver a subirla:
convertir `MyriadPro-Bold.otf` a WOFF2 fuera del repositorio y ejecutar `pnpm upload:brand-font <archivo.woff2>` (lee el
token de `.env.production.local` sin mostrarlo y sobrescribe la misma ruta, `brand/fonts/myriad-pro-bold.woff2`).

**Imágenes:** JPEG, PNG o WebP de hasta 4 MB, 8000 px por lado y 40 MP; el servidor las decodifica y rechaza las dañadas.

**SEO:** todo el sitio es `noindex` siempre (meta robots y encabezado `X-Robots-Tag`), sin sitemap; `robots.txt` solo
bloquea `/admin`, `/pos`, `/login` y `/api`, para que los rastreadores lean el noindex de las páginas públicas (D-031).

### Seed con Vercel Blob
Con `BLOB_READ_WRITE_TOKEN` en `.env`, `pnpm seed` sube las fotos a Vercel Blob (nombres fijos: repetirlo no duplica
objetos); es obligatorio para sembrar una base remota. **El seed lee `.env`, no `.env.local`.** Cuidado:
`vercel env pull` **sobrescribe `.env.local`** (no `.env`); si el token llega así, copia esa línea de `.env.local` a `.env`
sin mostrarla en pantalla (por ejemplo, un `grep` de la variable redirigido con `>>` a `.env`). Ambos archivos están ignorados por git (solo
`.env.example` se versiona) y nunca deben subirse.

- Esquema: `src/db/schema/`. Tras cambiarlo, `pnpm db:generate` y revisar el SQL generado en `drizzle/`.
- El seed no cambia usuarios ni ajustes que ya existan (no resetea contraseñas).
- **Base local (D-019):** cada proceso o sesión de trabajo en paralelo usa su propio archivo
  (`TURSO_DATABASE_URL=file:data/<nombre>.db`). No ejecutar `db:migrate` ni `seed` con `pnpm dev` abierto sobre el
  mismo archivo. Si el servidor registra «Restart the process» (`LocalDatabaseRestartRequiredError`), otro proceso
  bloqueó el archivo: reiniciar `pnpm dev`.

### Credenciales locales
Las define `SEED_*` en `.env` (nunca en el repositorio). Las de producción, al inicio de este README.

## Despliegue (Vercel + Turso)
Vercel despliega **producción desde `main`** (las ramas y PR generan previews). Variables en Vercel → Settings →
Environment Variables:

| Variable | Production | Preview | Development |
|----------|:----------:|:-------:|:-----------:|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | ✅ base de producción | base aparte o ninguna | — (local `file:`) |
| `BLOB_READ_WRITE_TOKEN` | ✅ (sin él no arranca) | recomendado | opcional |
| `BLOB_STORE_ID` | ✅ (sin él no arranca) | ✅ | ✅ |
| `AUTH_SECRET` | ✅ (sin él no arranca) | recomendado (uno distinto) | — |
| `NEXT_PUBLIC_SITE_URL` | opcional | — | — |

`BLOB_STORE_ID` va en los tres entornos: sin él, hasta la primera subida de cada instancia se rechazan las URL sembradas
y guardar un formulario con una imagen existente da 422 (D-033). No es secreto.

Migrar y sembrar producción **desde la máquina del participante**, con un archivo ignorado por git:
```bash
# .env.production.local (ignorado por .env*): TURSO_*, BLOB_*, SEED_* (contraseñas distintas de las de desarrollo)
pnpm db:migrate:prod   # aplica drizzle/ a Turso; falla nombrando la variable que falte, nunca su valor
pnpm seed:prod         # idempotente: no pisa usuarios, precios, stock ni datos del local existentes
PLAYWRIGHT_BASE_URL=https://<proyecto>.vercel.app pnpm smoke   # smoke de solo lectura (D-033)
```

**Release v1.4.0 (fase 11.5, D-043)**, en este orden y desde la máquina del participante:
1. Añadir **`AUTH_SECRET`** en Vercel (Production, y otro distinto en Preview): sin él, la instancia de producción no arranca.
2. `pnpm db:migrate:prod`: aplica la `0008`, solo aditiva (`users.must_change_password` y la tabla `login_attempts`).
   v1.3.3 sigue funcionando con ella, así que va antes del deploy.
3. **Deploy** de `main` (v1.4.0).
4. **Smoke** (`pnpm smoke`). El seed no cambia: los usuarios sembrados conservan su contraseña.

**Release v1.3.0 (fase 11.1, D-039)**, en este orden y desde la máquina del participante. No hay migración nueva y
no hay ensayo aparte: `.env.turso-dev` apunta a la misma base que producción (`larosinelda-dev-andreewcore`), así que el
ensayo de los cambios del seed son las pruebas de integración de `seed.test.ts`.
1. **Deploy** de `main` (v1.3.0).
2. `pnpm seed:prod`:
   - sube la variante de 1600 px de cada foto del catálogo y cambia solo las URL que siguen apuntando a la foto sembrada
     de 480 px (`photosSharpened`; una foto puesta en el panel no se toca);
   - pasa la «Canasta de waffle» a 3 bolas solo si su descripción y su receta siguen como se sembraron
     (`basketUpgraded`; sube la versión, el precio no cambia).
   Si el seed corriera antes del deploy, v1.2.0 seguiría funcionando: las URL nuevas son fotos y la receta nueva vale
   para cualquier versión.
3. **Smoke** (`pnpm smoke`): comprueba además el 308 de `/arma-tu-helado` y el constructor dentro de `/`.

**Release v1.2.0 (fase 11, D-038)**, en este orden y desde la máquina del participante:
1. **Ensayo de la 0007** contra `larosinelda-dev` con `.env.turso-dev`: aplicar las migraciones pendientes y comprobar
   que `shop_info` ya no tiene `whatsapp` y que su fila sigue intacta.
2. `pnpm db:migrate:prod`: aplica la `0007` (solo `DROP COLUMN shop_info.whatsapp`). v1.1.0 no usa esa columna, así que
   puede ir antes del deploy.
3. **Deploy** de `main` (v1.2.0).
4. `pnpm seed:prod`: crea los productos del constructor (Cono triple, «Vasos y copas» y 7 toppings, con insumos y
   recetas), rellena las ilustraciones de los productos sin imagen (`imagesFilled`; nunca pisa una foto del panel) e
   imprime `shopInfoFilled`, `heroImageReplaced`, `descriptionsFilled` y `promotionsCreated`.
5. **Smoke** (`pnpm smoke`), que ahora también abre `/arma-tu-helado`.
Los scripts de producción nunca leen `.env`. El smoke comprueba noindex, `robots.txt`, `/login`, el login de
administrador y cajero, que las fotos se sirven desde el almacén propio de Blob y que `/arma-tu-helado` carga con un
total en $ y el cono servido desde el propio sitio; la venta de prueba solo corre con
`SMOKE_SALE=1`.

## Calidad
```bash
pnpm lint        # ESLint
pnpm typecheck   # next typegen + tsc --noEmit (strict)
pnpm test        # unitarias
pnpm test:int    # integración contra libSQL (archivo temporal por suite, migraciones reales)
pnpm e2e         # Playwright (build de producción, base propia data/e2e.db migrada y sembrada, imágenes locales;
                 # escritorio y Pixel 7: flujos, pantallas sin scroll lateral, axe WCAG A/AA, subidas reales, Vibe Pack)
pnpm smoke       # contra una URL desplegada (PLAYWRIGHT_BASE_URL); nunca en CI
```
El CI (GitHub Actions) ejecuta lint, typecheck, unitarias, integración y build en cada PR. Qué cubre cada suite y el
registro de ejecuciones: [TEST_PLAN](TEST_PLAN.md).

## Documentación
[REQUIREMENTS](REQUIREMENTS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DATA_MODEL](DATA_MODEL.md) ·
[TEST_PLAN](TEST_PLAN.md) · [DECISIONS](DECISIONS.md) · [AI_USAGE](AI_USAGE.md)
