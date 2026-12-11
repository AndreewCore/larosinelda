# La Rosinelda

Sistema de gestión (POS, pagos simulados, facturación interna, inventario, panel) y sitio promocional para
la heladería **La Rosinelda** de Ibarra · VibeThon 2026 (IEEE Computer Society UTN SBC).

> Estado: fase 0 (bootstrap). Este README se completa por fases; la versión final incluirá el mapa de la base
> de datos, instrucciones de prueba y credenciales de demostración.

## Stack
Next.js 16 (App Router, Route Handlers) · React 19 · TypeScript strict · Tailwind CSS 4 · shadcn/ui ·
Turso (libSQL) + Drizzle ORM · Zod · Vercel Blob · Vitest · Playwright · Vercel.

## Desarrollo local
```bash
pnpm install                 # Node 26 LTS (ver .nvmrc)
cp .env.example .env.local   # y .env para scripts; completar valores
pnpm dev
```

> `pnpm seed` y los scripts `pnpm db:*` (generate, migrate, studio) estarán disponibles desde la **fase 1**,
> cuando existan el esquema y el script de seed.

## Calidad
```bash
pnpm lint        # ESLint
pnpm typecheck   # next typegen + tsc --noEmit (strict)
pnpm test        # unitarias
pnpm test:int    # integración contra libSQL
pnpm e2e         # Playwright (build de producción)
```

## Documentación
[REQUIREMENTS](REQUIREMENTS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DATA_MODEL](DATA_MODEL.md) ·
[TEST_PLAN](TEST_PLAN.md) · [DECISIONS](DECISIONS.md) · [AI_USAGE](AI_USAGE.md)
