"use client";

import { AlertCircle, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { cn } from "@/lib/utils";
import { MAX_IMAGE_BYTES } from "@/shared/images/image-file";
import { Money } from "@/shared/money";
import { ProductImage } from "./product-image";

type CategoryOption = { id: number; name: string; active: boolean };
export type EditableProduct = {
  id: number;
  name: string;
  description: string | null;
  categoryId: number;
  priceCents: number;
  imageUrl: string | null;
  version: number;
};

/** "4.50" from 450; the form edits dollars, the API takes cents (R4). */
function centsToInput(cents: number): string {
  return Money.fromCents(cents).format().replace(/[$,]/g, "");
}

/** Cents from what was typed ("4.5", "4,50", "$4.50"), or null if it is not a valid non-negative amount. */
function parsePrice(input: string): number | null {
  try {
    const money = Money.parse(input.replace(/^\$/, "").replace(",", "."));
    return money.isNegative() ? null : money.cents;
  } catch {
    return null;
  }
}

/**
 * Create or edit a product. Pictures upload as soon as they are chosen (the
 * API validates type and size by the bytes); the URL is saved with the form.
 * Editing sends the version it loaded, so a concurrent change is reported
 * instead of overwritten.
 */
export function ProductForm({ categories, product }: { categories: CategoryOption[]; product?: EditableProduct }) {
  const router = useRouter();
  const [imageUrl, setImageUrl] = useState<string | null>(product?.imageUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Uploads the chosen file and keeps its URL; nothing is saved to the product yet. */
  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // allow picking the same file again after an error
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setFieldErrors((f) => ({ ...f, imageUrl: "La imagen supera el máximo de 4 MB." }));
      return;
    }
    setUploading(true);
    setFieldErrors((f) => {
      const next = { ...f };
      delete next.imageUrl;
      return next;
    });
    const form = new FormData();
    form.set("file", file);
    const result = await callApi<{ url: string }>("/api/catalog/images", { method: "POST", form });
    setUploading(false);
    if (result.ok) setImageUrl(result.data.url);
    else setFieldErrors((f) => ({ ...f, imageUrl: result.message }));
  }

  /** Validates locally what can be checked here, then saves through the API. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const priceCents = parsePrice(String(data.get("price") ?? ""));
    if (priceCents === null) {
      setFieldErrors({ priceCents: "Escribe el precio en dólares, por ejemplo 4.50." });
      return;
    }
    const fields = {
      name: String(data.get("name") ?? ""),
      categoryId: Number(data.get("categoryId")),
      priceCents,
      description: String(data.get("description") ?? ""),
      imageUrl,
    };
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = product
      ? await callApi(`/api/catalog/products/${product.id}`, { method: "PATCH", json: { expectedVersion: product.version, ...fields } })
      : await callApi("/api/catalog/products", { method: "POST", json: fields });
    if (result.ok) {
      router.push("/admin/catalogo");
      router.refresh();
      return;
    }
    setSaving(false);
    setError(result.message);
    setFieldErrors(Object.fromEntries(result.issues.map((i) => [i.path, i.message])));
  }

  const invalid = (field: string) => (fieldErrors[field] ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {});
  const hint = (field: string) =>
    fieldErrors[field] ? (
      <p id={`${field}-error`} className="text-sm font-medium text-destructive">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6 md:grid-cols-[1fr_280px]">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="name">Nombre</Label>
          <Input id="name" name="name" required maxLength={80} defaultValue={product?.name} className="h-11" {...invalid("name")} />
          {hint("name")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="categoryId">Categoría</Label>
            <select id="categoryId" name="categoryId" required defaultValue={product?.categoryId ?? categories.find((c) => c.active)?.id} className={cn(fieldClassName, "h-11")} {...invalid("categoryId")}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.active ? "" : " (inactiva)"}
                </option>
              ))}
            </select>
            {hint("categoryId")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="price">Precio (USD)</Label>
            <Input
              id="price"
              name="price"
              inputMode="decimal"
              autoComplete="off"
              required
              placeholder="4.50"
              defaultValue={product ? centsToInput(product.priceCents) : ""}
              className="h-11"
              {...invalid("priceCents")}
            />
            {hint("priceCents")}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">Descripción (opcional)</Label>
          <textarea id="description" name="description" rows={3} maxLength={500} defaultValue={product?.description ?? ""} className={cn(fieldClassName, "py-2")} {...invalid("description")} />
          {hint("description")}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="image">Foto</Label>
        <ProductImage src={imageUrl} alt="Vista previa de la foto" />
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="lg" disabled={uploading}>
            <label htmlFor="image" className="cursor-pointer">
              {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}
              {uploading ? "Subiendo…" : imageUrl ? "Cambiar foto" : "Subir foto"}
            </label>
          </Button>
          {imageUrl ? (
            <Button type="button" variant="ghost" size="lg" onClick={() => setImageUrl(null)}>
              <Trash2 aria-hidden />
              Quitar
            </Button>
          ) : null}
        </div>
        <input id="image" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onFile} disabled={uploading} {...invalid("imageUrl")} />
        <p className="text-sm text-muted-foreground">JPEG, PNG o WebP, hasta 4 MB.</p>
        {hint("imageUrl")}
      </div>

      <div className="space-y-3 md:col-span-2" aria-live="assertive">
        {error ? (
          <Alert variant="destructive" id="product-error">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold sm:w-auto" disabled={saving || uploading} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {saving ? "Guardando…" : product ? "Guardar cambios" : "Crear producto"}
        </Button>
      </div>
    </form>
  );
}
