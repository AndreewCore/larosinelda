import { z } from "zod";
import { isUrlOnHost, SOCIAL_HOSTS } from "@/modules/site/domain/shop-info";
import { normalizeName } from "@/shared/text";

/** PUT /api/site/shop-info body (T3). Strict and complete: every field travels, null clears it. */

/** Optional text: trimmed, blank becomes null so the site hides it. */
const text = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((v) => (v.trim() === "" ? null : v.trim()))
    .pipe(z.string().max(max, { error: `Máximo ${max} caracteres.` }).nullable())
    .nullable();

const phone = (label: string) =>
  text(30).refine((v) => v === null || /^\+?[\d\s()-]{7,20}$/.test(v), { error: `${label}: solo dígitos, espacios, guiones o «+», de 7 a 20.` });

const social = (key: keyof typeof SOCIAL_HOSTS, label: string) =>
  text(300).refine((v) => v === null || isUrlOnHost(v, SOCIAL_HOSTS[key]), {
    error: `Pega el enlace https de ${label} (${SOCIAL_HOSTS[key][0]}).`,
  });

export const UpdateShopInfoSchema = z.strictObject({
  /** `updatedAt` the form loaded; a different one means someone else saved meanwhile. */
  expectedUpdatedAt: z.int().positive(),
  name: z
    .string({ error: "Ingresa el nombre." })
    .max(400)
    .transform(normalizeName)
    .pipe(z.string().min(1, { error: "Ingresa el nombre." }).max(80, { error: "Máximo 80 caracteres." })),
  tagline: text(120),
  about: text(1000),
  address: text(200),
  city: text(80),
  phone: phone("Teléfono"),
  whatsappUrl: social("whatsappUrl", "WhatsApp"),
  email: text(200).refine((v) => v === null || z.email().safeParse(v).success, { error: "Escribe un correo válido." }),
  openingHours: text(200),
  instagramUrl: social("instagramUrl", "Instagram"),
  facebookUrl: social("facebookUrl", "Facebook"),
  tiktokUrl: social("tiktokUrl", "TikTok"),
  /** Ownership of the URL (our ImageStorage) is checked by the use case. */
  heroImageUrl: z.string().min(1).max(1000).nullable(),
  /** Whether it is a product the site can show is checked by the use case. */
  featuredProductId: z.int().positive().nullable(),
});
export type UpdateShopInfoInput = z.output<typeof UpdateShopInfoSchema>;

/** Longest note under the «Helado del día» card. */
export const DAILY_NOTE_MAX = 120;

/** PUT /api/site/daily body (D-045): a product id, or null to take the card down, and an optional short note. */
export const UpdateDailySchema = z.strictObject({
  productId: z.int().positive().nullable(),
  note: text(DAILY_NOTE_MAX),
});
export type UpdateDailyInput = z.output<typeof UpdateDailySchema>;
