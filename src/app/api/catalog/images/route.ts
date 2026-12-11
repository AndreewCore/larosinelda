import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, readUploadedImage } from "@/shared/http";
import { MAX_IMAGE_BYTES } from "@/shared/images/image-file";

/**
 * POST /api/catalog/images — multipart field `file`; JPEG, PNG or WebP up to
 * 4 MB, checked by its bytes. Returns the stored URL for the product form
 * (administrators).
 */
export const POST = handleRoute(async (request) => {
  await requirePermission("catalog.manage");
  const data = await readUploadedImage(request, "file", MAX_IMAGE_BYTES);
  return Response.json(await getContainer().catalog.uploadImage(data), { status: 201 });
});
