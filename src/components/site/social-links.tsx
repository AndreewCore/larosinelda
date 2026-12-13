import { MessageCircle } from "lucide-react";
import type { SVGProps } from "react";
import { cn } from "@/lib/utils";
import type { ShopInfo } from "@/modules/site/domain/shop-info";
import { pillButtonClass } from "./site-styles";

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

/** The chat bubble used for WhatsApp. */
export function WhatsAppIcon({ className }: { className?: string }) {
  return <MessageCircle className={className} strokeWidth={2.6} aria-hidden />;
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
 * The WhatsApp chat button. `compact` shows only the icon on phones (the
 * header), keeping the name for screen readers.
 */
export function WhatsAppButton({ url, compact = false, testId, className }: { url: string; compact?: boolean; testId: string; className?: string }) {
  return (
    <a
      href={url}
      {...externalLinkProps}
      data-testid={testId}
      className={cn(pillButtonClass("white", "red"), compact && "max-sm:size-[52px] max-sm:px-0", className)}
    >
      <WhatsAppIcon className="size-5 shrink-0" />
      <span className={cn(compact && "max-sm:sr-only")}>WhatsApp</span>
      <span className="sr-only">{NEW_TAB}</span>
    </a>
  );
}
