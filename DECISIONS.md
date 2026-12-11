# Registro de decisiones (ADR ligero)

Formato: contexto → decisión → consecuencias.

## D-001 · Versiones del stack (2026-12-11)
Verificadas con `pnpm view` y con el generador oficial `create-next-app@latest`:
next 16.5.1, react 19.3.1, tailwindcss 4.3.x, shadcn CLI 4.24 (preset radix-nova), drizzle-orm 0.45.4,
drizzle-kit 0.31.11, @libsql/client 0.18.0, zod 4.6.7, @vercel/blob 2.9.0, vitest 5.1.2,
@playwright/test 1.66.0. Todas estables (sin RC/beta).

## D-002 · TypeScript 5.9 en lugar de 7.0
TypeScript 7.0.2 (compilador nativo) es la última estable, pero la plantilla oficial de Next 16.5 fija
`typescript@^5` y el plugin de TS de Next / typescript-eslint se validan contra 5.x. Se usa 5.9.3 en modo
`strict` para no arriesgar la cadena de tipos de Next. Revisable tras el hackathon.

## D-003 · Cache Components activado (default de Next 16.5)
Con `cacheComponents` los datos son dinámicos por defecto y solo se cachea lo marcado con `use cache`.
Encaja con «un cambio de precio se refleja de inmediato»: el panel y el POS leen siempre de Turso. Las
lecturas de sesión (`cookies()`) van detrás de `<Suspense>`, lo que además obliga a tener estados de carga
(criterio de evaluación). El sitio público podrá cachear con `cacheTag` + invalidación desde el panel.

## D-004 · Desarrollo y pruebas sobre libSQL local
Turso es libSQL; `@libsql/client` acepta `file:` y `libsql://`. Desarrollo, pruebas de integración y e2e usan
un archivo local con las mismas migraciones Drizzle; producción usa Turso. Mismo dialecto SQL, mismo driver.

## D-005 · Fuentes con `next/font`
`next/font/google` descarga la fuente en build y la sirve desde el propio dominio: en tiempo de ejecución no
hay llamadas a servicios externos (regla «no consumir APIs externas»).

## D-006 · pnpm y builds permitidos
Se permite el script de instalación de `esbuild` (tsx, drizzle-kit, vite) y `sharp` (optimización de imágenes)
en `pnpm-workspace.yaml`; el resto queda bloqueado por defecto.
