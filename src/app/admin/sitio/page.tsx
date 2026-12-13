import Link from "next/link";
import { ExternalLink, Megaphone } from "lucide-react";
import { Suspense } from "react";
import { ShopInfoForm } from "@/components/site/shop-info-form";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Sitio público · La Rosinelda" };

/** /admin/sitio — the shop's information shown on the public site (administrators, M8). */
export default function SiteAdminPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SiteAdmin />
    </Suspense>
  );
}

/** Checks access (`site.manage` is administrators only) and loads the shop_info row. */
async function SiteAdmin() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/sitio");
  if (!allowed) return <AccessDenied user={user} area="el sitio público" />;
  const container = getContainer();
  const [info, products] = await Promise.all([container.site.getShopInfo(), container.catalog.listProducts("sellable")]);
  return (
    <>
      <PageBanner title="Sitio público">Presentación, contacto y horario. La carta y los precios salen del catálogo.</PageBanner>
      <div className="mb-6 flex flex-wrap gap-2">
        <Button asChild size="lg" variant="outline">
          <Link href="/" target="_blank">
            <ExternalLink aria-hidden />
            Ver el sitio
          </Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/admin/promociones">
            <Megaphone aria-hidden />
            Promociones
          </Link>
        </Button>
      </div>
      <Card className="max-w-3xl">
        <CardContent>
          {/* No key on updatedAt: a remount after saving would drop the confirmation; the new token arrives as a prop. */}
          <ShopInfoForm info={info} products={products.map(({ id, name, categoryName }) => ({ id, name, categoryName }))} />
        </CardContent>
      </Card>
    </>
  );
}
