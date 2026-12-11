import Image from "next/image";
import { IceCreamCone } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Product picture, or the brand placeholder when there is none (D-014:
 * image_url NULL). `unoptimized`: pictures are already sized WebP (seed) or
 * come straight from Blob, so the Image Optimization API would only add cost.
 */
export function ProductImage({ src, alt, className, sizes = "(max-width: 640px) 50vw, 240px" }: { src: string | null; alt: string; className?: string; sizes?: string }) {
  return (
    <div className={cn("relative aspect-[4/3] overflow-hidden rounded-lg bg-brand-beige/40", className)}>
      {src ? (
        <Image src={src} alt={alt} fill sizes={sizes} unoptimized className="object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center" role="img" aria-label={`${alt} (sin foto)`} data-testid="image-placeholder">
          <IceCreamCone className="size-1/3 text-brand-brown-light" aria-hidden />
        </div>
      )}
    </div>
  );
}
