/**
 * Demo supplies and recipes (R9) for the 47 seeded products. The client
 * material has no stock counts, minimums or portion sizes, so every quantity
 * here is an invented demo value in integer base units (D-024), editable from
 * the panel. Recipes are keyed by "category-slug/product name" of CATALOG_SEED.
 */
import type { SupplyUnit } from "@/modules/inventory/domain/supply";

export type SupplySeed = { name: string; unit: SupplyUnit; stock: number; minStock: number };
/** [supply name, quantity per unit sold] */
export type RecipeSeed = Record<string, readonly (readonly [string, number])[]>;

const tub = (flavour: string): SupplySeed => ({ name: `Helado de ${flavour}`, unit: "g", stock: 5_000, minStock: 1_000 });

export const SUPPLY_SEED: readonly SupplySeed[] = [
  ...["mora", "frutilla", "guanábana", "naranjilla", "taxo", "coco", "chocolate", "vainilla"].map(tub),
  { name: "Cono de galleta", unit: "unit", stock: 150, minStock: 30 },
  // Below its minimum on purpose: the panel opens with one low-stock alert to show (M5).
  { name: "Canasta de waffle", unit: "unit", stock: 12, minStock: 15 },
  { name: "Copa desechable", unit: "unit", stock: 200, minStock: 40 },
  { name: "Vaso desechable", unit: "unit", stock: 300, minStock: 60 },
  { name: "Palo de madera", unit: "unit", stock: 200, minStock: 40 },
  { name: "Crema de leche", unit: "ml", stock: 4_000, minStock: 1_000 },
  { name: "Salsa de chocolate", unit: "ml", stock: 2_000, minStock: 500 },
  { name: "Salsa de frutilla", unit: "ml", stock: 2_000, minStock: 500 },
  { name: "Chispas de colores", unit: "g", stock: 1_000, minStock: 200 },
  { name: "Galleta", unit: "unit", stock: 100, minStock: 20 },
  { name: "Frutilla fresca", unit: "g", stock: 3_000, minStock: 800 },
  { name: "Durazno en almíbar", unit: "g", stock: 2_500, minStock: 600 },
  { name: "Fruta tropical picada", unit: "g", stock: 3_000, minStock: 800 },
  { name: "Banano", unit: "unit", stock: 30, minStock: 8 },
  { name: "Pulpa de fruta", unit: "ml", stock: 5_000, minStock: 1_000 },
  { name: "Hielo", unit: "g", stock: 20_000, minStock: 5_000 },
  { name: "Jarabe de sabores", unit: "ml", stock: 3_000, minStock: 600 },
  { name: "Leche", unit: "ml", stock: 10_000, minStock: 2_000 },
  { name: "Café molido", unit: "g", stock: 1_000, minStock: 200 },
  { name: "Mezcla para crepes y waffles", unit: "g", stock: 3_000, minStock: 700 },
  { name: "Pan", unit: "unit", stock: 40, minStock: 10 },
  { name: "Jamón", unit: "g", stock: 1_500, minStock: 300 },
  { name: "Queso", unit: "g", stock: 1_500, minStock: 300 },
  { name: "Huevo", unit: "unit", stock: 60, minStock: 12 },
  // Toppings of the ice cream builder (D-038).
  { name: "Barquillo", unit: "unit", stock: 120, minStock: 25 },
  { name: "Kiwi", unit: "g", stock: 1_500, minStock: 300 },
  { name: "Frambuesa", unit: "g", stock: 1_000, minStock: 250 },
  { name: "Cereza en almíbar", unit: "unit", stock: 150, minStock: 30 },
];

/** One scoop: 80 g. */
const SCOOP = 80;

/** The basket's recipe as seeded before D-039 (two scoops) and the scoop the upgrade adds to it. */
export const LEGACY_BASKET_RECIPE = [["Canasta de waffle", 1], ["Helado de frutilla", SCOOP], ["Helado de vainilla", SCOOP]] as const;
export const BASKET_THIRD_SCOOP = ["Helado de chocolate", SCOOP] as const;

const scoop = (flavour: string) => [[`Helado de ${flavour}`, SCOOP], ["Vaso desechable", 1]] as const;

export const RECIPE_SEED: RecipeSeed = {
  "sabores/Mora": scoop("mora"),
  "sabores/Frutilla": scoop("frutilla"),
  "sabores/Guanábana": scoop("guanábana"),
  "sabores/Naranjilla": scoop("naranjilla"),
  "sabores/Taxo": scoop("taxo"),
  "sabores/Coco": scoop("coco"),
  "sabores/Chocolate": scoop("chocolate"),
  "sabores/Vainilla": scoop("vainilla"),

  "conos/Cono simple": [["Cono de galleta", 1], ["Helado de vainilla", SCOOP]],
  "conos/Cono doble": [["Cono de galleta", 1], ["Helado de vainilla", SCOOP], ["Helado de chocolate", SCOOP]],
  "conos/Canasta de waffle": [...LEGACY_BASKET_RECIPE, BASKET_THIRD_SCOOP],
  "conos/Cono triple": [["Cono de galleta", 1], ["Helado de vainilla", SCOOP], ["Helado de chocolate", SCOOP], ["Helado de frutilla", SCOOP]],

  // The glass is washed and reused: only the ice cream is consumed.
  "vasos-y-copas/Vaso de helado": [["Vaso desechable", 1], ["Helado de vainilla", SCOOP], ["Helado de chocolate", SCOOP]],
  "vasos-y-copas/Copa de cristal": [["Helado de vainilla", SCOOP], ["Helado de chocolate", SCOOP], ["Helado de frutilla", SCOOP]],

  "copas/Copa Rosinelda": [
    ["Copa desechable", 1],
    ["Helado de vainilla", SCOOP],
    ["Helado de frutilla", SCOOP],
    ["Frutilla fresca", 60],
    ["Salsa de frutilla", 30],
    ["Crema de leche", 40],
  ],
  "copas/Copa Tropical": [["Copa desechable", 1], ["Helado de coco", SCOOP], ["Helado de naranjilla", SCOOP], ["Fruta tropical picada", 80]],
  "copas/Copa Amor": [["Copa desechable", 1], ["Helado de chocolate", 2 * SCOOP], ["Frutilla fresca", 60], ["Salsa de chocolate", 30]],
  "copas/Copa Mix": [["Copa desechable", 1], ["Helado de mora", SCOOP], ["Helado de vainilla", SCOOP], ["Helado de chocolate", SCOOP], ["Crema de leche", 40]],
  "copas/Copa Payaso": [["Copa desechable", 1], ["Helado de frutilla", SCOOP], ["Chispas de colores", 10], ["Galleta", 1]],
  "copas/Copa Frisky": [["Copa desechable", 1], ["Helado de mora", SCOOP], ["Helado de vainilla", SCOOP], ["Frutilla fresca", 40], ["Crema de leche", 40]],
  "copas/Banana Split": [
    ["Copa desechable", 1],
    ["Banano", 1],
    ["Helado de vainilla", SCOOP],
    ["Helado de chocolate", SCOOP],
    ["Helado de frutilla", SCOOP],
    ["Salsa de chocolate", 20],
    ["Salsa de frutilla", 20],
    ["Crema de leche", 30],
  ],

  "helados-de-palo/Helado de palo": [["Pulpa de fruta", 90], ["Palo de madera", 1]],

  "frutas/Fresas con crema": [["Copa desechable", 1], ["Frutilla fresca", 150], ["Crema de leche", 80]],
  "frutas/Duraznos con crema": [["Copa desechable", 1], ["Durazno en almíbar", 150], ["Crema de leche", 80]],
  "frutas/Ensalada de frutas": [["Copa desechable", 1], ["Fruta tropical picada", 150], ["Frutilla fresca", 50], ["Helado de vainilla", SCOOP]],

  "toppings/Crema chantilly": [["Crema de leche", 40]],
  "toppings/Salsa de chocolate": [["Salsa de chocolate", 30]],
  "toppings/Chispas de colores": [["Chispas de colores", 15]],
  "toppings/Galleta": [["Galleta", 1]],
  "toppings/Fruta picada": [["Fruta tropical picada", 60]],
  "toppings/Salsa de frutilla": [["Salsa de frutilla", 30]],
  "toppings/Barquillo": [["Barquillo", 1]],
  "toppings/Fresa picada": [["Frutilla fresca", 60]],
  "toppings/Kiwi picado": [["Kiwi", 60]],
  "toppings/Frambuesa": [["Frambuesa", 50]],
  "toppings/Crema con chocolate": [["Crema de leche", 40], ["Salsa de chocolate", 15]],
  "toppings/Cereza": [["Cereza en almíbar", 1]],

  "bebidas/Frozen de sabores": [["Vaso desechable", 1], ["Hielo", 200], ["Jarabe de sabores", 40], ["Leche", 100]],
  "bebidas/Granizado de sabores": [["Vaso desechable", 1], ["Hielo", 250], ["Jarabe de sabores", 50]],
  "bebidas/Granizado natural": [["Vaso desechable", 1], ["Hielo", 250], ["Pulpa de fruta", 100]],

  "cafeteria/Affogato": [["Vaso desechable", 1], ["Café molido", 9], ["Helado de vainilla", SCOOP]],
  "cafeteria/Latte frío": [["Vaso desechable", 1], ["Café molido", 9], ["Leche", 200], ["Hielo", 100]],
  "cafeteria/Mocaccino": [["Vaso desechable", 1], ["Café molido", 9], ["Leche", 150], ["Salsa de chocolate", 20]],

  "dulces-y-salados/Crepe": [["Mezcla para crepes y waffles", 80], ["Helado de vainilla", SCOOP], ["Frutilla fresca", 50], ["Salsa de chocolate", 20]],
  "dulces-y-salados/Waffle": [["Mezcla para crepes y waffles", 120], ["Helado de vainilla", SCOOP], ["Fruta tropical picada", 50]],
  "dulces-y-salados/Sánduche": [["Pan", 1], ["Jamón", 40], ["Queso", 40]],
  "dulces-y-salados/Desayuno": [["Pan", 1], ["Huevo", 2], ["Café molido", 9], ["Leche", 100]],
};
