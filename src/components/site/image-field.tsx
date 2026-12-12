"use client";

import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { MAX_IMAGE_BYTES } from "@/shared/images/image-file";

type ImageFieldProps = {
  id: string;
  label: string;
  value: string | null;
  onChange: (url: string | null) => void;
  onUploadingChange: (uploading: boolean) => void;
  /** Error from the last save, shown under the field. */
  error?: string;
  /** Preview proportions, e.g. "aspect-[1600/609]" for the site cover. */
  aspectClassName: string;
};

/**
 * Picture of the site or of a promotion. The file uploads as soon as it is
 * chosen (`POST /api/site/images` checks it by its bytes); the URL is saved
 * with the form.
 */
export function ImageField({ id, label, value, onChange, onUploadingChange, error, aspectClassName }: ImageFieldProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const message = uploadError ?? error;

  /** Uploads the chosen file and hands its URL to the form. */
  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // allow picking the same file again after an error
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError("La imagen supera el máximo de 4 MB.");
      return;
    }
    setUploading(true);
    onUploadingChange(true);
    setUploadError(null);
    const form = new FormData();
    form.set("file", file);
    const result = await callApi<{ url: string }>("/api/site/images", { method: "POST", form });
    setUploading(false);
    onUploadingChange(false);
    if (result.ok) onChange(result.data.url);
    else setUploadError(result.message);
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className={`relative w-full overflow-hidden rounded-lg bg-muted ${aspectClassName}`}>
        {value ? (
          <Image src={value} alt={`Vista previa: ${label.toLowerCase()}`} fill sizes="480px" unoptimized className="object-contain" />
        ) : (
          <p className="flex size-full items-center justify-center p-4 text-center text-sm">Sin imagen: el sitio no la muestra.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="lg" disabled={uploading}>
          <label htmlFor={id} className="cursor-pointer">
            {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}
            {uploading ? "Subiendo…" : value ? "Cambiar imagen" : "Subir imagen"}
          </label>
        </Button>
        {value ? (
          <Button type="button" variant="ghost" size="lg" onClick={() => onChange(null)}>
            <Trash2 aria-hidden />
            Quitar
          </Button>
        ) : null}
      </div>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={onFile}
        disabled={uploading}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? `${id}-error` : undefined}
      />
      <p className="text-sm text-muted-foreground">JPEG, PNG o WebP, hasta 4 MB.</p>
      {message ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}
