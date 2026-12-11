# Arquitectura

## Visión
Monolito modular en Next.js 16 (App Router). Frontend, Route Handlers (backend) y acceso a datos viven en
un solo proyecto desplegado en Vercel, sobre Turso (libSQL) con Drizzle ORM. Arquitectura hexagonal ligera
(Ports & Adapters) por módulo de negocio y **Functional Core / Imperative Shell**:

- **Núcleo funcional** (`domain/`): funciones puras y entidades sin I/O — precios, IVA, descuentos, recetas,
  transiciones de estado, reglas de pago. 100 % testeable con pruebas unitarias.
- **Aplicación** (`application/`): casos de uso que orquestan el dominio a través de *puertos* (interfaces)
  y DTOs validados con Zod.
- **Concha imperativa** (`infrastructure/` + `app/`): repositorios Drizzle, adaptador de Vercel Blob,
  Route Handlers, cookies, transacciones.

```
src/
  app/                      rutas Next (delgadas): (public)/, login, admin/, pos/, api/**/route.ts
  modules/<módulo>/
    domain/                 entidades, value objects, funciones puras
    application/            casos de uso, puertos, DTOs (zod)
    infrastructure/         repositorios Drizzle, adaptadores
  shared/                   money, Result/errores, cliente db, UnitOfWork, http, guardas de auth, contenedor DI
  db/schema/                esquema Drizzle  ·  drizzle/ migraciones  ·  scripts/ seed
tests/unit, tests/integration, e2e/
```

Módulos: `auth`, `settings`, `catalog`, `promotions`, `inventory`, `sales`, `payments`, `billing`,
`dashboard`, `site`.

Regla de dependencias: `app → application → domain`; `infrastructure → application (puertos) + domain`.
El dominio no importa Next, Drizzle ni Zod.

## Patrones (solo donde resuelven un problema)
| Patrón | Dónde | Problema que resuelve |
|--------|-------|------------------------|
| Repository | `modules/*/infrastructure` | Casos de uso independientes del ORM; pruebas con BD real o dobles. |
| Unit of Work | `shared/db/unit-of-work.ts` | Venta y anulación tocan 6+ tablas de varios módulos: un solo commit/rollback. |
| Strategy | `payments/domain` | Efectivo, tarjeta y transferencia validan y autorizan distinto; agregar un método no toca el checkout. |
| Factory | `payments`, `billing` | Elegir estrategia por método; generar el número de factura con formato fijo. |
| State | `billing/domain`, `sales/domain` | Factura `EMITIDA → ANULADA`; transiciones ilegales fallan en el dominio. |
| Dependency Injection | `shared/container.ts` | Raíz de composición: casos de uso reciben repos/adaptadores; pruebas inyectan otros. |
| Domain Services | `PricingService`, `StockService` | Cálculos que cruzan entidades (totales, explosión de recetas). |
| DTO | `application/*.dto.ts` | Validación Zod en el borde HTTP; el dominio nunca ve el body crudo. |
| Adapter | `ImageStorage` → `VercelBlobStorage` | Aísla el SDK de Blob; en pruebas se usa un almacenamiento falso. |

## Flujo crítico: checkout
`POST /api/sales/checkout` con cabecera `Idempotency-Key`:
1. Validar DTO; si la clave ya produjo una venta, devolver el mismo resultado.
2. Leer productos e IVA desde la BD (precios del cliente se ignoran) y calcular totales (núcleo puro).
3. Explotar recetas → insumos requeridos; verificar stock.
4. Autorizar el pago con la estrategia del método.
   - Rechazado → guardar intento `REJECTED`; sin venta, factura ni stock.
   - Aprobado → **una transacción**: venta, detalle, pago `APPROVED`, número de factura, factura,
     descuento condicional de stock (`stock >= cantidad`) y movimientos. Cualquier error → rollback total.

## Seguridad
Contraseñas con `scrypt` (node:crypto). Sesión con token opaco aleatorio; en BD solo su hash. Cookie
`httpOnly`, `secure`, `sameSite=lax`. `proxy.ts` redirige sin sesión; **cada** Route Handler verifica rol
(`requireRole`) — la UI oculta acciones, pero la autorización real está en el backend.
