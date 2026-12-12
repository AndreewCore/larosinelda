import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Label } from "@/components/ui/label";

/**
 * Plain GET form for the panel's day (Ecuador): the day lives in the URL, so
 * it reloads and works without client JavaScript. «Hoy» clears it.
 */
export function DayPicker({ day, isToday }: { day?: string; isToday: boolean }) {
  return (
    <form method="get" action="/admin" className="flex flex-wrap items-end gap-3" data-testid="day-picker">
      <div className="space-y-1">
        <Label htmlFor="panel-day">Día</Label>
        <input id="panel-day" name="day" type="date" defaultValue={day} className={`${fieldClassName} h-11 w-44`} />
      </div>
      <Button type="submit" size="lg" className="h-11 px-4 text-base">
        <CalendarDays aria-hidden />
        Ver día
      </Button>
      {isToday ? null : (
        <Button asChild variant="outline" size="lg" className="h-11 px-4 text-base">
          <Link href="/admin">Hoy</Link>
        </Button>
      )}
    </form>
  );
}
