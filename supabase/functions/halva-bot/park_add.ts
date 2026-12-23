/** Создание профиля нового водителя в Fleet «Халва». */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CAR_CLASS_LABEL, CAR_CLASSES, type CarClass } from "./staff.ts";

export type Park = {
  id: string;
  name: string;
  fleet_park_id: string;
  client_id: string;
  api_key: string;
};

export type EmploymentType = "park_employee" | "selfemployed" | "individual_entrepreneur";
export type TaxSystem = "OSN" | "USN" | "AUSN" | "OSNP" | "USNP";

const FLEET = "https://fleet-api.taxi.yandex.net";

export function phoneDigits(phone: string): string {
  return String(phone || "").replace(/\D/g, "");
}

/** + и цифры, как требует Fleet `^\+\d{1,15}$`. */
export function toFleetPhone(phone: string): string | null {
  const d = phoneDigits(phone);
  if (d.length < 10 || d.length > 15) return null;
  if (d.length === 10) return `+7${d}`;
  if (d.length === 11 && (d.startsWith("7") || d.startsWith("8"))) return `+7${d.slice(1)}`;
  return `+${d}`;
}

export function phoneKey(phone: string): string {
  const d = phoneDigits(phone);
  return d.length >= 10 ? d.slice(-10) : "";
}

/** Городской адрес-заглушка, когда водитель не указал регистрацию (СМЗ). */
export function defaultRegistrationAddress(
  city?: "spb" | "msk" | "other" | string | null,
): string {
  if (city === "spb") return "г. Санкт-Петербург";
  return "г. Москва";
}

/**
 * Мусор вместо ВУ не отправляем в Fleet.
 * «Связаться диспетчером» и любая фраза без цифр — не номер.
 * Одинаковые дата выдачи и срок — тоже нет.
 */
export function fleetLicenseError(input: {
  licenseNumber: string;
  licenseIssue: string;
  licenseExpiry: string;
}): string | null {
  const raw = String(input.licenseNumber || "").trim();
  const compact = raw.replace(/\s/g, "");
  const folded = raw.toLowerCase().replace(/ё/g, "е");
  const menuLike = /связат|диспетчер|кабинет|договор|выйти/.test(folded);
  if (!compact || compact.length < 5 || !/\d/.test(compact) || menuLike) {
    const shown = raw || "пусто";
    return `Номер ВУ «${shown}» не похож на номер прав. В Fleet такое не отправляю. Попросите водителя ввести номер ещё раз.`;
  }
  const issue = String(input.licenseIssue || "").slice(0, 10);
  const expiry = String(input.licenseExpiry || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issue) || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
    return "Даты ВУ не заполнены. В Fleet не отправляю. Пусть водитель укажет выдачу и срок заново.";
  }
  if (issue === expiry) {
    return `Дата выдачи и срок ВУ совпадают (${issue}). В Fleet одинаковые даты не отправляю. Пусть водитель укажет срок заново.`;
  }
  return null;
}

export function splitFio(raw: string): { last_name: string; first_name: string; middle_name: string | null } {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { last_name: "Водитель", first_name: "Новый", middle_name: null };
  if (parts.length === 1) return { last_name: parts[0], first_name: "—", middle_name: null };
  if (parts.length === 2) return { last_name: parts[0], first_name: parts[1], middle_name: null };
  return { last_name: parts[0], first_name: parts[1], middle_name: parts.slice(2).join(" ") };
}

async function fleetJson(
  p: Park,
  method: string,
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
) {
  const res = await fetch(FLEET + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": "ru",
      "X-Client-ID": p.client_id,
      "X-API-Key": p.api_key,
      "X-Park-ID": p.fleet_park_id,
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Fleet HTTP ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

export type WorkRule = { id: string; name?: string; is_enabled?: boolean };

export async function listWorkRules(p: Park): Promise<WorkRule[]> {
  const url = `/v1/parks/driver-work-rules?park_id=${encodeURIComponent(p.fleet_park_id)}`;
  const data = await fleetJson(p, "GET", url);
  return (data.rules || []) as WorkRule[];
}

/** Новые водители и режим вне смены / ниже лимита баланса. */
export const NEW_DRIVER_PARK_PERCENT = 3;
export const SHIFT_OFF_PARK_PERCENT = 3;
/** Режим активной смены: Санкт-Петербург 6%, Москва — в parkPercentForCity. */
export const SHIFT_ON_PARK_PERCENT = 6;
/** Списания смены могут уводить баланс до этого пола (включительно). */
export const SHIFT_BALANCE_FLOOR = -8000;

export function canAffordShiftCharge(balance: number, price: number): boolean {
  return Number(balance) - Number(price) >= SHIFT_BALANCE_FLOOR;
}

export function isBelowShiftBalanceFloor(balance: number): boolean {
  return Number(balance) < SHIFT_BALANCE_FLOOR;
}

/** Из названия условия Fleet («6 смена», «3 проц», «4 ») достаём процент. */
export function parseWorkRulePercent(name: string): number | null {
  const raw = String(name || "").trim();
  if (!raw || /штатн/i.test(raw)) return null;
  const m = raw.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(String(m[1]).replace(",", "."));
  if (!Number.isFinite(n) || n <= 0 || n > 100) return null;
  return Math.round(n);
}

/**
 * % условий на активной смене по городу: Москва → 8%, СПб / другой → 6%.
 * Применяется только при «Включить смену» (не при привязке «Уже работаю»).
 * Новые водители до смены — всегда 3%.
 */
export function parkPercentForCity(city: "spb" | "msk" | "other" | string | null | undefined): number {
  return city === "msk" ? 8 : 6;
}

/**
 * Найти условие работы по проценту (6 → «6 смена», 8 → «8 смена», 3 → «3 проц»…).
 * `preferShift: true` — предпочитаем имена со «смена» (режим смены 6%).
 * Иначе — «проц» / без «смена» (3% вне смены).
 */
export async function resolveWorkRuleByPercent(
  p: Park,
  percent: number,
  opts?: { preferShift?: boolean },
): Promise<{ id: string; name: string; percent: number }> {
  const rules = await listWorkRules(p);
  const matched = rules
    .map((r) => ({ ...r, percent: parseWorkRulePercent(String(r.name || "")) }))
    .filter((r) => r.percent === percent && r.id);
  if (!matched.length) {
    throw new Error(
      `В парке нет условия работы на ${percent}% (проверьте названия в Диспетчерской)`,
    );
  }
  const preferShift = opts?.preferShift === true;
  matched.sort((a, b) => {
    const score = (r: typeof matched[number]) => {
      const name = String(r.name || "");
      let s = r.is_enabled === false ? 0 : 2;
      if (preferShift) {
        s += /смена/i.test(name) ? 2 : 0;
      } else {
        s += /проц/i.test(name) ? 2 : 0;
        s += /смена/i.test(name) ? 0 : 1;
      }
      return s;
    };
    return score(b) - score(a);
  });
  const best = matched[0];
  return { id: best.id, name: String(best.name || ""), percent };
}

/** Высокий balance_limit = заказы только с картой, как в Интерсити 2. */
export const CASHLESS_BALANCE_LIMIT = 100000;
const CASHLESS_DRIVERS_SETTING_KEY = "hv_cashless_driver_ids";

function parseCashlessDriverIds(raw: unknown): string[] {
  if (!raw) return [];
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map((x) => String(x || "").trim()).filter(Boolean))];
  } catch {
    return [];
  }
}

async function readCashlessDriverIds(sb: SupabaseClient): Promise<string[]> {
  try {
    const { data, error } = await sb.rpc("hv_cashless_driver_ids");
    if (!error) return parseCashlessDriverIds(data);
  } catch {
    // RPC может ещё не быть установлен.
  }
  try {
    const { data } = await sb.schema("private").from("settings")
      .select("value")
      .eq("key", CASHLESS_DRIVERS_SETTING_KEY)
      .maybeSingle();
    return parseCashlessDriverIds(data?.value);
  } catch {
    return [];
  }
}

export async function isCashlessDriver(
  sb: SupabaseClient,
  driverId: string | null | undefined,
): Promise<boolean> {
  if (!driverId) return false;
  const ids = await readCashlessDriverIds(sb);
  return ids.includes(driverId);
}

export async function markCashlessDriver(
  sb: SupabaseClient,
  driverId: string,
): Promise<string[]> {
  const id = driverId.trim();
  if (!id) throw new Error("driver id is required");
  const { data, error } = await sb.rpc("hv_add_cashless_driver", { p_driver_id: id });
  if (error) throw error;
  const ids = parseCashlessDriverIds(data);
  if (!ids.includes(id)) throw new Error("cashless driver was not saved");
  return ids;
}

/**
 * Разрешить уход баланса до {@link SHIFT_BALANCE_FLOOR} в Fleet
 * (`account.balance_limit`), иначе списания в минус могут отвергаться.
 */
export async function ensureShiftBalanceLimit(p: Park, driverId: string): Promise<void> {
  const profile = await fleetJson(
    p,
    "GET",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
  );
  const account = {
    ...(profile?.account || {}),
    balance_limit: String(SHIFT_BALANCE_FLOOR),
    block_orders_on_balance_below_limit: false,
  };
  const body = { ...profile, account };
  const idem = `i2bl${driverId}${crypto.randomUUID()}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 32);
  await fleetJson(
    p,
    "PUT",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
    body,
    { "X-Idempotency-Token": idem },
  );
}

/** Включить «только карта» через высокий balance_limit. После сменного −8000 вызвать снова. */
export async function ensureCashlessBalanceLimit(
  p: Park,
  driverId: string,
  limit: number = CASHLESS_BALANCE_LIMIT,
): Promise<void> {
  const profile = await fleetJson(
    p,
    "GET",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
  );
  const account = {
    ...(profile?.account || {}),
    balance_limit: String(limit),
    block_orders_on_balance_below_limit: false,
  };
  const body = { ...profile, account };
  const idem = `hvcash${driverId}${crypto.randomUUID()}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 32);
  await fleetJson(
    p,
    "PUT",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
    body,
    { "X-Idempotency-Token": idem },
  );
}

/** Если водитель в списке «только карта» — вернуть высокий лимит после операций смены. */
export async function restoreCashlessBalanceLimitIfNeeded(
  sb: SupabaseClient,
  p: Park,
  driverId: string | null | undefined,
): Promise<boolean> {
  if (!driverId) return false;
  if (!(await isCashlessDriver(sb, driverId))) return false;
  await ensureCashlessBalanceLimit(p, driverId);
  return true;
}

/**
 * Сменить условие работы водителя в Fleet + CRM (`work_rule_id` / `park_percent`).
 * Как `set_work_rule` в fleet.py: GET профиля → PUT с новым work_rule_id.
 * На смене (`preferShift`) также выставляет balance_limit = −8000.
 */
export async function setDriverWorkPercent(
  sb: SupabaseClient,
  p: Park,
  driverId: string,
  percent: number,
  opts?: { preferShift?: boolean },
): Promise<{ workRuleId: string; workRuleName: string; percent: number }> {
  const rule = await resolveWorkRuleByPercent(p, percent, opts);
  const profile = await fleetJson(
    p,
    "GET",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
  );
  const account: Record<string, unknown> = {
    ...(profile?.account || {}),
    work_rule_id: rule.id,
  };
  if (opts?.preferShift) {
    account.balance_limit = String(SHIFT_BALANCE_FLOOR);
    account.block_orders_on_balance_below_limit = false;
  }
  const body = { ...profile, account };
  const idem = `i2wr${driverId}p${percent}${crypto.randomUUID()}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 32);
  await fleetJson(
    p,
    "PUT",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
    body,
    { "X-Idempotency-Token": idem },
  );
  const { error } = await sb.from("drivers").update({
    work_rule_id: rule.id,
    park_percent: percent,
    updated_at: new Date().toISOString(),
  }).eq("id", driverId);
  if (error) throw new Error(`CRM work_rule: ${error.message}`);
  console.log(
    `setDriverWorkPercent: ${driverId} → ${percent}% rule=${rule.name || rule.id}` +
      (opts?.preferShift ? " (shift)" : ""),
  );
  return { workRuleId: rule.id, workRuleName: rule.name, percent };
}

/** Fleet passenger category → bot CarClass rank (higher = richer tariff). */
const FLEET_PASSENGER_RANK: Record<string, number> = {
  econom: 1,
  eco: 1,
  start: 1,
  standart: 1,
  comfort: 2,
  comfort_plus: 3,
  comfortplus: 3,
  business: 4,
  vip: 4,
  premier: 5,
  ultimate: 5,
  ultima: 6,
  maybach: 6,
  personal_driver: 6,
  premium_van: 6,
  premium_suv: 6,
};

const CLASS_RANK: Record<CarClass, number> = {
  econom: 1,
  minivan: 6,
  comfort: 2,
  comfort_plus: 3,
  business: 4,
  premier: 5,
  ultima: 6,
};

const CLASS_TO_FLEET_CATEGORY: Record<CarClass, string> = {
  econom: "econom",
  minivan: "minivan",
  comfort: "comfort",
  comfort_plus: "comfort_plus",
  business: "business",
  premier: "premier",
  ultima: "ultima",
};

/** Categories Fleet rejects on PUT (loyalty / delivery). Strip from write body. */
const NON_WRITABLE_VEHICLE_CATEGORIES = new Set([
  "fastmasters_1",
  "fastmasters_2",
  "fastmasters_3",
  "fastmasters_4",
  "eda",
  "lavka",
]);

/**
 * Cap passenger tariffs at `target`: drop richer classes, keep service cats
 * (express/intercity/minivan/…) and cheaper passenger tiers, ensure target present.
 */
export function categoriesForTargetClass(
  cats: string[],
  target: CarClass,
): string[] {
  const maxRank = CLASS_RANK[target];
  const targetCat = CLASS_TO_FLEET_CATEGORY[target];
  const out: string[] = [];
  for (const raw of cats || []) {
    const c = String(raw || "").trim();
    if (!c || NON_WRITABLE_VEHICLE_CATEGORIES.has(c)) continue;
    const rank = FLEET_PASSENGER_RANK[c.toLowerCase().replace(/-/g, "_")];
    if (rank != null && rank > maxRank) continue;
    out.push(c);
  }
  if (!out.includes(targetCat)) out.push(targetCat);
  return [...new Set(out)].sort();
}

async function fleetBoundCarId(p: Park, driverId: string): Promise<string | null> {
  const resp = await fleetJson(p, "POST", "/v1/parks/driver-profiles/list", {
    query: { park: { id: p.fleet_park_id, driver_profile: { id: [driverId] } } },
    fields: { car: ["id"], driver_profile: ["id"] },
    limit: 1,
  });
  const carId = resp?.driver_profiles?.[0]?.car?.id;
  return carId ? String(carId) : null;
}

async function getFleetVehicle(p: Park, vehicleId: string): Promise<Record<string, unknown>> {
  return await fleetJson(
    p,
    "GET",
    `/v2/parks/vehicles/car?vehicle_id=${encodeURIComponent(vehicleId)}`,
  );
}

async function putFleetVehicle(
  p: Park,
  vehicleId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const idem = `mbcc${vehicleId}${crypto.randomUUID()}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 32);
  return await fleetJson(
    p,
    "PUT",
    `/v2/parks/vehicles/car?vehicle_id=${encodeURIComponent(vehicleId)}`,
    body,
    { "X-Idempotency-Token": idem },
  );
}

export type SetDriverCarClassResult = {
  carClass: CarClass;
  label: string;
  vehicleId: string;
  categories: string[];
  shiftPrice: number | null;
  shiftUpdated: boolean;
};

/**
 * Staff: сменить класс/тариф авто (Эконом…Ультима).
 * Fleet park_profile.categories (cap) + CRM car_class/catalog + active shift.price sync.
 * Не трогает work_rule / park_percent / вкл-выкл смены.
 */
export async function setDriverCarClass(
  sb: SupabaseClient,
  p: Park,
  driverId: string,
  carClass: CarClass,
): Promise<SetDriverCarClassResult> {
  if (!CAR_CLASSES.includes(carClass)) {
    throw new Error(`Недопустимый класс: ${carClass}`);
  }
  const { data: driver } = await sb.from("drivers")
    .select("id")
    .eq("id", driverId)
    .eq("park_id", p.id)
    .maybeSingle();
  if (!driver) throw new Error("Водитель не найден в CRM этого парка");

  const vehicleId = await fleetBoundCarId(p, driverId);
  if (!vehicleId) throw new Error("У водителя нет привязанного авто в Fleet");

  const vehicle = await getFleetVehicle(p, vehicleId);
  const parkProfile = { ...((vehicle.park_profile as Record<string, unknown>) || {}) };
  const before = Array.isArray(parkProfile.categories)
    ? (parkProfile.categories as unknown[]).map(String)
    : [];
  const after = categoriesForTargetClass(before, carClass);
  const sameCats =
    before.length === after.length &&
    [...before].sort().join("|") === after.join("|");

  if (!sameCats) {
    const body: Record<string, unknown> = {
      ...vehicle,
      park_profile: { ...parkProfile, categories: after },
    };
    const licenses = {
      ...((body.vehicle_licenses as Record<string, unknown>) || {}),
    };
    const sts = String(licenses.registration_certificate || "").trim();
    const vin = String(
      ((body.vehicle_specifications as Record<string, unknown>) || {}).vin || "",
    ).trim();
    if (!sts) {
      if (!vin) {
        throw new Error(
          "Fleet: пустые СТС и VIN — нельзя обновить categories авто",
        );
      }
      licenses.registration_certificate = vin;
      body.vehicle_licenses = licenses;
      console.warn(
        `setDriverCarClass: empty STS → filled from VIN for vehicle ${vehicleId}`,
      );
    }
    await putFleetVehicle(p, vehicleId, body);
    const verify = await getFleetVehicle(p, vehicleId);
    const verified = Array.isArray((verify.park_profile as Record<string, unknown>)?.categories)
      ? ((verify.park_profile as Record<string, unknown>).categories as unknown[]).map(String)
      : [];
    const targetCat = CLASS_TO_FLEET_CATEGORY[carClass];
    const maxRank = CLASS_RANK[carClass];
    const hasTarget = verified.includes(targetCat);
    const hasRicher = verified.some((c) => {
      const rank = FLEET_PASSENGER_RANK[c.toLowerCase().replace(/-/g, "_")];
      return rank != null && rank > maxRank;
    });
    if (!hasTarget || hasRicher) {
      throw new Error(
        `Fleet categories verify failed: want ≤${carClass}, got [${verified.join(", ")}]`,
      );
    }
  }

  const { error: crmErr } = await sb.from("drivers").update({
    car_class: carClass,
    car_class_source: "catalog",
    updated_at: new Date().toISOString(),
  }).eq("id", driverId).eq("park_id", p.id);
  if (crmErr) throw new Error(`CRM car_class: ${crmErr.message}`);

  const { data: priceRow } = await sb.from("hv_shift_class_prices")
    .select("price")
    .eq("car_class", carClass)
    .maybeSingle();
  const shiftPrice = priceRow != null ? Number(priceRow.price) : null;

  let shiftUpdated = false;
  if (shiftPrice != null && Number.isFinite(shiftPrice) && shiftPrice > 0) {
    const { data: shift } = await sb.from("shifts")
      .select("id, price")
      .eq("driver_id", driverId)
      .eq("status", "active")
      .maybeSingle();
    if (shift && Math.abs(Number(shift.price) - shiftPrice) > 0.01) {
      const { error: shErr } = await sb.from("shifts").update({
        price: shiftPrice,
      }).eq("id", shift.id);
      if (shErr) throw new Error(`shift price: ${shErr.message}`);
      shiftUpdated = true;
    }
  }

  console.log(
    `setDriverCarClass: ${driverId} → ${carClass}` +
      ` vehicle=${vehicleId} cats=[${after.join(",")}]` +
      (shiftUpdated ? ` shiftPrice=${shiftPrice}` : ""),
  );
  return {
    carClass,
    label: CAR_CLASS_LABEL[carClass],
    vehicleId,
    categories: after,
    shiftPrice,
    shiftUpdated,
  };
}

export async function resolveDefaultWorkRuleId(p: Park): Promise<string> {
  const rules = await listWorkRules(p);
  const byName = rules.find((r) => String(r.name || "").trim() === "Штатный");
  if (byName?.id) return byName.id;
  const enabled = rules.find((r) => r.is_enabled);
  if (enabled?.id) return enabled.id;
  if (rules[0]?.id) return rules[0].id;
  throw new Error("В парке нет условий работы");
}

export type CreateDriverInput = {
  phone: string; // Яндекс Про
  fullName: string;
  licenseNumber: string;
  licenseCountry: string;
  licenseIssue: string; // YYYY-MM-DD
  licenseExpiry: string;
  telegramId: number;
  employmentType: EmploymentType;
  /** Телефон для «Мой налог» (самозанятый); по умолчанию = phone */
  selfemployedPhone?: string;
  taxSystem?: TaxSystem;
  /**
   * Адрес регистрации / проживания.
   * Fleet требует `person.contact_info.address` для СМЗ/ИП
   * (`missing_required_field_address`); для ИП также `person.id_doc.address`.
   * Если не передан — подставляем городской дефолт.
   */
  idDocAddress?: string;
  /** НДС для УСН/УСНП: true/false */
  valueAddedTax?: boolean;
  inn?: string;
  email?: string;
  /** Город регистрации: spb / msk / other */
  city?: "spb" | "msk" | "other";
  /** % условий работы; новые водители по умолчанию 3% */
  parkPercent?: number;
  carBrand?: string;
  carModel?: string;
  carClass?: string;
  carClassSource?: "fleet" | "catalog" | "manual";
};

export async function createDriverInPark(
  sb: SupabaseClient,
  p: Park,
  input: CreateDriverInput,
): Promise<{ driverId: string }> {
  const phone = toFleetPhone(input.phone);
  if (!phone) throw new Error("Некорректный телефон Яндекс Про");
  const licenseErr = fleetLicenseError({
    licenseNumber: input.licenseNumber,
    licenseIssue: input.licenseIssue,
    licenseExpiry: input.licenseExpiry,
  });
  if (licenseErr) throw new Error(licenseErr);
  const fio = splitFio(input.fullName);
  const city = input.city || "spb";
  const parkPercent = input.parkPercent ?? NEW_DRIVER_PARK_PERCENT;
  let workRuleId: string;
  let workRuleName: string | null = null;
  try {
    const rule = await resolveWorkRuleByPercent(p, parkPercent, { preferShift: false });
    workRuleId = rule.id;
    workRuleName = rule.name;
  } catch (e) {
    console.error("work rule by percent fallback:", parkPercent, e);
    workRuleId = await resolveDefaultWorkRuleId(p);
  }
  const hire = new Date().toISOString().slice(0, 10);
  const country = input.licenseCountry.toLowerCase().slice(0, 3);
  const idem = `i2new${input.telegramId}${phoneKey(phone)}${input.licenseNumber}${input.employmentType}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 32);

  let employment: Record<string, unknown>;
  if (input.employmentType === "selfemployed") {
    const taxPhone = toFleetPhone(input.selfemployedPhone || input.phone);
    if (!taxPhone) throw new Error("Некорректный телефон для самозанятого");
    employment = { type: "selfemployed", phone: taxPhone };
  } else if (input.employmentType === "individual_entrepreneur") {
    if (!input.taxSystem) throw new Error("Укажите систему налогообложения ИП");
    if (!input.idDocAddress?.trim()) throw new Error("Для ИП нужен адрес регистрации");
    const innDigits = String(input.inn || "").replace(/\D/g, "");
    if (innDigits.length !== 10 && innDigits.length !== 12) {
      throw new Error("Для ИП нужен ИНН: Fleet не создаёт профиль без tax_identification_number.");
    }
    if (!String(input.email || "").includes("@")) {
      throw new Error("Для ИП нужен email: Fleet не создаёт профиль без contact_info.email.");
    }
    employment = { type: "individual_entrepreneur", tax_system: input.taxSystem };
  } else {
    employment = { type: "park_employee" };
  }

  // Fleet: СМЗ/ИП падают с missing_required_field_address без contact_info.address.
  const address = (input.idDocAddress?.trim() || defaultRegistrationAddress(city));
  const person: Record<string, unknown> = {
    full_name: {
      last_name: fio.last_name,
      first_name: fio.first_name,
      ...(fio.middle_name ? { middle_name: fio.middle_name } : {}),
    },
    contact_info: {
      phone,
      address,
      ...(input.email?.trim() ? { email: input.email.trim() } : {}),
    },
    driver_license: {
      country,
      number: input.licenseNumber.replace(/\s/g, ""),
      issue_date: input.licenseIssue,
      expiry_date: input.licenseExpiry,
    },
  };
  if (input.inn) person.tax_identification_number = String(input.inn).replace(/\D/g, "");
  // ИП — обязательно id_doc.address; СМЗ — тоже принимается и не мешает.
  if (
    input.employmentType === "individual_entrepreneur" ||
    input.employmentType === "selfemployed"
  ) {
    person.id_doc = { address };
  }
  if (
    input.employmentType === "individual_entrepreneur" &&
    (input.taxSystem === "USN" || input.taxSystem === "USNP") &&
    typeof input.valueAddedTax === "boolean"
  ) {
    // Fleet принимает строку со ставкой. Из ответа «да» нельзя выбрать 5, 7 или 22%.
    if (input.valueAddedTax) {
      throw new Error("Для ИП с НДС нужно уточнить ставку: 5%, 7% или 22%.");
    }
    person.value_added_tax = "0";
  }

  const body = {
    contractor: {
      person,
      profile: { hire_date: hire },
      order_provider: { platform: true, partner: true },
      account: {
        // Смены могут уводить баланс до −8000; Fleet не должен резать списания у нуля.
        balance_limit: String(SHIFT_BALANCE_FLOOR),
        work_rule_id: workRuleId,
        block_orders_on_balance_below_limit: false,
      },
    },
    profession: "taxi/driver",
    employment,
  };

  const created = await fleetJson(
    p,
    "POST",
    "/v1/parks/contractors/profile",
    body,
    { "X-Idempotency-Token": idem },
  );
  const driverId = String(
    created.contractor_profile_id || created.id || created.driver_profile_id || "",
  );
  if (!driverId) throw new Error("Fleet не вернул id профиля");

  // Допуск на линию, если Яндекс требует approval
  try {
    const profile = await fleetJson(
      p,
      "GET",
      `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
    );
    if (profile?.is_online_authorized === false) {
      await fleetJson(
        p,
        "POST",
        `/v1/parks/contractors/approval?contractor_profile_id=${encodeURIComponent(driverId)}`,
        { decision: "accept" },
        { "X-Idempotency-Token": idem.slice(0, 30) + "ap" },
      );
    }
  } catch (e) {
    console.error("approval optional:", e);
  }

  const carBrand = input.carBrand?.trim() || null;
  const carModel = input.carModel?.trim() || null;
  const carClass = input.carClass?.trim() || null;
  const { error } = await sb.from("drivers").upsert({
    id: driverId,
    park_id: p.id,
    last_name: fio.last_name,
    first_name: fio.first_name,
    middle_name: fio.middle_name,
    phone,
    work_status: "working",
    current_status: "offline",
    balance: 0,
    hire_date: hire,
    work_rule_id: workRuleId,
    park_percent: parkPercent,
    city,
    car: [carBrand, carModel].filter(Boolean).join(" ") || null,
    car_brand: carBrand,
    car_model: carModel,
    car_class: carClass,
    car_class_source: carClass ? (input.carClassSource || "catalog") : null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`CRM: ${error.message}`);

  console.log(
    `createDriverInPark: ${driverId} city=${city} percent=${parkPercent}` +
      (workRuleName ? ` rule=${workRuleName}` : ""),
  );
  return { driverId };
}

export async function findInParkByPhone(
  sb: SupabaseClient,
  phone: string,
): Promise<Record<string, unknown> | null> {
  const { data } = await sb.rpc("hv_bot_find", { p_phone: phone });
  const rows = (data || []) as Record<string, unknown>[];
  if (!rows.length) return null;
  rows.sort((a, b) =>
    Number(b.work_status === "working") - Number(a.work_status === "working"));
  return rows[0];
}

/** Поиск профиля в Fleet по номеру ВУ (для link existing при duplicate_driver_license). */
export async function findInFleetByLicense(
  p: Park,
  licenseNumber: string,
): Promise<{ driverId: string; workStatus: string | null; fullName: string } | null> {
  const needle = String(licenseNumber || "").replace(/\s/g, "").toLowerCase();
  if (!needle) return null;
  const data = await fleetJson(p, "POST", "/v1/parks/driver-profiles/list", {
    query: { park: { id: p.fleet_park_id }, text: needle },
    fields: {
      driver_profile: [
        "id",
        "first_name",
        "last_name",
        "middle_name",
        "driver_license",
        "work_status",
      ],
    },
    limit: 20,
  });
  const rows = (data.driver_profiles || []) as Array<{
    driver_profile?: {
      id?: string;
      first_name?: string;
      last_name?: string;
      middle_name?: string;
      work_status?: string;
      driver_license?: { number?: string; normalized_number?: string };
    };
  }>;
  for (const row of rows) {
    const dp = row.driver_profile || {};
    const lic = String(
      dp.driver_license?.normalized_number || dp.driver_license?.number || "",
    ).replace(/\s/g, "").toLowerCase();
    if (lic !== needle || !dp.id) continue;
    const fullName = [dp.last_name, dp.first_name, dp.middle_name].filter(Boolean).join(" ");
    return {
      driverId: String(dp.id),
      workStatus: dp.work_status ? String(dp.work_status) : null,
      fullName,
    };
  }
  return null;
}

/**
 * Upsert CRM-строки водителя после link existing (approve при duplicate ВУ).
 */
export async function upsertCrmDriverFromFleet(
  sb: SupabaseClient,
  p: Park,
  driverId: string,
  opts?: {
    fullName?: string;
    phone?: string;
    city?: "spb" | "msk" | "other" | string;
    parkPercent?: number;
    carBrand?: string | null;
    carModel?: string | null;
    carClass?: string | null;
  },
): Promise<void> {
  const profile = await fleetJson(
    p,
    "GET",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
  );
  const fioRaw = opts?.fullName || "";
  const fromProfile = profile?.person?.full_name || {};
  const fio = fioRaw.trim()
    ? splitFio(fioRaw)
    : {
      last_name: String(fromProfile.last_name || "Водитель"),
      first_name: String(fromProfile.first_name || "—"),
      middle_name: fromProfile.middle_name ? String(fromProfile.middle_name) : null,
    };
  const phone = toFleetPhone(
    opts?.phone || profile?.person?.contact_info?.phone || "",
  );
  const city = opts?.city || "spb";
  const parkPercent = opts?.parkPercent ?? NEW_DRIVER_PARK_PERCENT;
  let workRuleId = profile?.account?.work_rule_id
    ? String(profile.account.work_rule_id)
    : "";
  if (!workRuleId) {
    try {
      workRuleId = (await resolveWorkRuleByPercent(p, parkPercent, { preferShift: false })).id;
    } catch {
      workRuleId = await resolveDefaultWorkRuleId(p);
    }
  }
  const hire = String(profile?.profile?.hire_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const carBrand = opts?.carBrand?.trim() || null;
  const carModel = opts?.carModel?.trim() || null;
  const carClass = opts?.carClass?.trim() || null;
  const { error } = await sb.from("drivers").upsert({
    id: driverId,
    park_id: p.id,
    last_name: fio.last_name,
    first_name: fio.first_name,
    middle_name: fio.middle_name,
    phone: phone || null,
    work_status: String(profile?.profile?.work_status || "working"),
    current_status: "offline",
    balance: 0,
    hire_date: hire,
    work_rule_id: workRuleId,
    park_percent: parkPercent,
    city,
    car: [carBrand, carModel].filter(Boolean).join(" ") || null,
    car_brand: carBrand,
    car_model: carModel,
    car_class: carClass,
    car_class_source: carClass ? "catalog" : null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`CRM link: ${error.message}`);
}
