import Image from "next/image";
import { IceCreamCone } from "lucide-react";
import { cn } from "@/lib/utils";
import { isIllustrationUrl } from "@/modules/catalog/domain/product-image";

/**
 * Product picture, or the brand placeholder when there is none (D-014:
 * image_url NULL). A photo fills its frame (cropped); a seeded illustration
 * (D-038: a transparent cut-out) is drawn whole, with a margin, on the
 * frame's light beige. `unoptimized`: pictures are already sized WebP (seed) or
 * come straight from Blob, so the Image Optimization API would only add cost.
 */
export function ProductImage({
  src,
  alt,
  className,
  sizes = "(max-width: 640px) 50vw, 240px",
  decorative = false,
}: {
  src: string | null;
  alt: string;
  className?: string;
  sizes?: string;
  /** Inside a control already named after the product (the POS buttons): hidden from assistive tech, so the name is not read twice. */
  decorative?: boolean;
}) {
  return (
    <div className={cn("relative aspect-[4/3] overflow-hidden rounded-lg bg-brand-beige/40", className)}>
      {src ? (
        <Image
          src={src}
          alt={decorative ? "" : alt}
          fill
          sizes={sizes}
          unoptimized
          data-illustration={isIllustrationUrl(src) || undefined}
          className={isIllustrationUrl(src) ? "object-contain p-[10%]" : "object-cover"}
        />
      ) : (
        <div
          className="flex size-full items-center justify-center"
          {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": `${alt} (sin foto)` })}
          data-testid="image-placeholder"
        >
          <IceCreamCone className="size-1/3 text-brand-brown-light" aria-hidden />
        </div>
      )}
    </div>
  );
}
