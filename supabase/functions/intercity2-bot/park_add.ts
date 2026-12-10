/** Создание профиля нового водителя в Fleet «Интерсити 2». */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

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
    contact_info: { phone, address },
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
    person.value_added_tax = input.valueAddedTax;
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
  const { data } = await sb.rpc("i2_bot_find", { p_phone: phone });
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
