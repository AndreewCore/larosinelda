"use client";

import { AlertCircle, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { StatusBadge } from "./status-badge";

type CategoryRow = { id: number; name: string; slug: string; active: boolean; productCount: number };

/** Creates categories and (de)activates them. Inactive categories hide their products from the POS. */
export function CategoryManager({ categories }: { categories: CategoryRow[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<number | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Runs one API call, shows its error if any and reloads the server data. */
  async function run(key: number | "new", request: () => ReturnType<typeof callApi>): Promise<boolean> {
    setPending(key);
    setError(null);
    const result = await request();
    if (!result.ok) setError(result.message);
    router.refresh();
    setPending(null);
    return result.ok;
  }

  /** Creates the category typed in the form and clears it on success. */
  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "");
    const created = await run("new", () => callApi("/api/catalog/categories", { method: "POST", json: { name } }));
    if (created) form.reset();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onCreate} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="category-name">Nueva categoría</Label>
          <Input id="category-name" name="name" required maxLength={80} className="h-11" />
        </div>
        <Button type="submit" size="lg" className="h-11" disabled={pending !== null}>
          {pending === "new" ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
          Crear
        </Button>
      </form>
      <div aria-live="assertive">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {categories.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="category-row">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{c.name}</p>
              <p className="text-sm text-muted-foreground">
                {c.productCount} {c.productCount === 1 ? "producto" : "productos"}
              </p>
            </div>
            <StatusBadge active={c.active} inactiveLabel="Inactiva" />
            <Button
              type="button"
              variant="outline"
              disabled={pending !== null}
              onClick={() => run(c.id, () => callApi(`/api/catalog/categories/${c.id}`, { method: "PATCH", json: { active: !c.active } }))}
            >
              {pending === c.id ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {c.active ? "Desactivar" : "Activar"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
