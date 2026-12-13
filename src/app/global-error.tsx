"use client";

import { useEffect } from "react";

// global-error replaces the root layout, so globals.css and the font are not
// loaded: the brand colours (D-018) are written inline from the same HEX values.
const BROWN = "#61340E";
const RED = "#BB1F34";
const WHITE = "#FFFFFF";

/** Last-resort error page, used only when the root layout itself fails. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="es-EC">
      <body style={{ margin: 0, background: WHITE, color: BROWN, fontFamily: "'Myriad Pro', 'myriad-pro', 'Open Sans', system-ui, sans-serif" }}>
        <title>Error · La Rosinelda</title>
        <main role="alert" style={{ maxWidth: "32rem", margin: "0 auto", padding: "4rem 1rem" }}>
          <h1 style={{ fontSize: "1.875rem", margin: "0 0 1rem" }}>No pudimos cargar La Rosinelda</h1>
          <p style={{ fontSize: "1rem", margin: "0 0 1.5rem" }}>Inténtalo de nuevo en unos segundos.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ background: RED, color: WHITE, border: 0, borderRadius: "0.5rem", padding: "0.75rem 1.5rem", fontSize: "1rem", fontWeight: 600, cursor: "pointer" }}
          >
            Reintentar
          </button>
        </main>
      </body>
    </html>
  );
}
