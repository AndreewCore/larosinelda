# Uso de herramientas de IA

Requerido por las bases (README y pitch, sección 3:20–4:00). El participante responde por el
funcionamiento, el despliegue y el cumplimiento de las bases.

## Herramientas
- **Claude Code** (CLI, modelo Claude Opus) como asistente de ingeniería: lectura de las bases,
  plan por fases, scaffolding, implementación, pruebas y documentación.

## Cómo se usó
| Fase | Tarea asistida | Verificación humana / automática |
|------|----------------|----------------------------------|
| 0 | Lectura de las bases oficiales, plan de arquitectura por fases, verificación de versiones estables, scaffolding (create-next-app, shadcn), configuración de Vitest/Playwright/Drizzle, documentación base. | Lint, typecheck, prueba unitaria y e2e de humo ejecutadas; plan aprobado por el participante. |

## Reglas que se siguieron
- No se declara una prueba como aprobada sin ejecutarla.
- No se desactivan pruebas para ocultar errores.
- Los secretos nunca pasan por la IA ni se suben al repositorio.
