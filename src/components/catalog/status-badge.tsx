import { Badge } from "@/components/ui/badge";

/** Active/inactive pill. Brown text on sky and muted backgrounds (AA, D-018; never white on sky). */
export function StatusBadge({ active, inactiveLabel = "Inactivo" }: { active: boolean; inactiveLabel?: string }) {
  return active ? (
    <Badge className="bg-brand-sky text-brand-brown">Activo</Badge>
  ) : (
    <Badge className="border-brand-brown-light bg-muted text-brand-brown">{inactiveLabel}</Badge>
  );
}
