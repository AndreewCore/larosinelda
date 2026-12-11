import { ProductImage } from "@/components/catalog/product-image";
import type { Product } from "@/modules/catalog/application/ports";
import { Money } from "@/shared/money";

/**
 * Read-only grid of what the till can sell right now, with current prices.
 * Selling (cart, payment) arrives in phase 4; this already shows that a price
 * change in the panel reaches the POS on the next load (M1).
 */
export function SellableProducts({ products }: { products: Product[] }) {
  if (products.length === 0) {
    return <p className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">No hay productos activos.</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {products.map((p) => (
        <li key={p.id} data-testid="pos-product" data-product={p.name} className="rounded-xl border border-border bg-card p-2">
          <ProductImage src={p.imageUrl} alt={p.name} />
          <p className="mt-2 truncate text-sm font-semibold">{p.name}</p>
          <p className="text-xs text-muted-foreground">{p.categoryName}</p>
          <p className="text-lg font-bold" data-testid="pos-price">
            {Money.fromCents(p.priceCents).format()}
          </p>
        </li>
      ))}
    </ul>
  );
}
