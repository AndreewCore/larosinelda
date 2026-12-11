# Requisitos — La Rosinelda (VibeThon 2026)

Fuente: «VibeThon 2026 – Bases Oficiales» (IEEE Computer Society UTN SBC).
Estado: ⬜ pendiente · 🟨 en progreso · ✅ cumplido (con prueba que lo demuestra).

## Módulos obligatorios

| ID | Módulo | Requisito | Se debe demostrar | Fase | Estado |
|----|--------|-----------|-------------------|------|--------|
| M1 | Catálogo | Sabores, conos, copas, toppings y bebidas con precio, categoría, imagen y estado activo/inactivo. Crear, editar y desactivar. | Un cambio de precio se refleja de inmediato en el POS. | 2 | ⬜ |
| M2 | Punto de venta | Pedido con productos y cantidades, descuentos, subtotal, IVA y total. | Totales correctos al centavo. | 4 | ⬜ |
| M3 | Pago simulado | Efectivo (vuelto), tarjeta (aprobado/rechazado por regla de prueba), transferencia (referencia). Cada intento se guarda con su estado. | Pago aprobado cierra la venta; rechazado no. | 4 | ⬜ |
| M4 | Facturación | Número secuencial, cliente o «Consumidor final», detalle, subtotal, IVA, total, forma de pago. Consultar, imprimir, anular con motivo. | No se repiten números. Anular devuelve stock. | 5 | ⬜ |
| M5 | Inventario | Insumos con stock actual y mínimo, ingreso, salida automática por venta, alerta de stock bajo, historial. Receta por producto. | Cada venta descuenta insumos de su receta. Sin stock no se vende. | 3 | ⬜ |
| M6 | Panel | Ventas del día, más vendidos, insumos con stock bajo, total por forma de pago. | Cifras coinciden con ventas registradas. | 6 | ⬜ |
| M7 | Acceso por rol | Login; administrador (total) y cajero (vender y consultar). | Cajero no edita catálogo, precios ni inventario. | 1 | ⬜ |
| M8 | Sitio promocional | Página pública: presentación, catálogo, promociones, contacto. | Cambio en el panel aparece en el sitio. | 7 | ⬜ |

## Reglas transversales

| ID | Regla | Fase | Estado |
|----|-------|------|--------|
| R1 | Todo dato operativo proviene de Turso; nada comercial hardcodeado ni pantallas simuladas. | todas | 🟨 |
| R2 | Venta atómica: venta + detalle + pago aprobado + factura + descuento de insumos + movimientos en una transacción; rollback ante fallo. | 4 | ⬜ |
| R3 | Pago rechazado conserva intento y estado; no crea venta, factura ni descuento. | 4 | ⬜ |
| R4 | Idempotencia de checkout (clave por petición). | 4 | ⬜ |
| R5 | Dinero en centavos (enteros). | 1 | ⬜ |
| R6 | IVA configurable, 15 % por defecto. | 2 | ⬜ |
| R7 | Imágenes del catálogo y sitio en Vercel Blob. | 2 | ⬜ |
| R8 | Sin pasarela real, sin SRI, sin APIs externas; RUC/cédulas ficticios; no datos reales de tarjetas. | todas | 🟨 |
| R9 | Tokens solo en variables de entorno, nunca en el repo. | 0 | ✅ `.env*` ignorado, `.env.example` sin valores |
| R10 | Sin borrado físico de ventas, facturas, pagos ni movimientos. | 1–5 | ⬜ |
| R11 | Protección en frontend y backend; validación y manejo de errores en toda modificación. | todas | ⬜ |
| R12 | Script de seed: catálogo, insumos, recetas, usuarios. Credenciales en README. | 1–3 | ⬜ |
| R13 | Responsive celular y computador. | 8 | ⬜ |
| R14 | Vibe Pack: logo SVG + paleta 3 HEX aplicados; micro-interacción implementada. | 8 | ⬜ |

## Entregables

| ID | Entregable | Estado |
|----|-----------|--------|
| E1 | Repo público GitHub con commits progresivos (`AndreewCore/larosinelda`) | 🟨 |
| E2 | README: stack, uso de IA, mapa de BD, instrucciones de prueba, credenciales demo | ⬜ |
| E3 | URL de producción en Vercel sobre Turso | ⬜ |
| E4 | Pitch YouTube 2:00–4:00 grabado sobre producción (responsabilidad del participante) | ⬜ |
