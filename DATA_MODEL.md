# Modelo de datos

Estado: **diseño planificado** (se implementa en la fase 1; este documento se actualizará con el esquema
real y el diagrama ER definitivo).

Convenciones: dinero en centavos `INTEGER`; tasas en puntos básicos (`1500` = 15 %); fechas ISO-8601 UTC;
cantidades de insumo en unidad base entera (g, ml o unidad). Sin borrado físico en tablas históricas.

| Tabla | Propósito |
|-------|-----------|
| users | Usuarios con rol `ADMIN` / `CASHIER`, hash de contraseña. |
| sessions | Sesiones (hash del token, expiración). |
| settings | Parámetros: `iva_rate_bp` (1500 por defecto). |
| shop_info | Datos públicos del local (presentación, contacto, horarios) editables en el panel. |
| categories | Sabores, conos, copas, toppings, bebidas… |
| products | Precio en centavos, categoría, imagen (URL de Blob), activo/inactivo. |
| supplies | Insumos: unidad, stock actual, stock mínimo, activo. |
| recipe_items | Receta: producto → insumo, cantidad. |
| promotions | Promociones públicas (título, descripción, imagen, vigencia, activo). |
| customers | Cliente (cédula/RUC ficticio) o «Consumidor final». |
| sales | Cabecera: subtotal, descuento, IVA, total, tasa IVA usada, estado, cajero, clave de idempotencia (única). |
| sale_items | Detalle con precio unitario congelado. |
| payment_attempts | Cada intento (aprobado o rechazado), método, monto, vuelto, últimos 4, referencia. |
| invoices | Número único, venta única, cliente congelado, totales, forma de pago, estado, motivo de anulación. |
| invoice_sequence | Contador secuencial incrementado dentro de la transacción de venta. |
| inventory_movements | `IN`, `SALE_OUT`, `VOID_RETURN`, `ADJUST`; cantidad y saldo resultante. |
