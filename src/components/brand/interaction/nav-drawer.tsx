"use client";

import { Menu, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type NavDrawerProps = {
  /** Title of the panel, also its accessible name (e.g. "Menú"). */
  title: string;
  /** Extra classes for the trigger, e.g. "sm:hidden" so it only shows on phones. */
  triggerClassName?: string;
  /** Edge the panel slides from: the site's menu comes from the right, the staff menu from the left (D-042). */
  side?: "left" | "right";
  /** The panel's content: usually a <nav> with links. */
  children: ReactNode;
};

/**
 * Animated side menu for phones (Vibe Pack, D-032). Radix Dialog provides the
 * behaviour: focus trapped inside while open and returned to the button on
 * close, Esc and a tap outside close it, aria-expanded/aria-controls on the
 * button. The panel slides in from `side`; with prefers-reduced-motion it
 * just appears. Following a link closes it.
 */
export function NavDrawer({ title, triggerClassName, side = "right", children }: NavDrawerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  /** Closes the panel when a link inside it is followed. */
  function closeOnLink(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target as Element).closest("a[href]")) return;
    setOpen(false);
  }

  /**
   * However it closes (a link, Esc, a tap outside), the focus goes back to the
   * button without scrolling to it: Radix's own focus scrolled the page back to
   * the top and undid the jump to /#arma-tu-helado (D-040), and on a long staff
   * page it would jump away from where the user was (D-042).
   */
  function returnFocus(event: Event) {
    event.preventDefault();
    triggerRef.current?.focus({ preventScroll: true });
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        ref={triggerRef}
        className={cn(
          "inline-flex size-11 items-center justify-center rounded-full text-brand-brown outline-none hover:bg-muted",
          "focus-visible:ring-3 focus-visible:ring-ring/50",
          triggerClassName,
        )}
        data-testid="nav-drawer-trigger"
      >
        <Menu className="size-6" aria-hidden />
        <span className="sr-only">Abrir {title.toLowerCase()}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn(
            "fixed inset-0 z-40 bg-brand-brown/40",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
            "motion-reduce:animate-none!", // must beat the data-[state] selectors above
          )}
        />
        <Dialog.Content
          aria-describedby={undefined}
          onClick={closeOnLink}
          onCloseAutoFocus={returnFocus}
          data-testid="nav-drawer"
          className={cn(
            "fixed inset-y-0 z-50 flex w-[min(20rem,85vw)] flex-col bg-background shadow-xl outline-none",
            "duration-300 ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-200",
            side === "right"
              ? "right-0 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right"
              : "left-0 data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
            "motion-reduce:animate-none!", // must beat the data-[state] selectors above
          )}
        >
          <div className="flex items-center justify-between border-b border-brand-beige px-4 py-2">
            <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
            <Dialog.Close className="inline-flex size-11 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
              <X className="size-6" aria-hidden />
              <span className="sr-only">Cerrar {title.toLowerCase()}</span>
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
