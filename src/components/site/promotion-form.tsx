"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/staff/api-client";
import { PROMOTION_DESCRIPTION_MAX, PROMOTION_TITLE_MAX } from "@/modules/promotions/domain/promotion";
import { TextField } from "./form-bits";
import { ImageField } from "./image-field";

export type EditablePromotion = {
  id: number;
  title: string;
  description: string | null;
  imageUrl: string | null;
  startsOn: string | null;
  endsOn: string | null;
  sortOrder: number;
  updatedAt: number;
};

/**
 * Create or edit a promotion. Dates are Ecuador days and both are included;
 * blank means no limit. Editing sends the `updatedAt` it loaded.
 */
export function PromotionForm({ promotion }: { promotion?: EditablePromotion }) {
  const router = useRouter();
  const [imageUrl, setImageUrl] = useState(promotion?.imageUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Saves through the API and goes back to the list. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const sortOrder = Number(data.get("sortOrder") || 0);
    const fields = {
      title: String(data.get("title") ?? ""),
      description: String(data.get("description") ?? ""),
      startsOn: String(data.get("startsOn") ?? ""),
      endsOn: String(data.get("endsOn") ?? ""),
      sortOrder: Number.isInteger(sortOrder) ? sortOrder : -1,
      imageUrl,
    };
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = promotion
      ? await callApi(`/api/promotions/${promotion.id}`, { method: "PATCH", json: { expectedUpdatedAt: promotion.updatedAt, ...fields } })
      : await callApi("/api/promotions", { method: "POST", json: fields });
    if (result.ok) {
      router.push("/admin/promociones");
      router.refresh();
      return;
    }
    setSaving(false);
    setError(result.message);
    setFieldErrors(Object.fromEntries(result.issues.map((i) => [i.path, i.message])));
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6 md:grid-cols-[1fr_280px]">
      <div className="space-y-4">
        <TextField name="title" label="Título" defaultValue={promotion?.title} error={fieldErrors.title} maxLength={PROMOTION_TITLE_MAX} required />
        <TextField name="description" label="Descripción (opcional)" defaultValue={promotion?.description} error={fieldErrors.description} maxLength={PROMOTION_DESCRIPTION_MAX} multiline />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="startsOn" label="Desde (opcional)" type="date" defaultValue={promotion?.startsOn} error={fieldErrors.startsOn} maxLength={10} />
          <TextField name="endsOn" label="Hasta (opcional)" type="date" defaultValue={promotion?.endsOn} error={fieldErrors.endsOn} maxLength={10} hint="Incluye ese día completo." />
        </div>
        <TextField name="sortOrder" label="Orden" type="number" defaultValue={String(promotion?.sortOrder ?? 0)} error={fieldErrors.sortOrder} maxLength={3} hint="Las de menor número aparecen primero." />
      </div>
      <ImageField id="image" label="Imagen" value={imageUrl} onChange={setImageUrl} onUploadingChange={setUploading} error={fieldErrors.imageUrl} aspectClassName="aspect-[4/5]" />
      <div className="space-y-3 md:col-span-2" aria-live="assertive">
        {error ? (
          <Alert variant="destructive" id="promotion-error">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold sm:w-auto" disabled={saving || uploading} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {saving ? "Guardando…" : promotion ? "Guardar cambios" : "Crear promoción"}
        </Button>
      </div>
    </form>
  );
}
