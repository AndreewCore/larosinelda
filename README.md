# La Rosinelda

Sistema de gestión (POS, pagos simulados, facturación interna, inventario, panel) y sitio promocional para
la heladería **La Rosinelda** de Ibarra · VibeThon 2026 (IEEE Computer Society UTN SBC).

> Estado: fase 3 (inventario, recetas y alertas de stock bajo). Este README se completa por fases; la versión final
> incluirá el mapa de la base de datos, instrucciones de prueba y credenciales de demostración.

## Stack
Next.js 16 (App Router, Route Handlers) · React 19 · TypeScript strict · Tailwind CSS 4 · shadcn/ui ·
Turso (libSQL) + Drizzle ORM · Zod · Vercel Blob · Vitest · Playwright · Vercel.

## Desarrollo local
```bash
pnpm install                 # Node 26 LTS (ver .nvmrc)
cp .env.example .env.local   # lo lee Next (pnpm dev / start)
cp .env.example .env         # lo leen los scripts (db:*, seed); completar SEED_*_PASSWORD (mín. 8)
pnpm db:migrate              # aplica drizzle/*.sql a TURSO_DATABASE_URL (local: file:data/local.db)
pnpm seed                    # usuarios demo, IVA 15 %, facturas, catálogo con fotos, insumos y recetas; idempotente
pnpm dev                     # http://localhost:3000 · personal: /login
```

### Variables de entorno
| Variable | Uso |
|----------|-----|
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Base de datos (`file:` en local, `libsql://` en Turso). |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob. Obligatoria en Vercel producción (sin ella el servidor no arranca) y para sembrar una base remota. En local, vacía: las imágenes van a `public/uploads/` (D-022). |
| `SEED_ADMIN_*`, `SEED_CASHIER_*` | Credenciales demo que crea el seed (contraseña mín. 8). |

### Imágenes y catálogo
```bash
pnpm prepare-images [zip]    # fotos del zip de marca → assets/images/** (WebP 1600/480) + manifest.json
```
El zip de la raíz (`Rosinelda -20261211T054808Z-1-001.zip`, ignorado) solo se lee; se extraen las fotos elegidas a una
carpeta temporal del sistema y se borra al terminar (requiere `unzip`). Los WebP generados (31 imágenes, 2,64 MB) sí
se versionan; nunca los originales. `pnpm seed` sube la variante de 480 px de cada producto por `ImageStorage` (solo
para productos que aún no existen) y crea 9 categorías y 37 productos; sin foto → placeholder de marca. Los precios
son de demostración (D-021) y se editan en **/admin/catalogo**; el IVA en **/admin/ajustes**.

### Inventario
**/admin/inventario**: insumos con stock y mínimo (unidad base entera: g, ml o unidades), ingresos con motivo,
historial de movimientos (solo se agregan) y alerta de stock bajo (también en **/admin**). La receta de cada producto se
edita en **/admin/catalogo/:id/receta**. El seed crea 32 insumos con su stock inicial y las recetas de los 37 productos;
las cantidades son de demostración (D-024) y el seed no cambia stock ni recetas que ya existan.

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

### Credenciales de demostración
Las define `SEED_*` en `.env` (nunca en el repositorio). Las de la demo en producción se publican aquí en la
fase 9.

## Calidad
```bash
pnpm lint        # ESLint
pnpm typecheck   # next typegen + tsc --noEmit (strict)
pnpm test        # unitarias
pnpm test:int    # integración contra libSQL (archivo temporal por suite, migraciones reales)
pnpm e2e         # Playwright (build de producción, base propia data/e2e.db migrada y sembrada, imágenes locales)
```

## Documentación
[REQUIREMENTS](REQUIREMENTS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DATA_MODEL](DATA_MODEL.md) ·
[TEST_PLAN](TEST_PLAN.md) · [DECISIONS](DECISIONS.md) · [AI_USAGE](AI_USAGE.md)
