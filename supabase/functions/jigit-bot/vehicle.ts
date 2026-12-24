// Pure functions. No writes, no driver identifiers in the returned diagnostics.
export const parks = {
  i2: "интерсити 2",
  hv: "халва",
  amira: "амир 007",
  jigit: "джигит 007",
  finik: "финик",
  imperia: "империя",
};
export const tiers = [
  "econom",
  "comfort",
  "comfort_plus",
  "business",
  "premier",
  "ultima",
];
type Vehicle = { brand?: unknown; model?: unknown; year?: unknown };
type Thresholds = Record<string, number | undefined>;
type Catalog = Map<string, Thresholds | null>;
type Rates = Record<string, number>;
export function token(value: unknown) {
  return String(value ?? "").normalize("NFKC").toLowerCase().replace(
    /[^a-zа-яё0-9]/g,
    "",
  );
}
export function vehicleKey(car: Vehicle | null | undefined) {
  const b = token(car?.brand), m = token(car?.model);
  if (!b || !m) return "";
  return (b === "mercedes" ? "mercedesbenz" : b) + "/" + m;
}
export function indexCatalog(rows: Array<Vehicle & { classes: Thresholds }>) {
  const map: Catalog = new Map();
  for (const row of rows) {
    const key = vehicleKey(row);
    if (key) map.set(key, map.has(key) ? null : row.classes);
  }
  return map;
}
export function fromCatalog(
  park: string,
  car: Vehicle,
  index: Catalog,
  yearNow: number,
) {
  const year = Number(car?.year), key = vehicleKey(car);
  if (
    !Object.hasOwn(parks, park) || !key || !Number.isInteger(year) ||
    year < 1980 || year > yearNow + 1
  ) return null;
  const classes = index.get(key);
  if (!classes) return null;
  // Explicit K5 rule across the six parks. Never fall back to a model default without the year.
  if (key === "kia/k5" && year < 2022) return "comfort";
  const cap = park !== "i2" && park !== "imperia" && year < 2022 &&
    !key.startsWith("mercedesbenz/");
  const eligible = tiers.filter((c) =>
    Number.isInteger(classes[c]) && Number(classes[c]) <= year &&
    !(cap && c === "comfort_plus")
  );
  return eligible.at(-1) ?? null;
}
export function checkedPrice(park: string, cls: string | null, prices: Rates) {
  if (!Object.hasOwn(parks, park) || !cls) return null;
  if (
    !tiers.includes(cls) &&
    !(cls === "minivan" && ["amira", "jigit", "finik"].includes(park))
  ) return null;
  const price = prices[cls];
  return Number.isSafeInteger(price) && price > 0 ? price : null;
}
export function crmAmount(
  park: string,
  d: { car_class: string | null; car_class_source: string | null },
  shift: { price: number | string },
  prices: Rates,
) {
  const useCard = park !== "imperia" &&
    (park !== "i2" || ["manual", "catalog"].includes(d.car_class_source ?? ""));
  return (useCard ? checkedPrice(park, d.car_class, prices) : null) ??
    Number(shift.price);
}
