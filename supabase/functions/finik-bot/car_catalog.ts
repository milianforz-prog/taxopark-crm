// Каталог Яндекс Про (СПб): марка/модель → класс смены бота.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CAR_CLASSES, CAR_CLASS_LABEL, type CarClass } from "./staff.ts";
import catalogJson from "./data/spb_classifier.ts";

export type CatalogModel = {
  brand: string;
  model: string;
  classes: Partial<Record<CarClass, number>>;
  default_class: CarClass;
};

type CatalogFile = {
  source: string;
  city: string;
  page_updated?: string;
  fetched_at?: string;
  models: CatalogModel[];
};

const RANK: Record<CarClass, number> = {
  econom: 1,
  minivan: 6,
  comfort: 2,
  comfort_plus: 3,
  business: 4,
  premier: 5,
  ultima: 6,
};

/** Частые кириллические написания → латиница каталога. */
const BRAND_ALIASES: Record<string, string> = {
  киа: "kia",
  kia: "kia",
  хендай: "hyundai",
  хундай: "hyundai",
  hyundai: "hyundai",
  тойота: "toyota",
  toyota: "toyota",
  фольксваген: "volkswagen",
  volkswagen: "volkswagen",
  vw: "volkswagen",
  шкода: "skoda",
  skoda: "skoda",
  рено: "renault",
  renault: "renault",
  ниссан: "nissan",
  nissan: "nissan",
  бмв: "bmw",
  bmw: "bmw",
  мерседес: "mercedes benz",
  "мерседес бенц": "mercedes benz",
  "mercedes benz": "mercedes benz",
  "mercedes-benz": "mercedes benz",
  ауди: "audi",
  audi: "audi",
  форд: "ford",
  ford: "ford",
  шевроле: "chevrolet",
  chevrolet: "chevrolet",
  лада: "lada vaz",
  ваз: "lada vaz",
  "лада ваз": "lada vaz",
  "lada vaz": "lada vaz",
  "lada (ваз)": "lada vaz",
  мазда: "mazda",
  mazda: "mazda",
  хонда: "honda",
  honda: "honda",
  митсубиси: "mitsubishi",
  mitsubishi: "mitsubishi",
  сузуки: "suzuki",
  suzuki: "suzuki",
  чери: "chery",
  chery: "chery",
  джили: "geely",
  geely: "geely",
  эксид: "exeed",
  exeed: "exeed",
  чанган: "changan",
  changan: "changan",
  хавал: "haval",
  haval: "haval",
  москвич: "москвич",
  lexус: "lexus",
  lexus: "lexus",
  вольво: "volvo",
  volvo: "volvo",
  порше: "porsche",
  porsche: "porsche",
  тесла: "tesla",
  tesla: "tesla",
  солярис: "solaris",
  solaris: "solaris",
};

const MODEL_ALIASES: Record<string, string> = {
  рио: "rio",
  rio: "rio",
  солярис: "solaris",
  solaris: "solaris",
  поло: "polo",
  polo: "polo",
  логан: "logan",
  logan: "logan",
  веста: "vesta",
  vesta: "vesta",
  гранта: "granta",
  granta: "granta",
  камри: "camry",
  camry: "camry",
  рапид: "rapid",
  rapid: "rapid",
  крета: "creta",
  creta: "creta",
  оптима: "optima",
  optima: "optima",
  церато: "cerato",
  cerato: "cerato",
  спортэйдж: "sportage",
  sportage: "sportage",
};

const catalog = catalogJson as CatalogFile;

let cachedBrands: string[] | null = null;
let cachedByBrand: Map<string, CatalogModel[]> | null = null;
/** brand_norm → canonical catalog brand string */
let brandByNorm: Map<string, string> | null = null;
let seeded = false;

const CYR_TO_LAT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

export function normalizeCarToken(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-z0-9а-я]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Нормализация + транслит кириллицы + алиасы для сопоставления с каталогом. */
export function canonicalizeCarToken(raw: string, kind: "brand" | "model" | "any" = "any"): string {
  let n = normalizeCarToken(raw);
  if (!n) return "";
  const aliasTable = kind === "brand" ? BRAND_ALIASES : kind === "model" ? MODEL_ALIASES : {
    ...BRAND_ALIASES,
    ...MODEL_ALIASES,
  };
  if (aliasTable[n]) return aliasTable[n];
  // транслит посимвольно, если есть кириллица
  if (/[а-я]/i.test(n)) {
    const tr = n.split("").map((ch) => CYR_TO_LAT[ch] ?? ch).join("");
    const compact = tr.replace(/\s+/g, " ").trim();
    if (aliasTable[compact]) return aliasTable[compact];
    // brand aliases without spaces
    const nospace = compact.replace(/\s+/g, "");
    for (const [k, v] of Object.entries(aliasTable)) {
      if (k.replace(/\s+/g, "") === nospace) return v;
    }
    return compact;
  }
  return n;
}

function brandKey(brand: string): string {
  // LADA (ВАЗ) → lada vaz
  const n = canonicalizeCarToken(brand, "brand");
  if (n.includes("lada") || n.includes("vaz")) return "lada vaz";
  if (n.includes("mercedes")) return "mercedes benz";
  return n;
}

function ensureIndex() {
  if (cachedByBrand) return;
  const byBrand = new Map<string, CatalogModel[]>();
  const byNorm = new Map<string, string>();
  for (const row of catalog.models || []) {
    if (!CAR_CLASSES.includes(row.default_class as CarClass)) continue;
    const list = byBrand.get(row.brand) || [];
    list.push(row);
    byBrand.set(row.brand, list);
    byNorm.set(brandKey(row.brand), row.brand);
    // also index bare latin token
    byNorm.set(canonicalizeCarToken(row.brand, "brand"), row.brand);
  }
  for (const [, list] of byBrand) {
    list.sort((a, b) => a.model.localeCompare(b.model, "ru"));
  }
  cachedByBrand = byBrand;
  cachedBrands = [...byBrand.keys()].sort((a, b) => a.localeCompare(b, "ru"));
  brandByNorm = byNorm;
}

export function catalogMeta(): {
  source: string;
  city: string;
  models: number;
  brands: number;
  pageUpdated?: string;
} {
  ensureIndex();
  return {
    source: catalog.source,
    city: catalog.city,
    models: (catalog.models || []).length,
    brands: cachedBrands?.length || 0,
    pageUpdated: catalog.page_updated,
  };
}

export function listCatalogBrands(): string[] {
  ensureIndex();
  return cachedBrands || [];
}

function resolveCanonicalBrand(query: string): string | null {
  ensureIndex();
  const key = brandKey(query);
  if (brandByNorm?.has(key)) return brandByNorm.get(key)!;
  // fuzzy: catalog brand whose key equals / starts with
  for (const brand of cachedBrands || []) {
    if (brandKey(brand) === key) return brand;
  }
  return null;
}

export function searchCatalogBrands(query: string, limit = 12): string[] {
  ensureIndex();
  const qRaw = normalizeCarToken(query);
  if (!qRaw) return (cachedBrands || []).slice(0, limit);

  // «Киа Рио» / «Kia Rio» — берём только марку (первый токен / до модели)
  const parts = qRaw.split(" ");
  const brandQuery = parts.length >= 2 ? parts[0] : qRaw;
  const q = canonicalizeCarToken(brandQuery, "brand");
  const qFull = canonicalizeCarToken(qRaw, "brand");

  const exact = resolveCanonicalBrand(brandQuery) || resolveCanonicalBrand(qRaw);
  if (exact && parts.length >= 2) {
    // если полный запрос марка+модель — всё равно вернём марку для следующего шага
    return [exact];
  }

  const scored: Array<{ brand: string; score: number }> = [];
  for (const brand of cachedBrands || []) {
    const n = brandKey(brand);
    const plain = canonicalizeCarToken(brand, "brand");
    if (exact && brand === exact) scored.push({ brand, score: -1 });
    else if (n === q || plain === q || n === qFull || plain === qFull) scored.push({ brand, score: 0 });
    else if (n.startsWith(q) || plain.startsWith(q)) scored.push({ brand, score: 1 });
    else if (n.includes(q) || plain.includes(q)) scored.push({ brand, score: 2 });
  }
  scored.sort((a, b) => a.score - b.score || a.brand.localeCompare(b.brand, "ru"));
  const out = scored.slice(0, limit).map((x) => x.brand);
  if (exact && !out.includes(exact)) out.unshift(exact);
  return [...new Set(out)].slice(0, limit);
}

export function listModelsForBrand(brand: string): CatalogModel[] {
  ensureIndex();
  const canonical = resolveCanonicalBrand(brand) || brand;
  return cachedByBrand?.get(canonical) || cachedByBrand?.get(brand) || [];
}

export function searchModelsForBrand(brand: string, query: string, limit = 12): CatalogModel[] {
  const models = listModelsForBrand(brand);
  let q = normalizeCarToken(query);
  if (!q) return models.slice(0, limit);

  // если ввели «Киа Рио» на шаге модели — отбросить марку
  const brandCanon = brandKey(brand);
  const parts = q.split(" ");
  if (parts.length >= 2 && brandKey(parts[0]) === brandCanon) {
    q = parts.slice(1).join(" ");
  }
  const qCanon = canonicalizeCarToken(q, "model");

  const scored: Array<{ row: CatalogModel; score: number }> = [];
  for (const row of models) {
    const n = canonicalizeCarToken(row.model, "model");
    const plain = normalizeCarToken(row.model);
    if (n === qCanon || plain === q || plain === qCanon) scored.push({ row, score: 0 });
    else if (n.startsWith(qCanon) || plain.startsWith(q)) scored.push({ row, score: 1 });
    else if (n.includes(qCanon) || plain.includes(q)) scored.push({ row, score: 2 });
  }
  scored.sort((a, b) => a.score - b.score || a.row.model.localeCompare(b.row.model, "ru"));
  return scored.slice(0, limit).map((x) => x.row);
}

export function findCatalogModel(brand: string, model: string): CatalogModel | null {
  const models = listModelsForBrand(brand);
  if (!models.length) return null;
  const want = canonicalizeCarToken(model, "model");
  const wantPlain = normalizeCarToken(model);
  const wantFirst = want.split(" ")[0] || want;

  const scored: Array<{ row: CatalogModel; score: number }> = [];
  for (const m of models) {
    const n = canonicalizeCarToken(m.model, "model");
    const p = normalizeCarToken(m.model);
    const nFirst = n.split(" ")[0] || n;
    if (n === want || p === wantPlain || n === wantPlain || p === want) {
      scored.push({ row: m, score: 0 });
    } else if (nFirst === wantFirst && wantFirst.length >= 2) {
      // Fleet часто отдаёт «Rio», «RIO», «Rio X» — берём базовую модель каталога
      scored.push({ row: m, score: 1 });
    } else if (n.startsWith(want + " ") || want.startsWith(n + " ")) {
      scored.push({ row: m, score: 2 });
    } else if (n.includes(want) || want.includes(n)) {
      scored.push({ row: m, score: 3 });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.row.model.length - b.row.model.length);
  return scored[0]?.row || null;
}

/** Разбор «Киа Рио» / «Kia Rio» / «KIA RIO» → модель каталога. */
export function resolveCatalogQuery(raw: string): CatalogModel | null {
  const text = normalizeCarToken(raw);
  if (!text) return null;
  const parts = text.split(" ");
  if (parts.length >= 2) {
    const brandPart = parts[0];
    const modelPart = parts.slice(1).join(" ");
    const brands = searchCatalogBrands(brandPart, 5);
    for (const b of brands) {
      const hit = findCatalogModel(b, modelPart) ||
        searchModelsForBrand(b, modelPart, 1)[0] ||
        null;
      if (hit) return hit;
    }
  }
  // одна марка без модели — не резолвим класс
  return null;
}


/** Park policy: year ≤ this never maps to Comfort+ unless brand is Mercedes. */
export const COMFORT_PLUS_MIN_YEAR_NON_MERCEDES = 2022;

export function isMercedesBrand(brand: string | null | undefined): boolean {
  return brandKey(String(brand || "")).includes("mercedes");
}

/**
 * Overlay: year≤2021 ⇒ never Comfort+ unless Mercedes.
 * Lower classes (econom/comfort) and higher (business+) stay as catalog/year said.
 */
export function applyYearComfortPlusCap(
  carClass: CarClass,
  year: number | null | undefined,
  brand: string | null | undefined,
  row: CatalogModel,
): CarClass {
  if (year == null || !Number.isFinite(year) || year >= COMFORT_PLUS_MIN_YEAR_NON_MERCEDES) {
    return carClass;
  }
  if (isMercedesBrand(brand) || isMercedesBrand(row.brand)) return carClass;
  if (carClass !== "comfort_plus") return carClass;

  let best: CarClass | null = null;
  for (const cls of CAR_CLASSES) {
    if (RANK[cls] >= RANK.comfort_plus) continue;
    const from = row.classes[cls];
    if (from == null) continue;
    if (year >= from && (!best || RANK[cls] > RANK[best])) best = cls;
  }
  if (best) return best;
  if (row.classes.comfort != null) return "comfort";
  if (row.classes.econom != null) return "econom";
  return "comfort";
}

/**
 * Класс кабинета/смены: каталог марка+модель (+ год).
 * Примеры: Kia K5 / Toyota Camry 2021 → comfort (comfort_plus с 2022); Kia Rio → econom.
 * Park overlay: year≤2021 never Comfort+ unless Mercedes.
 * Fleet category / max(business) НЕ используется — иначе перетирает эконом.
 */
export function resolveClassFromCar(
  brand: string | null | undefined,
  model: string | null | undefined,
  _fleetCategories?: unknown,
  _pickFleetClass?: (categories: unknown) => CarClass | null,
  combined?: string | null,
  year?: number | null,
): { carClass: CarClass | null; source: "catalog" | "fleet" | null; row: CatalogModel | null } {
  const tries: Array<[string | null | undefined, string | null | undefined]> = [];
  if (brand && model) tries.push([brand, model]);
  // Fleet иногда кладёт всё в brand или в одну строку car
  if (brand && !model) tries.push([null, null]); // handled via combined below
  if (model && !brand) tries.push([null, null]);

  for (const [b, m] of tries) {
    if (b && m) {
      const row = findCatalogModel(b, m) || resolveCatalogQuery(`${b} ${m}`);
      if (row) {
        return { carClass: classForYear(row, year, brand || row.brand), source: "catalog", row };
      }
    }
  }

  const blobs = [combined, brand && model ? `${brand} ${model}` : null, brand, model]
    .filter(Boolean)
    .map(String);
  for (const blob of blobs) {
    const row = resolveCatalogQuery(blob);
    if (row) {
      return { carClass: classForYear(row, year, brand || row.brand), source: "catalog", row };
    }
  }

  // Явно не используем Fleet category — даже если передан pickFleetClass.
  return { carClass: null, source: null, row: null };
}

export function classForYear(
  row: CatalogModel,
  year?: number | null,
  brand?: string | null,
): CarClass {
  let best: CarClass;
  if (year == null || !Number.isFinite(year)) {
    best = row.default_class;
  } else {
    let hit: CarClass | null = null;
    for (const cls of CAR_CLASSES) {
      const from = row.classes[cls];
      if (from == null) continue;
      if (year >= from && (!hit || RANK[cls] > RANK[hit])) hit = cls;
    }
    best = hit || row.default_class;
  }
  return applyYearComfortPlusCap(best, year, brand ?? row.brand, row);
}

export function formatCatalogClass(carClass: CarClass | null | undefined): string {
  if (!carClass || !CAR_CLASSES.includes(carClass)) return "—";
  return CAR_CLASS_LABEL[carClass];
}

/** Залить bundled JSON в `finik_car_class_map` (идемпотентно). */
export async function seedCarCatalog(sb: SupabaseClient): Promise<{ rows: number }> {
  if (seeded) return { rows: 0 };
  const rows: Record<string, unknown>[] = [];
  const now = new Date().toISOString();
  for (const item of catalog.models || []) {
    const brandNorm = canonicalizeCarToken(item.brand, "brand");
    const modelNorm = canonicalizeCarToken(item.model, "model");
    if (!brandNorm || !modelNorm) continue;
    const defaultClass = item.default_class as CarClass;
    for (const cls of CAR_CLASSES) {
      const yearFrom = item.classes[cls];
      if (yearFrom == null && cls !== defaultClass) continue;
      if (yearFrom == null && cls === defaultClass) {
        rows.push({
          brand: item.brand,
          model: item.model,
          brand_norm: brandNorm,
          model_norm: modelNorm,
          car_class: cls,
          year_from: null,
          is_default: true,
          source: "yandex_spb",
          updated_at: now,
        });
        continue;
      }
      if (yearFrom == null) continue;
      rows.push({
        brand: item.brand,
        model: item.model,
        brand_norm: brandNorm,
        model_norm: modelNorm,
        car_class: cls,
        year_from: yearFrom,
        is_default: cls === defaultClass,
        source: "yandex_spb",
        updated_at: now,
      });
    }
  }
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400);
    const { error } = await sb.from("finik_car_class_map").upsert(chunk, {
      onConflict: "brand_norm,model_norm,car_class",
    });
    if (error) throw new Error(`finik_car_class_map seed: ${error.message}`);
  }
  seeded = true;
  return { rows: rows.length };
}
