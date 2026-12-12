# Micro-interacción del Vibe Pack (fase 8, D-032)

Elegida por el participante: **menú lateral animado** y **espiral animada del cono del logo**. Solo usan los tokens de
D-018 (`--brand-*` de `src/app/globals.css`) y ninguna crea colores ni modo oscuro.

| Archivo | Qué hace |
|---------|----------|
| `nav-drawer.tsx` | `NavDrawer`: botón «Menú» y panel que entra deslizándose desde la derecha (Radix `Dialog`): foco atrapado, Esc y pulsación fuera lo cierran, `aria-expanded`/`aria-controls`, seguir un enlace lo cierra. Solo se muestra en celular (`sm:hidden`); en escritorio los enlaces siguen en la barra. |
| `drawer-styles.ts` | `drawerLinkClass()`: enlaces de 48 px, la sección actual en amarillo con texto marrón. Fuera del módulo cliente para que lo usen también componentes de servidor. |
| `animated-logo.tsx` | `AnimatedBrandLogo`: el logo oficial con la espiral que «se sirve» al cargar y se balancea al pasar el cursor, enfocar su enlace o tocarla. Apila dos referencias a `public/brand/rosinelda-logo.svg` (el resto del logo y la espiral recortada por un polígono); el archivo no se modifica y conserva su C2PA. |

Las animaciones están en `src/app/globals.css` (`rosinelda-serve`, `rosinelda-sway`) y en las clases `animate-in`/`slide-in`
de `tw-animate-css` del drawer. Con `prefers-reduced-motion: reduce` nada se mueve. Solo se anima `transform` dentro de una
caja de tamaño fijo, así que no hay saltos de layout.

Se usa en la cabecera del sitio público (`src/app/page.tsx`), en la del personal (`src/components/staff/staff-shell.tsx` y
`staff-nav.tsx`) y en el login. Pruebas: `e2e/vibe.spec.ts` (teclado, foco atrapado, Esc, pulsación fuera, enlaces,
escritorio sin drawer, cajas del logo estables y movimiento reducido).
