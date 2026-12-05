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
  comfort: 2,
  comfort_plus: 3,
  business: 4,
  premier: 5,
  ultima: 6,
};

const catalog = catalogJson as CatalogFile;

let cachedBrands: string[] | null = null;
let cachedByBrand: Map<string, CatalogModel[]> | null = null;
let seeded = false;

export function normalizeCarToken(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-z0-9а-я]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ensureIndex() {
  if (cachedByBrand) return;
  const byBrand = new Map<string, CatalogModel[]>();
  for (const row of catalog.models || []) {
    if (!CAR_CLASSES.includes(row.default_class as CarClass)) continue;
    const list = byBrand.get(row.brand) || [];
    list.push(row);
    byBrand.set(row.brand, list);
  }
  for (const [, list] of byBrand) {
    list.sort((a, b) => a.model.localeCompare(b.model, "ru"));
  }
  cachedByBrand = byBrand;
  cachedBrands = [...byBrand.keys()].sort((a, b) => a.localeCompare(b, "ru"));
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

export function searchCatalogBrands(query: string, limit = 12): string[] {
  ensureIndex();
  const q = normalizeCarToken(query);
  if (!q) return (cachedBrands || []).slice(0, limit);
  const scored: Array<{ brand: string; score: number }> = [];
  for (const brand of cachedBrands || []) {
    const n = normalizeCarToken(brand);
    if (n === q) scored.push({ brand, score: 0 });
    else if (n.startsWith(q)) scored.push({ brand, score: 1 });
    else if (n.includes(q)) scored.push({ brand, score: 2 });
  }
  scored.sort((a, b) => a.score - b.score || a.brand.localeCompare(b.brand, "ru"));
  return scored.slice(0, limit).map((x) => x.brand);
}

export function listModelsForBrand(brand: string): CatalogModel[] {
  ensureIndex();
  return cachedByBrand?.get(brand) || [];
}

export function searchModelsForBrand(brand: string, query: string, limit = 12): CatalogModel[] {
  const models = listModelsForBrand(brand);
  const q = normalizeCarToken(query);
  if (!q) return models.slice(0, limit);
  const scored: Array<{ row: CatalogModel; score: number }> = [];
  for (const row of models) {
    const n = normalizeCarToken(row.model);
    if (n === q) scored.push({ row, score: 0 });
    else if (n.startsWith(q)) scored.push({ row, score: 1 });
    else if (n.includes(q)) scored.push({ row, score: 2 });
  }
  scored.sort((a, b) => a.score - b.score || a.row.model.localeCompare(b.row.model, "ru"));
  return scored.slice(0, limit).map((x) => x.row);
}

export function findCatalogModel(brand: string, model: string): CatalogModel | null {
  const models = listModelsForBrand(brand);
  const want = normalizeCarToken(model);
  return models.find((m) => normalizeCarToken(m.model) === want) || null;
}

export function classForYear(row: CatalogModel, year?: number | null): CarClass {
  if (year == null || !Number.isFinite(year)) return row.default_class;
  let best: CarClass | null = null;
  for (const cls of CAR_CLASSES) {
    const from = row.classes[cls];
    if (from == null) continue;
    if (year >= from && (!best || RANK[cls] > RANK[best])) best = cls;
  }
  return best || row.default_class;
}

export function formatCatalogClass(carClass: CarClass | null | undefined): string {
  if (!carClass || !CAR_CLASSES.includes(carClass)) return "—";
  return CAR_CLASS_LABEL[carClass];
}

/** Залить bundled JSON в `i2_car_class_map` (идемпотентно). */
export async function seedCarCatalog(sb: SupabaseClient): Promise<{ rows: number }> {
  if (seeded) return { rows: 0 };
  const rows: Record<string, unknown>[] = [];
  const now = new Date().toISOString();
  for (const item of catalog.models || []) {
    const brandNorm = normalizeCarToken(item.brand);
    const modelNorm = normalizeCarToken(item.model);
    if (!brandNorm || !modelNorm) continue;
    const defaultClass = item.default_class as CarClass;
    for (const cls of CAR_CLASSES) {
      const yearFrom = item.classes[cls];
      if (yearFrom == null && cls !== defaultClass) continue;
      if (yearFrom == null && cls === defaultClass) {
        // default without explicit year still stored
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
    const { error } = await sb.from("i2_car_class_map").upsert(chunk, {
      onConflict: "brand_norm,model_norm,car_class",
    });
    if (error) throw new Error(`i2_car_class_map seed: ${error.message}`);
  }
  seeded = true;
  return { rows: rows.length };
}
