import type { SVGProps } from "react";
import { cn } from "@/lib/utils";
import type { ShopInfo } from "@/modules/site/domain/shop-info";

/*
 * Links to the shop's real networks (D-037). They are drawn in currentColor,
 * so they take the brand tokens of their surface (D-018) instead of each
 * network's own colours. Every link opens in a new tab with
 * rel="noopener noreferrer" and says so to screen readers.
 */

type IconProps = SVGProps<SVGSVGElement>;

/** Facebook's «f», simplified, filled with currentColor. */
export function FacebookIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M14.5 3H18v4h-2.6c-.6 0-.9.4-.9 1v2.5H18l-.5 4h-3V22h-4v-7.5H8v-4h2.5V7.6C10.5 4.9 12 3 14.5 3Z" />
    </svg>
  );
}

/** Instagram's camera outline (rounded square, lens and flash), stroked with currentColor. */
export function InstagramIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** WhatsApp's official glyph (the phone in a speech bubble), filled with currentColor: no green (D-018, D-039). */
export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

/** Read by screen readers after the name of every external link. */
export const NEW_TAB = "(se abre en otra pestaña)";
export const externalLinkProps = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Facebook and Instagram (and TikTok if the panel sets it) that exist in shop_info, in that order. */
export function socialNetworks(shop: Pick<ShopInfo, "facebookUrl" | "instagramUrl" | "tiktokUrl">) {
  return [
    { key: "facebook", name: "Facebook", url: shop.facebookUrl, Icon: FacebookIcon },
    { key: "instagram", name: "Instagram", url: shop.instagramUrl, Icon: InstagramIcon },
    { key: "tiktok", name: "TikTok", url: shop.tiktokUrl, Icon: null },
  ].filter((n): n is typeof n & { url: string } => n.url !== null);
}

/**
 * The floating WhatsApp button (D-039): bottom right of every public page,
 * brown with the white glyph (no green, D-018), named for screen readers.
 * It sits above the safe area and clear of the hero video's pause button
 * (bottom left) and of the builder's total (top of the screen on phones).
 */
export function WhatsAppFloat({ url }: { url: string }) {
  return (
    <a
      href={url}
      {...externalLinkProps}
      data-testid="whatsapp-float"
      aria-label={`WhatsApp ${NEW_TAB}`}
      className={cn(
        "fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex size-14 items-center justify-center rounded-full border-3 border-brand-white bg-brand-brown text-brand-white shadow-[3px_3px_0_var(--brand-red)] outline-none sm:right-6 sm:bottom-6 sm:size-16",
        "transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-brand-yellow motion-reduce:transition-none",
      )}
    >
      <WhatsAppIcon className="size-7 sm:size-8" />
    </a>
  );
}
