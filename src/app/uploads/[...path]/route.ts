import { NotFoundError } from "@/shared/errors";
import { handleRoute } from "@/shared/http";
import { LocalDevStorage } from "@/shared/images/adapters";
import { resolveImageStorageMode } from "@/shared/images/config";

/**
 * GET /uploads/… — fallback for LocalDevStorage only (D-022). Next serves
 * public/uploads/ itself, but `next start` only knows the files that existed
 * when it started, so pictures uploaded afterwards would 404 until a restart.
 * Public on purpose: these are catalogue pictures, as public as the site that
 * shows them. Outside /api because it is static content, not an API. With
 * Vercel Blob configured (or on Vercel) it serves nothing.
 */
export const GET = handleRoute(async (_request, ctx: RouteContext<"/uploads/[...path]">) => {
  if (resolveImageStorageMode(process.env) !== "local-dev") throw new NotFoundError("La imagen no existe.");
  const file = await new LocalDevStorage().read((await ctx.params).path.join("/"));
  if (!file) throw new NotFoundError("La imagen no existe.");
  return new Response(Buffer.from(file.data), {
    headers: { "content-type": file.contentType, "cache-control": "public, max-age=0", "x-content-type-options": "nosniff" },
  });
});
