"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/staff/api-client";
import type { ShopInfo } from "@/modules/site/domain/shop-info";
import { Label } from "@/components/ui/label";
import { fieldClassName } from "@/components/ui/field-styles";
import { cn } from "@/lib/utils";
import { TextField } from "./form-bits";
import { ImageField } from "./image-field";

const TEXT_FIELDS = ["name", "tagline", "about", "address", "city", "phone", "whatsappUrl", "email", "openingHours", "instagramUrl", "facebookUrl", "tiktokUrl"] as const;

/**
 * Edits the shop's public information (M8). Every field travels on save and a
 * blank one is cleared, so the public site hides it. Sends the `updatedAt` it
 * loaded, so a concurrent change is reported instead of overwritten.
 */
/** A product the hero can name: active, in an active category. */
export type FeaturableProduct = { id: number; name: string; categoryName: string };

export function ShopInfoForm({ info, products }: { info: ShopInfo; products: FeaturableProduct[] }) {
  const router = useRouter();
  const [heroImageUrl, setHeroImageUrl] = useState(info.heroImageUrl);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Saves the whole form through the API and refreshes the page with what was stored. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(TEXT_FIELDS.map((f) => [f, String(data.get(f) ?? "")]));
    const featured = String(data.get("featuredProductId") ?? "");
    setSaving(true);
    setMessage(null);
    setFieldErrors({});
    const result = await callApi("/api/site/shop-info", { method: "PUT", json: { expectedUpdatedAt: info.updatedAt, ...fields, heroImageUrl, featuredProductId: featured === "" ? null : Number(featured) } });
    setSaving(false);
    if (result.ok) {
      setMessage({ kind: "ok", text: "Información guardada. El sitio público ya la muestra." });
      router.refresh();
      return;
    }
    setMessage({ kind: "error", text: result.message });
    setFieldErrors(Object.fromEntries(result.issues.map((i) => [i.path, i.message])));
  }

  const field = (name: (typeof TEXT_FIELDS)[number], label: string, maxLength: number, extra: Partial<Parameters<typeof TextField>[0]> = {}) => (
    <TextField name={name} label={label} defaultValue={info[name]} error={fieldErrors[name]} maxLength={maxLength} {...extra} />
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <fieldset className="space-y-4">
        <legend className="mb-2 text-lg font-bold">Presentación</legend>
        {field("name", "Nombre", 80, { required: true })}
        {field("tagline", "Frase de presentación", 120, { hint: "Se muestra bajo el nombre." })}
        {field("about", "Sobre el local (opcional)", 1000, { multiline: true })}
        <ImageField
          id="heroImage"
          label="Imagen de portada"
          value={heroImageUrl}
          onChange={setHeroImageUrl}
          onUploadingChange={setUploading}
          error={fieldErrors.heroImageUrl}
          aspectClassName="aspect-[4/4.6] max-w-xs"
        />
        <div className="space-y-1.5">
          <Label htmlFor="featuredProductId">Producto de la portada</Label>
          <select
            id="featuredProductId"
            name="featuredProductId"
            defaultValue={info.featuredProductId ?? ""}
            aria-invalid={fieldErrors.featuredProductId ? true : undefined}
            aria-describedby={cn("featuredProductId-hint", fieldErrors.featuredProductId && "featuredProductId-error")}
            className={cn(fieldClassName, "h-11")}
          >
            <option value="">Ninguno (solo la foto)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.categoryName}
              </option>
            ))}
          </select>
          <p id="featuredProductId-hint" className="text-sm text-muted-foreground">
            Su nombre y su precio de la carta aparecen sobre la imagen de portada.
          </p>
          {fieldErrors.featuredProductId ? (
            <p id="featuredProductId-error" className="text-sm font-medium text-destructive">
              {fieldErrors.featuredProductId}
            </p>
          ) : null}
        </div>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-lg font-bold">Contacto y horario</legend>
        {field("address", "Dirección", 200)}
        {field("city", "Ciudad", 80)}
        {field("phone", "Teléfono", 30, { type: "tel" })}
        {field("email", "Correo", 200, { type: "email" })}
        {field("openingHours", "Horario", 200)}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-lg font-bold">Redes sociales y WhatsApp</legend>
        {field("facebookUrl", "Facebook", 300, { type: "url", hint: "Enlace https de facebook.com." })}
        {field("instagramUrl", "Instagram", 300, { type: "url", hint: "Enlace https de instagram.com." })}
        {field("whatsappUrl", "WhatsApp", 300, { type: "url", hint: "Enlace https://wa.me/ con el número y código de país." })}
        {field("tiktokUrl", "TikTok", 300, { type: "url" })}
      </fieldset>
      <p className="text-sm text-muted-foreground">Los campos vacíos no aparecen en el sitio público.</p>
      <div className="space-y-3" aria-live="polite">
        {message ? (
          <Alert variant={message.kind === "error" ? "destructive" : "default"} id="shop-info-message">
            {message.kind === "error" ? <AlertCircle aria-hidden /> : <CheckCircle2 aria-hidden />}
            <AlertDescription>{message.text}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold sm:w-auto" disabled={saving || uploading} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {saving ? "Guardando…" : "Guardar información"}
        </Button>
      </div>
    </form>
  );
}
