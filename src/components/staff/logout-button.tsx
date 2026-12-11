"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Ends the session server-side, then leaves with a full navigation so no staff UI stays cached. */
export function LogoutButton() {
  const [pending, setPending] = useState(false);

  /** Calls the logout endpoint; navigates to /login even if the network fails, since the cookie is httpOnly. */
  async function logout() {
    setPending(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      // A full navigation on purpose: it drops the client router cache, so no
      // staff page rendered for this session can be shown again after logout.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    }
  }

  return (
    <Button variant="outline" size="lg" onClick={logout} disabled={pending} aria-busy={pending}>
      <LogOut aria-hidden />
      {pending ? "Saliendo…" : "Salir"}
    </Button>
  );
}
