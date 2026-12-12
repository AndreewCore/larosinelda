"use client";

import { Minus, Plus, Printer, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { ProductImage } from "@/components/catalog/product-image";
import { cn } from "@/lib/utils";
import { TEST_CARDS, type TestCardId } from "@/modules/sales/domain/payment";
import { quoteOrder, type Discount } from "@/modules/sales/domain/pricing";
import { formatIvaPercent, parseIvaPercent } from "@/modules/settings/domain/iva";
import { Money } from "@/shared/money";

export type PosProduct = { id: number; name: string; categoryName: string; priceCents: number; imageUrl: string | null };

type Method = "CASH" | "TEST_CARD" | "TRANSFER";
type DiscountMode = "NONE" | "PERCENT" | "AMOUNT";

type Approved = {
  status: "APPROVED";
  saleId: number;
  invoice: { id: number; number: string; customerName: string | null };
  payment: { method: Method; label: string; tenderedCents: number | null; changeCents: number | null; transferReference: string | null };
  totals: { subtotalCents: number; discountCents: number; ivaCents: number; ivaRateBp: number; totalCents: number };
  lines: { productId: number; name: string; quantity: number; lineTotalCents: number }[];
};
type ErrorBody = { error: { code: string; message: string; issues?: { message: string }[]; shortages?: { name: string; required: number; available: number; unit: string }[] } };
type Outcome = { kind: "approved"; sale: Approved } | { kind: "declined"; message: string } | { kind: "error"; message: string; details?: string[] };

/** Resends of the same key and body on a timeout or network failure (ARCHITECTURE §6). */
const MAX_SENDS = 5;
const money = (cents: number) => Money.fromCents(cents).format();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Every interactive control of the till is at least 44 × 44 px (touch). */
const TOUCH = "min-h-11 min-w-11";

/**
 * Touch point of sale: product grid by category, cart with quantities and an
 * order discount, live totals, payment method and the result of the attempt.
 * Totals come from the same pure PricingService the server uses, so the
 * expected total sent with the payment matches unless the catalog moved.
 */
export function PosTerminal({ products, ivaRateBp }: { products: PosProduct[]; ivaRateBp: number }) {
  const router = useRouter();
  const categories = useMemo(() => [...new Set(products.map((p) => p.categoryName))], [products]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const [category, setCategory] = useState<string | null>(null);
  const [cart, setCart] = useState<Map<number, number>>(new Map());
  const [discountMode, setDiscountMode] = useState<DiscountMode>("NONE");
  const [discountInput, setDiscountInput] = useState("");
  const [method, setMethod] = useState<Method>("CASH");
  const [cashInput, setCashInput] = useState("");
  const [card, setCard] = useState<TestCardId>("DEMO_APPROVED");
  const [reference, setReference] = useState("");
  const [identified, setIdentified] = useState(false);
  const [customer, setCustomer] = useState({ idType: "CEDULA" as "CEDULA" | "RUC", idNumber: "", name: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // One key per payment attempt: created on the first tap, reused by every resend of that same attempt.
  const attempt = useRef<{ key: string; payload: string } | null>(null);

  const lines = [...cart].filter(([id]) => byId.has(id)).map(([productId, quantity]) => ({ productId, quantity }));

  const discount: Discount | null = (() => {
    if (discountMode === "NONE" || discountInput.trim() === "") return { type: "NONE" };
    if (discountMode === "PERCENT") {
      const bp = parseIvaPercent(discountInput);
      return bp === null ? null : { type: "PERCENT", bp };
    }
    try {
      const cents = Money.parse(discountInput).cents;
      return cents >= 0 ? { type: "AMOUNT", cents } : null;
    } catch {
      return null;
    }
  })();

  const quote = (() => {
    if (lines.length === 0 || !discount) return null;
    try {
      return quoteOrder(lines.map((l) => ({ ...l, unitPriceCents: byId.get(l.productId)!.priceCents })), discount, ivaRateBp);
    } catch {
      return null; // discount above the subtotal
    }
  })();

  const cashCents = (() => {
    try {
      return Money.parse(cashInput).cents;
    } catch {
      return null;
    }
  })();

  const blocker =
    lines.length === 0
      ? "Agrega productos al carrito."
      : !discount
        ? "El descuento no es válido."
        : !quote
          ? "El descuento no puede superar el subtotal."
          : method === "CASH" && (cashCents === null || cashCents < quote.totalCents)
            ? "Ingresa el efectivo recibido (igual o mayor al total)."
            : method === "TRANSFER" && !/^[A-Z0-9]{6,20}$/.test(reference.trim().toUpperCase().replace(/\s+/g, ""))
              ? "Ingresa la referencia de la transferencia (6 a 20 letras o números)."
              : identified && (customer.name.trim() === "" || customer.idNumber.replace(/\D/g, "").length !== (customer.idType === "CEDULA" ? 10 : 13))
                ? "Completa la identificación del cliente (cédula 10 dígitos o RUC 13)."
                : null;

  /** Any edit after an attempt means a new attempt: the next tap gets a new key. */
  const edit = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    attempt.current = null;
    setOutcome(null);
    fn(...args);
  };

  const setQty = edit((productId: number, quantity: number) =>
    setCart((prev) => {
      const next = new Map(prev);
      if (quantity <= 0) next.delete(productId);
      else next.set(productId, Math.min(99, quantity));
      return next;
    }),
  );

  /** Sends the attempt, resending the same key and body on timeouts, network errors and IN_PROGRESS. */
  async function pay() {
    if (blocker || !quote || busy) return;
    const body = {
      lines,
      discount,
      customer: identified ? { type: "IDENTIFIED", ...customer } : { type: "FINAL_CONSUMER" },
      payment:
        method === "CASH"
          ? { method, tenderedCents: cashCents }
          : method === "TEST_CARD"
            ? { method, testCardId: card }
            : { method, reference },
      expectedTotalCents: quote.totalCents,
    };
    const payload = JSON.stringify(body);
    if (!attempt.current || attempt.current.payload !== payload) attempt.current = { key: crypto.randomUUID(), payload };
    const { key } = attempt.current;

    setBusy("Procesando pago…");
    setOutcome(null);
    try {
      for (let send = 1; send <= MAX_SENDS; send++) {
        let res: Response;
        try {
          res = await fetch("/api/sales/checkout", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: payload });
        } catch {
          setBusy("Verificando venta…");
          await sleep(500 * send);
          continue;
        }
        const data = (await res.json().catch(() => ({}))) as Approved & ErrorBody;
        if (res.status === 201) {
          attempt.current = null;
          setOutcome({ kind: "approved", sale: data });
          return;
        }
        if (res.status === 402) {
          attempt.current = null; // the next try (another card or method) is a new attempt
          setOutcome({ kind: "declined", message: data.error.message });
          return;
        }
        if (res.status === 409 && data.error?.code === "IN_PROGRESS") {
          setBusy("Verificando venta…");
          await sleep(Math.min(5, Number(res.headers.get("retry-after") ?? 1)) * 1000);
          continue;
        }
        if (res.status >= 500 && data.error?.code !== "DB_ERROR" && data.error?.code !== "TIME_BUDGET_EXCEEDED") {
          setBusy("Verificando venta…");
          await sleep(500 * send);
          continue;
        }
        attempt.current = null;
        const details = data.error?.shortages?.map((s) => `${s.name}: se necesitan ${s.required} ${s.unit}, hay ${s.available}`) ?? data.error?.issues?.map((i) => i.message);
        setOutcome({ kind: "error", message: data.error?.message ?? "No se pudo completar el cobro.", details });
        if (data.error?.code === "PRICE_CHANGED" || data.error?.code === "CATALOG_CHANGED") router.refresh();
        return;
      }
      setOutcome({ kind: "error", message: "No se pudo confirmar el cobro. Vuelve a tocar «Cobrar»: se verificará el mismo intento, sin duplicar la venta." });
    } finally {
      setBusy(null);
    }
  }

  /** Clears everything for the next customer and reloads prices and stock. */
  function newSale() {
    attempt.current = null;
    setCart(new Map());
    setDiscountMode("NONE");
    setDiscountInput("");
    setCashInput("");
    setReference("");
    setIdentified(false);
    setCustomer({ idType: "CEDULA", idNumber: "", name: "" });
    setOutcome(null);
    router.refresh();
  }

  if (outcome?.kind === "approved") return <SaleResult sale={outcome.sale} onNewSale={newSale} />;

  const visible = category ? products.filter((p) => p.categoryName === category) : products;

  return (
    // minmax(0, …) columns: the category tabs scroll inside their row instead of widening the page (on a phone the
    // browser would zoom the whole till out to fit it).
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
      <section aria-labelledby="pos-products" className="min-w-0">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="pos-products" className="text-lg font-bold">
            Productos
          </h2>
          <p className="text-sm text-muted-foreground" data-testid="pos-iva">
            IVA vigente: {formatIvaPercent(ivaRateBp)} %
          </p>
        </div>
        <div role="tablist" aria-label="Categorías" className="mb-4 flex gap-2 overflow-x-auto pb-1">
          {[null, ...categories].map((c) => (
            <button
              key={c ?? "all"}
              type="button"
              role="tab"
              aria-selected={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                TOUCH,
                "shrink-0 rounded-full border px-4 text-sm font-semibold",
                category === c ? "border-brand-brown bg-brand-yellow text-brand-brown" : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              {c ?? "Todos"}
            </button>
          ))}
        </div>
        {visible.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">No hay productos activos.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((p) => (
              <li
                key={p.id}
                data-testid="pos-product"
                data-product={p.name}
                className="relative min-w-0 rounded-xl border border-border bg-card p-2 transition has-[button:hover]:border-brand-brown-light has-[button:active]:translate-y-px"
              >
                <ProductImage src={p.imageUrl} alt={p.name} decorative />
                <span className="mt-2 block truncate text-sm font-semibold">{p.name}</span>
                <span className="block text-xs text-muted-foreground">{p.categoryName}</span>
                <span className="block text-lg font-bold" data-testid="pos-price">
                  {money(p.priceCents)}
                </span>
                {/*
                  The whole card is the touch target, but the button holds no visible text: its name
                  «Agregar <producto>» then never contradicts what is on screen (WCAG 2.5.3, axe).
                */}
                <button
                  type="button"
                  onClick={() => setQty(p.id, (cart.get(p.id) ?? 0) + 1)}
                  aria-label={`Agregar ${p.name}`}
                  className="absolute inset-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pos-cart" className="h-fit min-w-0 rounded-xl border border-border bg-card p-4 lg:sticky lg:top-4">
        <h2 id="pos-cart" className="mb-3 text-lg font-bold">
          Carrito
        </h2>
        {lines.length === 0 ? (
          <p className="mb-4 text-sm text-muted-foreground">Toca un producto para agregarlo.</p>
        ) : (
          <ul className="mb-4 divide-y divide-border" data-testid="cart">
            {lines.map(({ productId, quantity }) => {
              const p = byId.get(productId)!;
              return (
                <li key={productId} className="flex items-center gap-2 py-2" data-testid="cart-line" data-product={p.name}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{money(p.priceCents)} c/u</p>
                  </div>
                  <button type="button" className={cn(TOUCH, "rounded-lg border border-border")} onClick={() => setQty(productId, quantity - 1)} aria-label={`Quitar una unidad de ${p.name}`}>
                    {quantity === 1 ? <Trash2 className="mx-auto size-4" aria-hidden /> : <Minus className="mx-auto size-4" aria-hidden />}
                  </button>
                  <span className="w-8 text-center font-bold" data-testid="cart-qty">
                    {quantity}
                  </span>
                  <button type="button" className={cn(TOUCH, "rounded-lg border border-border")} onClick={() => setQty(productId, quantity + 1)} aria-label={`Agregar una unidad de ${p.name}`}>
                    <Plus className="mx-auto size-4" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <fieldset className="mb-4">
          <legend className="mb-2 text-sm font-semibold">Descuento</legend>
          <div className="mb-2 grid grid-cols-3 gap-2">
            {(["NONE", "PERCENT", "AMOUNT"] as const).map((m) => (
              <Choice key={m} selected={discountMode === m} onClick={edit(() => setDiscountMode(m))}>
                {{ NONE: "Sin descuento", PERCENT: "%", AMOUNT: "$" }[m]}
              </Choice>
            ))}
          </div>
          {discountMode !== "NONE" && (
            <input
              aria-label={discountMode === "PERCENT" ? "Descuento (%)" : "Descuento (USD)"}
              inputMode="decimal"
              value={discountInput}
              onChange={edit((e: React.ChangeEvent<HTMLInputElement>) => setDiscountInput(e.target.value))}
              placeholder={discountMode === "PERCENT" ? "10" : "1.50"}
              className={cn(TOUCH, "w-full rounded-lg border border-input bg-background px-3 text-base")}
            />
          )}
        </fieldset>

        <dl className="mb-4 space-y-1 text-sm" data-testid="totals">
          <Row label="Subtotal" value={quote ? money(quote.subtotalCents) : "—"} testId="total-subtotal" />
          <Row label="Descuento" value={quote ? `−${money(quote.discountCents)}` : "—"} testId="total-discount" />
          <Row label={`IVA ${formatIvaPercent(ivaRateBp)} %`} value={quote ? money(quote.ivaCents) : "—"} testId="total-iva" />
          <div className="flex items-baseline justify-between border-t border-border pt-2 text-xl font-bold">
            <dt>Total</dt>
            <dd data-testid="total-total">{quote ? money(quote.totalCents) : "—"}</dd>
          </div>
        </dl>

        <fieldset className="mb-4">
          <legend className="mb-2 text-sm font-semibold">Cliente</legend>
          <div className="mb-2 grid grid-cols-2 gap-2">
            <Choice selected={!identified} onClick={edit(() => setIdentified(false))}>
              Consumidor final
            </Choice>
            <Choice selected={identified} onClick={edit(() => setIdentified(true))}>
              Con datos
            </Choice>
          </div>
          {identified && (
            <div className="grid gap-2">
              <div className="grid grid-cols-2 gap-2">
                {(["CEDULA", "RUC"] as const).map((t) => (
                  <Choice key={t} selected={customer.idType === t} onClick={edit(() => setCustomer((c) => ({ ...c, idType: t })))}>
                    {t === "CEDULA" ? "Cédula" : "RUC"}
                  </Choice>
                ))}
              </div>
              <input aria-label="Número de identificación" inputMode="numeric" value={customer.idNumber} onChange={edit((e: React.ChangeEvent<HTMLInputElement>) => setCustomer((c) => ({ ...c, idNumber: e.target.value })))} className={cn(TOUCH, "rounded-lg border border-input bg-background px-3 text-base")} />
              <input aria-label="Nombre del cliente" value={customer.name} onChange={edit((e: React.ChangeEvent<HTMLInputElement>) => setCustomer((c) => ({ ...c, name: e.target.value })))} className={cn(TOUCH, "rounded-lg border border-input bg-background px-3 text-base")} />
            </div>
          )}
        </fieldset>

        <fieldset className="mb-4">
          <legend className="mb-2 text-sm font-semibold">Forma de pago</legend>
          <div className="mb-2 grid grid-cols-3 gap-2">
            {(["CASH", "TEST_CARD", "TRANSFER"] as const).map((m) => (
              <Choice key={m} selected={method === m} onClick={edit(() => setMethod(m))}>
                {{ CASH: "Efectivo", TEST_CARD: "Tarjeta de prueba", TRANSFER: "Transferencia" }[m]}
              </Choice>
            ))}
          </div>
          {method === "CASH" && (
            <div className="grid gap-1">
              <input aria-label="Efectivo recibido (USD)" inputMode="decimal" value={cashInput} onChange={edit((e: React.ChangeEvent<HTMLInputElement>) => setCashInput(e.target.value))} placeholder="20.00" className={cn(TOUCH, "rounded-lg border border-input bg-background px-3 text-base")} />
              {quote && cashCents !== null && cashCents >= quote.totalCents && (
                <p className="text-sm" data-testid="cash-change">
                  Vuelto: <strong>{money(cashCents - quote.totalCents)}</strong>
                </p>
              )}
            </div>
          )}
          {method === "TEST_CARD" && (
            <div className="grid gap-2" role="radiogroup" aria-label="Tarjeta de prueba">
              {(Object.keys(TEST_CARDS) as TestCardId[]).map((id) => (
                <Choice key={id} role="radio" selected={card === id} onClick={edit(() => setCard(id))}>
                  {TEST_CARDS[id].label}
                </Choice>
              ))}
              <p className="text-xs text-muted-foreground">Tarjetas ficticias de demostración: no se ingresan números ni se realiza ningún cobro.</p>
            </div>
          )}
          {method === "TRANSFER" && (
            <input aria-label="Referencia de la transferencia" value={reference} onChange={edit((e: React.ChangeEvent<HTMLInputElement>) => setReference(e.target.value))} placeholder="TRF123456" className={cn(TOUCH, "w-full rounded-lg border border-input bg-background px-3 text-base uppercase")} />
          )}
        </fieldset>

        {outcome && (
          <div role="alert" data-testid="pos-outcome" data-kind={outcome.kind} className="mb-3 rounded-lg border border-brand-red bg-brand-red/10 p-3 text-sm text-brand-brown">
            <p className="font-semibold">{outcome.message}</p>
            {outcome.kind === "error" && outcome.details && outcome.details.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {outcome.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {blocker && lines.length > 0 && <p className="mb-2 text-sm text-muted-foreground">{blocker}</p>}
        <button
          type="button"
          onClick={pay}
          disabled={!!blocker || !!busy}
          aria-busy={!!busy}
          className={cn("min-h-14 w-full rounded-xl bg-primary px-4 text-lg font-bold text-primary-foreground disabled:opacity-50")}
        >
          {busy ?? (quote ? `Cobrar ${money(quote.totalCents)}` : "Cobrar")}
        </button>
      </section>
    </div>
  );
}

/** A large selectable option (segmented control). Selected = yellow with brown text (D-018). */
function Choice({ selected, onClick, children, role }: { selected: boolean; onClick: () => void; children: React.ReactNode; role?: "radio" }) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === "radio" ? selected : undefined}
      aria-pressed={role ? undefined : selected}
      onClick={onClick}
      className={cn(
        TOUCH,
        "rounded-lg border px-2 text-sm font-semibold",
        selected ? "border-brand-brown bg-brand-yellow text-brand-brown" : "border-border bg-background text-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

/** A label/value line of the totals. */
function Row({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd data-testid={testId}>{value}</dd>
    </div>
  );
}

/** The confirmed sale and its internal invoice. The approval is simulated: it is not a charge (T13). */
function SaleResult({ sale, onNewSale }: { sale: Approved; onNewSale: () => void }) {
  return (
    <section aria-labelledby="sale-ok" data-testid="sale-result" className="mx-auto max-w-lg rounded-xl border border-border bg-card p-6">
      <h2 id="sale-ok" className="text-2xl font-bold">
        Venta registrada
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Pago aprobado por el simulador ({sale.payment.label}). No se realizó ningún cobro real.</p>
      <dl className="mt-4 space-y-1">
        <div className="flex justify-between">
          <dt>Factura interna</dt>
          <dd className="font-mono font-bold" data-testid="invoice-number">
            {sale.invoice.number}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Cliente</dt>
          <dd>{sale.invoice.customerName ?? "Consumidor final"}</dd>
        </div>
      </dl>
      <ul className="my-4 divide-y divide-border text-sm">
        {sale.lines.map((l) => (
          <li key={l.productId} className="flex justify-between py-1">
            <span>
              {l.quantity} × {l.name}
            </span>
            <span>{money(l.lineTotalCents)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-1 text-sm">
        <Row label="Subtotal" value={money(sale.totals.subtotalCents)} testId="sale-subtotal" />
        <Row label="Descuento" value={`−${money(sale.totals.discountCents)}`} testId="sale-discount" />
        <Row label={`IVA ${formatIvaPercent(sale.totals.ivaRateBp)} %`} value={money(sale.totals.ivaCents)} testId="sale-iva" />
        <div className="flex justify-between border-t border-border pt-2 text-xl font-bold">
          <dt>Total</dt>
          <dd data-testid="sale-total">{money(sale.totals.totalCents)}</dd>
        </div>
        {sale.payment.changeCents !== null && <Row label="Vuelto" value={money(sale.payment.changeCents)} testId="sale-change" />}
        {sale.payment.transferReference && <Row label="Referencia" value={sale.payment.transferReference} testId="sale-reference" />}
      </dl>
      <Link
        href={`/pos/facturas/${sale.invoice.id}`}
        data-testid="open-invoice"
        className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-base font-semibold text-brand-brown focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Printer className="size-5" aria-hidden />
        Ver e imprimir factura
      </Link>
      <button type="button" onClick={onNewSale} className="mt-3 min-h-14 w-full rounded-xl bg-primary px-4 text-lg font-bold text-primary-foreground">
        Nueva venta
      </button>
    </section>
  );
}
