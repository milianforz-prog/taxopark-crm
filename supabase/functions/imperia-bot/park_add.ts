/** Создание профиля нового водителя в Fleet «Империя». */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fleetIdempotencyToken } from "./idempotency.ts";

export type Park = {
  id: string;
  name: string;
  fleet_park_id: string;
  client_id: string;
  api_key: string;
};

export type EmploymentType = "park_employee" | "selfemployed" | "individual_entrepreneur";
export type TaxSystem = "OSN" | "USN" | "AUSN" | "OSNP" | "USNP";

/**
 * Fleet `contractor.person.value_added_tax` — строка ставки, не boolean.
 * Допустимо: "0" без НДС, "5", "7", "22".
 * Анкета спрашивает только «да/нет»: нет → "0", да → общая ставка "22".
 */
export function fleetValueAddedTax(value: boolean | string | null | undefined): string | null {
  if (value === false || value === "false" || value === "0" || value === "нет") return "0";
  if (value === true || value === "true" || value === "1" || value === "да") return "22";
  if (value === "5" || value === "7" || value === "22") return value;
  return null;
}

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

/** Обычный мобильный +7 9XX. ИНН из 12 цифр и номер вида +0… сюда не проходит. */
export function russianMobile(raw: string | null | undefined): string | null {
  const d = phoneDigits(raw || "");
  let national = "";
  if (d.length === 11 && (d.startsWith("7") || d.startsWith("8"))) national = d.slice(1);
  else if (d.length === 10) national = d;
  else return null;
  if (!/^9\d{9}$/.test(national)) return null;
  return `+7${national}`;
}

/**
 * Телефон, по которому Fleet ищет уже стоящего на учёте самозанятого.
 * Если в «Мой налог» лежит не +7, а те же цифры, что в ИНН, берём телефон Яндекс Про.
 * ИНН в это поле не подставляем: иначе Яндекс пытается создать ИНН.
 */
export function selfemployedLookupPhone(
  moyNalog: string | null | undefined,
  yandexPhone: string | null | undefined,
  inn?: string | null,
): string | null {
  const innDigits = phoneDigits(inn || "");
  const moy = russianMobile(moyNalog);
  if (moy && phoneDigits(moy) !== innDigits) return moy;
  const yandex = russianMobile(yandexPhone);
  if (yandex && phoneDigits(yandex) !== innDigits) return yandex;
  return null;
}

export function phoneKey(phone: string): string {
  const d = phoneDigits(phone);
  return d.length >= 10 ? d.slice(-10) : "";
}

/** Адрес для Fleet. Короче 5 символов Яндекс не принимает как адрес. */
export function normalizeFleetAddress(raw: string | null | undefined): string | null {
  const address = String(raw || "").replace(/\s+/g, " ").trim();
  if (address.length < 5) return null;
  return address;
}

/** Метка в начале idempotency-токена, чтобы повтор с адресом не совпал с 400 без адреса. */
function addressIdempotencyMark(address: string): string {
  let h = 2166136261;
  for (let i = 0; i < address.length; i++) {
    h ^= address.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** ИНН физлица: ровно 12 цифр и верные контрольные. Телефон (10–11 цифр) сюда не проходит. */
export function normalizePersonInn(raw: string | null | undefined): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length !== 12) return null;
  const n = digits.split("").map((ch) => Number(ch));
  const mod = (coef: number[], len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += n[i] * coef[i];
    return (sum % 11) % 10;
  };
  const ok11 = mod([7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 10) === n[10];
  const ok12 = mod([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 11) === n[11];
  return ok11 && ok12 ? digits : null;
}

/** Текст сотруднику вместо сырого JSON Fleet. */
export function explainFleetCreateError(err: unknown, taxPhone: string | null): string {
  const raw = String(err instanceof Error ? err.message : err);
  if (/cannot_create_inn_for_selfemployed/i.test(raw)) {
    return (
      "Яндекс отказался создавать ИНН для самозанятого. " +
      "В запрос ИНН не кладётся: самозанятого ищем по телефону «Мой налог», " +
      "а ИНН Яндекс берёт сам. Тип занятости не меняю и плату не списываю."
    );
  }
  if (/taxpayer_unregistered/i.test(raw)) {
    const phone = taxPhone ? ` ${taxPhone}` : "";
    return (
      `Яндекс не нашёл самозанятого по телефону «Мой налог»${phone}. ` +
      `Этот номер не стоит на учёте. ИНН в запрос не отправлялся, Яндекс сам его не создаёт. ` +
      `Если самозанятости нет — отклоните заявку, пусть водитель подаст её как штатный.`
    );
  }
  return `Не удалось добавить в Fleet: ${raw.slice(0, 280)}`;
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
/** Режим активной смены. */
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
 * Новые водители до смены — всегда {@link NEW_DRIVER_PARK_PERCENT} (3%).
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
  const idem = fleetIdempotencyToken(`imbl${driverId}${crypto.randomUUID()}`);
  await fleetJson(
    p,
    "PUT",
    `/v2/parks/contractors/driver-profile?contractor_profile_id=${encodeURIComponent(driverId)}`,
    body,
    { "X-Idempotency-Token": idem },
  );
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
  opts?: { preferShift?: boolean; rule?: { id: string; name: string; percent: number } },
): Promise<{ workRuleId: string; workRuleName: string; percent: number }> {
  const rule = opts?.rule ?? await resolveWorkRuleByPercent(p, percent, opts);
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
  // Случайная часть спереди: иначе uuid срезается и повторный PUT в тот же день
  // Яндекс считает уже выполненным и не возвращает условие на 3%.
  const idem = fleetIdempotencyToken(`${crypto.randomUUID()}imwr${driverId}p${percent}`);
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

const FLEET_PASSENGER_RANK: Record<string, number> = {
  econom: 1, eco: 1, start: 1, standart: 1,
  comfort: 2,
  comfort_plus: 3, comfortplus: 3,
  business: 4, vip: 4,
  premier: 5, ultimate: 5,
  ultima: 6, maybach: 6, personal_driver: 6, premium_van: 6, premium_suv: 6,
  minivan: 6,
};

const CLASS_RANK: Record<string, number> = {
  econom: 1, comfort: 2, comfort_plus: 3, business: 4, premier: 5, ultima: 6,
};

const CLASS_TO_FLEET_CATEGORY: Record<string, string> = {
  econom: "econom", comfort: "comfort", comfort_plus: "comfort_plus",
  business: "business", premier: "premier", ultima: "ultima",
};

const CLASS_LABEL: Record<string, string> = {
  econom: "Эконом", comfort: "Комфорт", comfort_plus: "Комфорт+",
  business: "Бизнес", premier: "Премьер", ultima: "Ультима",
};

const NON_WRITABLE_VEHICLE_CATEGORIES = new Set([
  "fastmasters_1", "fastmasters_2", "fastmasters_3", "fastmasters_4", "eda", "lavka",
]);

function categoriesForTargetClass(cats: string[], target: string): string[] {
  const maxRank = CLASS_RANK[target];
  const targetCat = CLASS_TO_FLEET_CATEGORY[target];
  const out: string[] = [];
  for (const raw of cats || []) {
    const c = String(raw || "").trim();
    if (!c || NON_WRITABLE_VEHICLE_CATEGORIES.has(c)) continue;
    const rank = FLEET_PASSENGER_RANK[c.toLowerCase().replace(/-/g, "_")];
    if (rank != null && maxRank != null && rank > maxRank) continue;
    out.push(c);
  }
  if (targetCat && !out.includes(targetCat)) out.push(targetCat);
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

export type SetDriverCarClassResult = {
  carClass: string;
  label: string;
  vehicleId: string;
  categories: string[];
  shiftPrice: number | null;
  shiftUpdated: boolean;
};

/**
 * Сменить класс/тариф одного водителя: Fleet categories + CRM + цена активной смены.
 * Не меняет work_rule / park_percent и не включает смену.
 */
export async function setDriverCarClass(
  sb: SupabaseClient,
  p: Park,
  driverId: string,
  carClass: string,
): Promise<SetDriverCarClassResult> {
  if (!CLASS_TO_FLEET_CATEGORY[carClass]) throw new Error(`Недопустимый класс: ${carClass}`);
  const { data: driver } = await sb.from("drivers")
    .select("id")
    .eq("id", driverId)
    .eq("park_id", p.id)
    .maybeSingle();
  if (!driver) throw new Error("Водитель не найден в CRM этого парка");

  const vehicleId = await fleetBoundCarId(p, driverId);
  if (!vehicleId) throw new Error("У водителя нет привязанного авто в Fleet");

  const vehicle = await fleetJson(
    p, "GET", `/v2/parks/vehicles/car?vehicle_id=${encodeURIComponent(vehicleId)}`,
  ) as Record<string, unknown>;
  const parkProfile = { ...((vehicle.park_profile as Record<string, unknown>) || {}) };
  const before = Array.isArray(parkProfile.categories)
    ? (parkProfile.categories as unknown[]).map(String)
    : [];
  const after = categoriesForTargetClass(before, carClass);
  const sameCats = before.length === after.length &&
    [...before].sort().join("|") === after.join("|");

  if (!sameCats) {
    const body: Record<string, unknown> = {
      ...vehicle,
      park_profile: { ...parkProfile, categories: after },
    };
    const licenses = { ...((body.vehicle_licenses as Record<string, unknown>) || {}) };
    const sts = String(licenses.registration_certificate || "").trim();
    const vin = String(
      ((body.vehicle_specifications as Record<string, unknown>) || {}).vin || "",
    ).trim();
    if (!sts) {
      if (!vin) throw new Error("Fleet: пустые СТС и VIN — нельзя обновить categories авто");
      licenses.registration_certificate = vin;
      body.vehicle_licenses = licenses;
    }
    const idem = `${crypto.randomUUID()}imcc${vehicleId}`.replace(/[^a-zA-Z0-9]/g, "").slice(0, 64);
    await fleetJson(
      p, "PUT", `/v2/parks/vehicles/car?vehicle_id=${encodeURIComponent(vehicleId)}`,
      body, { "X-Idempotency-Token": idem },
    );
    const verify = await fleetJson(
      p, "GET", `/v2/parks/vehicles/car?vehicle_id=${encodeURIComponent(vehicleId)}`,
    ) as Record<string, unknown>;
    const verified = Array.isArray((verify.park_profile as Record<string, unknown>)?.categories)
      ? ((verify.park_profile as Record<string, unknown>).categories as unknown[]).map(String)
      : [];
    const targetCat = CLASS_TO_FLEET_CATEGORY[carClass];
    const maxRank = CLASS_RANK[carClass];
    const hasTarget = verified.includes(targetCat);
    const hasRicher = verified.some((c) => {
      const rank = FLEET_PASSENGER_RANK[c.toLowerCase().replace(/-/g, "_")];
      return rank != null && maxRank != null && rank > maxRank;
    });
    if (!hasTarget || hasRicher) {
      throw new Error(`Fleet categories verify failed: want ≤${carClass}, got [${verified.join(", ")}]`);
    }
  }

  const { error: crmErr } = await sb.from("drivers").update({
    car_class: carClass,
    car_class_source: "catalog",
    updated_at: new Date().toISOString(),
  }).eq("id", driverId).eq("park_id", p.id);
  if (crmErr) throw new Error(`CRM car_class: ${crmErr.message}`);

  const { data: priceRow } = await sb.from("imperia_shift_class_prices")
    .select("price")
    .eq("car_class", carClass)
    .maybeSingle();
  const shiftPrice = priceRow != null ? Number(priceRow.price) : null;
  let shiftUpdated = false;
  if (shiftPrice != null && Number.isFinite(shiftPrice) && shiftPrice > 0) {
    const { data: shift } = await sb.from("shifts")
      .select("id, price")
      .eq("park_id", p.id)
      .eq("driver_id", driverId)
      .eq("status", "active")
      .maybeSingle();
    if (shift && Math.abs(Number(shift.price) - shiftPrice) > 0.01) {
      const { error: shErr } = await sb.from("shifts").update({ price: shiftPrice }).eq("id", shift.id);
      if (shErr) throw new Error(`shift price: ${shErr.message}`);
      shiftUpdated = true;
    }
  }
  return {
    carClass,
    label: CLASS_LABEL[carClass] || carClass,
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
   * Адрес регистрации или пребывания.
   * Fleet требует его у всех типов занятости: уходит в
   * `person.contact_info.address` и `person.id_doc.address`.
   */
  idDocAddress?: string;
  /** НДС для УСН/УСНП. В анкете boolean; Fleet принимает строку ставки. */
  valueAddedTax?: boolean | string;
  inn?: string;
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
  const address = normalizeFleetAddress(input.idDocAddress);
  if (!address) throw new Error("Нужен адрес регистрации или пребывания");
  const innDigits = String(input.inn || "").replace(/\D/g, "");
  const inn = normalizePersonInn(input.inn);
  if (input.employmentType !== "selfemployed" && innDigits && !inn) {
    throw new Error("ИНН должен быть 12 цифр физлица. Телефон в ИНН не отправляю.");
  }
  const taxPhone = input.employmentType === "selfemployed"
    ? selfemployedLookupPhone(input.selfemployedPhone, input.phone, inn || innDigits)
    : null;
  if (input.employmentType === "selfemployed" && !taxPhone) {
    throw new Error(
      "Телефон «Мой налог» должен быть обычным +7. ИНН в телефон и в запрос Fleet не кладу.",
    );
  }
  const hire = new Date().toISOString().slice(0, 10);
  const country = input.licenseCountry.toLowerCase().slice(0, 3);
  // Хеш в начале: повтор не должен попасть в токен прошлого 400.
  // Для самозанятого в хеш входит телефон поиска, не ИНН: ИНН в запрос не кладём.
  // Сам хеш — base36 от 32 бит, вместе с «imi» это 4–10 символов.
  // Fleet принимает только 16–64 символа. Короткий токен даёт 400, водителя не создаёт.
  const idemSeed = input.employmentType === "selfemployed"
    ? `se|${taxPhone}|${address}|${input.telegramId}`
    : `${inn || "noinn"}|${address}|${input.telegramId}`;
  const idem = fleetIdempotencyToken(
    `imi${addressIdempotencyMark(idemSeed)}`,
  );

  let employment: Record<string, unknown>;
  if (input.employmentType === "selfemployed") {
    // Только телефон. tax_identification_number заставляет Яндекс создавать ИНН
    // и отвечает cannot_create_inn_for_selfemployed.
    employment = { type: "selfemployed", phone: taxPhone };
  } else if (input.employmentType === "individual_entrepreneur") {
    if (!input.taxSystem) throw new Error("Укажите систему налогообложения ИП");
    employment = { type: "individual_entrepreneur", tax_system: input.taxSystem };
  } else {
    employment = { type: "park_employee" };
  }

  const person: Record<string, unknown> = {
    full_name: {
      last_name: fio.last_name,
      first_name: fio.first_name,
      ...(fio.middle_name ? { middle_name: fio.middle_name } : {}),
    },
    contact_info: { phone, address },
    driver_license: {
      country,
      number: input.licenseNumber.replace(/\s/g, ""),
      issue_date: input.licenseIssue,
      expiry_date: input.licenseExpiry,
    },
    id_doc: { address },
  };
  if (inn && input.employmentType !== "selfemployed") person.tax_identification_number = inn;
  if (
    input.employmentType === "individual_entrepreneur" &&
    (input.taxSystem === "USN" || input.taxSystem === "USNP")
  ) {
    const vat = fleetValueAddedTax(input.valueAddedTax);
    if (!vat) throw new Error("Для УСН укажите НДС");
    person.value_added_tax = vat;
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
        { "X-Idempotency-Token": fleetIdempotencyToken(idem.slice(0, 30) + "ap") },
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
  const { data } = await sb.rpc("imperia_bot_find", { p_phone: phone });
  const rows = (data || []) as Record<string, unknown>[];
  if (!rows.length) return null;
  rows.sort((a, b) =>
    Number(b.work_status === "working") - Number(a.work_status === "working"));
  return rows[0];
}
