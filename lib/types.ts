export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export interface Profile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  lat: number;
  lng: number;
}
export interface Restaurant {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
}
export interface Dish {
  id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
}
export class AppError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const cities: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567],
};
export function normalizeCity(city: string) {
  const key = Object.keys(cities).find(c => c.toLowerCase() === city.trim().toLowerCase());
  if (!key) throw new AppError("Choose a supported city.");
  return key;
}
export function normalizeAllergen(s: string) {
  const v = s.toLowerCase().trim().replace(/[ -]+/g, "_");
  const aliases: Record<string, string> = { peanuts: "peanut", nuts: "tree_nut", nut: "tree_nut", tree_nuts: "tree_nut", milk: "dairy", eggs: "egg", soya: "soy", shellfish: "shellfish" };
  return aliases[v] ?? v;
}
