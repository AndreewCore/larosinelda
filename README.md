# La Rosinelda

Sistema de gestión (POS, pagos simulados, facturación interna, inventario, panel) y sitio promocional para
la heladería **La Rosinelda** de Ibarra · VibeThon 2026 (IEEE Computer Society UTN SBC).

> Estado: fase 1 (núcleo, base de datos y acceso por rol). Este README se completa por fases; la versión final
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
pnpm seed                    # admin y cajero demo, ajustes (IVA 15 %) y secuencia de facturas; idempotente
pnpm dev                     # http://localhost:3000 · personal: /login
```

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
pnpm e2e         # Playwright (build de producción, base propia data/e2e.db migrada y sembrada)
```

## Documentación
[REQUIREMENTS](REQUIREMENTS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DATA_MODEL](DATA_MODEL.md) ·
[TEST_PLAN](TEST_PLAN.md) · [DECISIONS](DECISIONS.md) · [AI_USAGE](AI_USAGE.md)
