/*
 * The builder's counter (D-039): the prototype's backdrop, floor and shadow
 * redrawn with the brand tokens of D-018 only (no HEX, no new colour in
 * :root), mixed with color-mix where the prototype had in-between shades.
 */

/** Soft spotlight on the picture: white in the middle fading to beige at the edges. */
export const stageBackdropClass =
  "bg-[radial-gradient(ellipse_70%_55%_at_50%_42%,var(--brand-white)_0%,color-mix(in_srgb,var(--brand-beige)_35%,var(--brand-white))_55%,var(--brand-beige)_100%)]";

/** The counter's front edge the base stands on: light brown to brown, with a lighter top edge. */
export const counterClass =
  "bg-[linear-gradient(180deg,var(--brand-brown-light)_0%,var(--brand-brown)_100%)] shadow-[inset_0_2px_0_color-mix(in_srgb,var(--brand-beige)_70%,transparent)]";

/** The shadow under the base: a brown ellipse fading out. */
export const floorShadowClass = "bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--brand-brown)_45%,transparent),transparent)]";
