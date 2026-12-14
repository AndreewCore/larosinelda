import type { PieceId } from "@/modules/site/domain/ice-cream-builder";
import { slugify } from "@/shared/text";

/**
 * Initial catalogue of La Rosinelda (R9). Product lines and pictures come from
 * the client's photo shoot (assets/images/manifest.json). Flavours, cones,
 * cups and toppings have no photo: they use the ice cream builder's
 * AI-generated illustrations (D-038), and a product with neither keeps the
 * brand placeholder. The client material
 * has no price list, so prices are demo values in cents (D-021). Lines with
 * photos come first, so the POS opens on pictures, not placeholders.
 */

export type ProductSeed = {
  name: string;
  priceCents: number;
  description?: string;
  /** Manifest id of the picture (its 1600 px variant is uploaded, D-039); omitted → image_url NULL. */
  image?: string;
  /**
   * AI-generated illustration of public/brand/builder/ used as the product's
   * picture when the client's material has no photo of it (D-038). Never set
   * together with `image`; without either, image_url stays NULL (placeholder).
   */
  illustration?: PieceId;
};

export type CategorySeed = { slug: string; name: string; sortOrder: number; products: ProductSeed[] };
export type CatalogSeed = readonly CategorySeed[];

/**
 * Marks a description invented for the demonstration (D-037): the client's
 * material names the products but does not describe them. Returns the text
 * unchanged; it exists so every demo text is visible and greppable here.
 */
const demo = (text: string): string => text;

/**
 * The waffle basket holds three scoops since D-039 (two inside, one on top,
 * as the builder draws it). A catalogue seeded before still says two: the
 * seed upgrades it only while its description and recipe are the seeded ones.
 */
export const BASKET_DESCRIPTION = "Canasta crocante con tres bolas.";
/**
 * Products the seed no longer creates and deactivates where an earlier seed
 * left them (never deleted: past sales point at them). «Fruta picada» had no
 * illustration and the builder already offers fresa, kiwi and frambuesa
 * (participant, 2026-12-13).
 */
export const RETIRED_PRODUCTS = [{ categorySlug: "toppings", name: "Fruta picada" }] as const;

export const LEGACY_BASKET = { categorySlug: "conos", name: "Canasta de waffle", description: "Canasta crocante con dos bolas." } as const;

const flavour = (name: string): ProductSeed => ({
  name,
  priceCents: 100,
  description: "Una bola de helado artesanal.",
  illustration: `bola-${slugify(name)}` as PieceId,
});

export const CATALOG_SEED: CatalogSeed = [
  {
    slug: "sabores",
    name: "Sabores",
    sortOrder: 70,
    products: ["Mora", "Frutilla", "Guanábana", "Naranjilla", "Taxo", "Coco", "Chocolate", "Vainilla"].map(flavour),
  },
  {
    slug: "conos",
    name: "Conos",
    sortOrder: 80,
    products: [
      { name: "Cono simple", priceCents: 125, description: "Cono de galleta con una bola.", illustration: "cono-1" },
      { name: "Cono doble", priceCents: 200, description: "Cono de galleta con dos bolas.", illustration: "cono-2" },
      { name: "Canasta de waffle", priceCents: 250, description: BASKET_DESCRIPTION, illustration: "canasta" },
      // The ice cream builder's bases (D-038): added by the seed to an existing catalogue too.
      { name: "Cono triple", priceCents: 275, description: demo("Cono de galleta con tres bolas."), illustration: "cono-3" },
    ],
  },
  {
    slug: "vasos-y-copas",
    name: "Vasos y copas",
    sortOrder: 85,
    products: [
      { name: "Vaso de helado", priceCents: 200, description: demo("Vaso con dos bolas del sabor que elijas."), illustration: "vaso" },
      { name: "Copa de cristal", priceCents: 300, description: demo("Copa de cristal con tres bolas del sabor que elijas."), illustration: "copa" },
    ],
  },
  {
    slug: "copas",
    name: "Copas",
    sortOrder: 10,
    products: [
      { name: "Copa Rosinelda", priceCents: 450, description: "La copa de la casa, con frutas y salsa de frutilla.", image: "products/copa-rosinelda/p1145962" },
      { name: "Copa Tropical", priceCents: 400, description: "Helado con frutas tropicales.", image: "products/copa-tropical/p1146080" },
      { name: "Copa Amor", priceCents: 400, description: "Helado de chocolate con frutillas.", image: "products/copa-amor/p1146094" },
      { name: "Copa Mix", priceCents: 375, description: "Tres sabores con crema.", image: "products/copa-mix/p1146137" },
      { name: "Copa Payaso", priceCents: 350, description: "La favorita de los niños.", image: "products/copa-payaso/p1146156" },
      { name: "Copa Frisky", priceCents: 425, description: "Helado con frutos rojos y crema.", image: "products/copa-frisky/p1145865" },
      { name: "Banana Split", priceCents: 450, description: "Banana, tres bolas y salsas.", image: "products/banana-split/p1145990" },
    ],
  },
  {
    slug: "helados-de-palo",
    name: "Helados de palo",
    sortOrder: 30,
    products: [{ name: "Helado de palo", priceCents: 125, description: "De fruta natural.", image: "products/helados-de-palo/p1144726" }],
  },
  {
    slug: "frutas",
    name: "Frutas con crema",
    sortOrder: 20,
    products: [
      { name: "Fresas con crema", priceCents: 350, description: demo("Fresas frescas con crema batida."), image: "products/fresas-con-crema/p1146045" },
      { name: "Duraznos con crema", priceCents: 325, description: demo("Duraznos en almíbar con crema batida."), image: "products/duraznos-con-crema/p1146166" },
      { name: "Ensalada de frutas", priceCents: 350, description: "Frutas de temporada con helado.", image: "products/ensalada-de-frutas/p1144718" },
    ],
  },
  {
    slug: "toppings",
    name: "Toppings",
    sortOrder: 90,
    products: [
      { name: "Crema chantilly", priceCents: 50, description: demo("Una porción de crema batida."), illustration: "crema" },
      { name: "Salsa de chocolate", priceCents: 50, description: demo("Un chorrito de salsa de chocolate."), illustration: "salsa-chocolate" },
      { name: "Chispas de colores", priceCents: 40, description: demo("Chispas de azúcar de colores."), illustration: "top-chispas" },
      { name: "Galleta", priceCents: 50, description: demo("Una galleta crocante para acompañar."), illustration: "top-galleta" },
      // Toppings of the ice cream builder (D-038).
      { name: "Salsa de frutilla", priceCents: 50, description: demo("Un chorrito de salsa de frutilla."), illustration: "salsa-frutilla" },
      { name: "Barquillo", priceCents: 50, description: demo("Barquillo crocante en trocitos."), illustration: "top-barquillo" },
      { name: "Fresa picada", priceCents: 75, description: demo("Fresa fresca en cubitos."), illustration: "top-fresa" },
      { name: "Kiwi picado", priceCents: 75, description: demo("Kiwi fresco en cubitos."), illustration: "top-kiwi" },
      { name: "Frambuesa", priceCents: 75, description: demo("Frambuesas frescas."), illustration: "top-frambuesa" },
      { name: "Crema con chocolate", priceCents: 75, description: demo("Crema batida con hilos de salsa de chocolate."), illustration: "crema-chocolate" },
      { name: "Cereza", priceCents: 25, description: demo("Una cereza en almíbar para coronar."), illustration: "cereza" },
    ],
  },
  {
    slug: "bebidas",
    name: "Bebidas",
    sortOrder: 40,
    products: [
      { name: "Frozen de sabores", priceCents: 325, description: demo("Bebida helada y batida en el sabor que elijas."), image: "products/frozen-de-sabores/p1144761" },
      { name: "Granizado de sabores", priceCents: 250, description: demo("Hielo raspado con jarabe del sabor que elijas."), image: "products/granizados-de-sabores/p1146120-granizados-de-sabores" },
      { name: "Granizado natural", priceCents: 275, description: "Con fruta natural.", image: "products/granizado-natural/p1146110-granizados-de-sabores" },
    ],
  },
  {
    slug: "cafeteria",
    name: "Cafetería",
    sortOrder: 50,
    products: [
      { name: "Affogato", priceCents: 275, description: "Espresso sobre helado de vainilla.", image: "products/afogato/p1144877" },
      { name: "Latte frío", priceCents: 275, description: demo("Espresso con leche fría y hielo."), image: "products/late-frio/p1144848" },
      { name: "Mocaccino", priceCents: 250, description: demo("Espresso, chocolate y leche espumada."), image: "arts/mocaccino/arte" },
    ],
  },
  {
    slug: "dulces-y-salados",
    name: "Dulces y salados",
    sortOrder: 60,
    products: [
      { name: "Crepe", priceCents: 375, description: "Con helado, frutas y chocolate.", image: "products/crepes/p1146006" },
      { name: "Waffle", priceCents: 375, description: "Con helado y frutas.", image: "products/waffles/p1145909" },
      { name: "Sánduche", priceCents: 300, description: demo("Pan de la casa con jamón y queso."), image: "products/sanduches/p1144837" },
      { name: "Desayuno", priceCents: 450, description: "Café o jugo, pan y huevos.", image: "products/desayuno/p1160659" },
    ],
  },
];
