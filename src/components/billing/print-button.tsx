"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog; the @media print rules leave only the ticket on paper. */
export function PrintButton() {
  return (
    <Button type="button" size="lg" className="h-11 w-full text-base font-semibold" onClick={() => window.print()} data-testid="print-invoice">
      <Printer aria-hidden />
      Imprimir
    </Button>
  );
}
