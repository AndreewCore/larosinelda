/**
 * Initial catalogue of La Rosinelda (R9). Product lines and pictures come from
 * the client's photo shoot (assets/images/manifest.json); flavours, cones and
 * toppings have no photos and use the brand placeholder. The client material
 * has no price list, so prices are demo values in cents (D-021). Lines with
 * photos come first, so the POS opens on pictures, not placeholders.
 */

export type ProductSeed = {
  name: string;
  priceCents: number;
  description?: string;
  /** Manifest id of the picture (its 480 px variant is uploaded); omitted → image_url NULL. */
  image?: string;
};

export type CategorySeed = { slug: string; name: string; sortOrder: number; products: ProductSeed[] };
export type CatalogSeed = readonly CategorySeed[];

const flavour = (name: string): ProductSeed => ({ name, priceCents: 100, description: "Una bola de helado artesanal." });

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
      { name: "Cono simple", priceCents: 125, description: "Cono de galleta con una bola." },
      { name: "Cono doble", priceCents: 200, description: "Cono de galleta con dos bolas." },
      { name: "Canasta de waffle", priceCents: 250, description: "Canasta crocante con dos bolas." },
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
      { name: "Fresas con crema", priceCents: 350, image: "products/fresas-con-crema/p1146045" },
      { name: "Duraznos con crema", priceCents: 325, image: "products/duraznos-con-crema/p1146166" },
      { name: "Ensalada de frutas", priceCents: 350, description: "Frutas de temporada con helado.", image: "products/ensalada-de-frutas/p1144718" },
    ],
  },
  {
    slug: "toppings",
    name: "Toppings",
    sortOrder: 90,
    products: [
      { name: "Crema chantilly", priceCents: 50 },
      { name: "Salsa de chocolate", priceCents: 50 },
      { name: "Chispas de colores", priceCents: 40 },
      { name: "Galleta", priceCents: 50 },
      { name: "Fruta picada", priceCents: 75 },
    ],
  },
  {
    slug: "bebidas",
    name: "Bebidas",
    sortOrder: 40,
    products: [
      { name: "Frozen de sabores", priceCents: 325, image: "products/frozen-de-sabores/p1144761" },
      { name: "Granizado de sabores", priceCents: 250, image: "products/granizados-de-sabores/p1146120-granizados-de-sabores" },
      { name: "Granizado natural", priceCents: 275, description: "Con fruta natural.", image: "products/granizado-natural/p1146110-granizados-de-sabores" },
    ],
  },
  {
    slug: "cafeteria",
    name: "Cafetería",
    sortOrder: 50,
    products: [
      { name: "Affogato", priceCents: 275, description: "Espresso sobre helado de vainilla.", image: "products/afogato/p1144877" },
      { name: "Latte frío", priceCents: 275, image: "products/late-frio/p1144848" },
      { name: "Mocaccino", priceCents: 250, image: "arts/mocaccino/arte" },
    ],
  },
  {
    slug: "dulces-y-salados",
    name: "Dulces y salados",
    sortOrder: 60,
    products: [
      { name: "Crepe", priceCents: 375, description: "Con helado, frutas y chocolate.", image: "products/crepes/p1146006" },
      { name: "Waffle", priceCents: 375, description: "Con helado y frutas.", image: "products/waffles/p1145909" },
      { name: "Sánduche", priceCents: 300, image: "products/sanduches/p1144837" },
      { name: "Desayuno", priceCents: 450, description: "Café o jugo, pan y huevos.", image: "products/desayuno/p1160659" },
    ],
  },
];
