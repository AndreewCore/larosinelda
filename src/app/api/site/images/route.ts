import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, readUploadedImage } from "@/shared/http";
import { MAX_IMAGE_BYTES } from "@/shared/images/image-file";

/**
 * POST /api/site/images — multipart field `file`; JPEG, PNG or WebP up to
 * 4 MB, checked by its bytes. Returns the stored URL for the site and
 * promotion forms (administrators).
 */
export const POST = handleRoute(async (request) => {
  await requirePermission("site.manage");
  const data = await readUploadedImage(request, "file", MAX_IMAGE_BYTES);
  return Response.json(await getContainer().site.uploadImage(data), { status: 201 });
});
