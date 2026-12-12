import Link from "next/link";
import { Suspense } from "react";
import { AnimatedBrandLogo } from "@/components/brand/interaction/animated-logo";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LoginForm } from "./login-form";
import { NOINDEX_ROBOTS } from "@/shared/seo";

export const metadata = { title: "Ingreso del personal · La Rosinelda", robots: NOINDEX_ROBOTS };

/** Staff login. Static shell; the form reads `?next=` so it renders behind <Suspense>. */
export default function LoginPage() {
  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden bg-muted px-4 py-10">
      {/* Decorative blobs in the "fresh" and "highlight" brand colours. */}
      <div aria-hidden className="pointer-events-none absolute -top-24 -left-24 size-72 rounded-full bg-brand-sky/40 blur-2xl" />
      <div aria-hidden className="pointer-events-none absolute -right-20 -bottom-24 size-80 rounded-full bg-brand-yellow/40 blur-2xl" />
      <Card className="relative w-full max-w-sm shadow-lg">
        <CardHeader className="items-center text-center">
          <AnimatedBrandLogo width={150} className="mx-auto" />
          <h1 className="mt-3 text-2xl font-bold tracking-tight">Ingreso del personal</h1>
          <CardDescription>Caja y administración</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<FormSkeleton />}>
            <LoginForm />
          </Suspense>
          <p className="mt-6 text-center text-sm">
            <Link href="/" className="font-semibold text-brand-brown underline-offset-4 hover:underline">
              Volver al sitio
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}

/** Placeholder with the form's footprint while it hydrates. */
function FormSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}
