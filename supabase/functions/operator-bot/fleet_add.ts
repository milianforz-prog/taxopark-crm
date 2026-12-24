/** Создание водителя и машины в уже сохранённом парке. Баланс существующих не трогает. */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { DocFields } from "./parse_docs.ts";

const FLEET = "https://fleet-api.taxi.yandex.net";

export type ParkCreds = {
  parkId: string;
  fleetParkId: string;
  clientId: string;
  apiKey: string;
};

function phoneDigits(phone: string): string {
  return String(phone || "").replace(/\D/g, "");
}

export function toFleetPhone(phone: string): string | null {
  const d = phoneDigits(phone);
  if (d.length === 10) return `+7${d}`;
  if (d.length === 11 && (d.startsWith("7") || d.startsWith("8"))) return `+7${d.slice(1)}`;
  return null;
}

async function fleetJson(
  p: ParkCreds,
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
      "X-Client-ID": p.clientId,
      "X-API-Key": p.apiKey,
      "X-Park-ID": p.fleetParkId,
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Fleet HTTP ${res.status}`);
  return text ? JSON.parse(text) : {};
}

async function workRuleId(p: ParkCreds): Promise<string> {
  const data = await fleetJson(p, "GET", `/v1/parks/driver-work-rules?park_id=${encodeURIComponent(p.fleetParkId)}`);
  const rules = (data.rules || []) as Array<{ id?: string; name?: string; is_enabled?: boolean }>;
  const named = rules.find((r) => String(r.name || "").trim() === "Штатный");
  if (named?.id) return named.id;
  const enabled = rules.find((r) => r.is_enabled && r.id);
  if (enabled?.id) return enabled.id;
  if (rules[0]?.id) return rules[0].id;
  throw new Error("no work rule");
}

export async function findDriverByPhone(sb: SupabaseClient, parkId: string, phone: string) {
  const key = phoneDigits(phone).slice(-10);
  const { data } = await sb.from("drivers").select("id, phone, work_status").eq("park_id", parkId);
  const hit = ((data || []) as Array<{ id: string; phone: string | null; work_status: string | null }>)
    .find((row) => phoneDigits(row.phone || "").slice(-10) === key);
  return hit || null;
}

export async function createDriver(
  sb: SupabaseClient,
  p: ParkCreds,
  phone: string,
  fields: DocFields,
): Promise<string> {
  const fleetPhone = toFleetPhone(phone);
  if (!fleetPhone) throw new Error("bad phone");
  const rule = await workRuleId(p);
  const hire = new Date().toISOString().slice(0, 10);
  const idem = `op${p.parkId.slice(0, 8)}${phoneDigits(fleetPhone).slice(-10)}${fields.licenseNumber}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 32);
  const created = await fleetJson(p, "POST", "/v1/parks/contractors/profile", {
    contractor: {
      person: {
        full_name: {
          last_name: fields.lastName,
          first_name: fields.firstName,
          ...(fields.middleName ? { middle_name: fields.middleName } : {}),
        },
        contact_info: { phone: fleetPhone },
        driver_license: {
          country: fields.licenseCountry,
          number: String(fields.licenseNumber || "").replace(/\s/g, ""),
          issue_date: fields.licenseIssue,
          expiry_date: fields.licenseExpiry,
        },
      },
      profile: { hire_date: hire },
      order_provider: { platform: true, partner: true },
      account: {
        balance_limit: "-8000",
        work_rule_id: rule,
        block_orders_on_balance_below_limit: false,
      },
    },
    profession: "taxi/driver",
    employment: { type: "park_employee" },
  }, { "X-Idempotency-Token": idem });
  const driverId = String(created.contractor_profile_id || created.id || created.driver_profile_id || "");
  if (!driverId) throw new Error("empty driver id");
  const { data: existing } = await sb.from("drivers").select("id").eq("id", driverId).maybeSingle();
  const patch = {
    id: driverId,
    park_id: p.parkId,
    last_name: fields.lastName,
    first_name: fields.firstName,
    middle_name: fields.middleName || null,
    phone: fleetPhone,
    work_status: "working",
    current_status: "offline",
    hire_date: hire,
    work_rule_id: rule,
    updated_at: new Date().toISOString(),
  };
  if (existing?.id) {
    const { error } = await sb.from("drivers").update(patch).eq("id", driverId);
    if (error) throw new Error("crm update");
  } else {
    const { error } = await sb.from("drivers").insert(patch);
    if (error) throw new Error("crm insert");
  }
  return driverId;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createAndBindCar(
  sb: SupabaseClient,
  p: ParkCreds,
  driverId: string,
  fields: DocFields,
): Promise<string> {
  const plate = String(fields.plate || "");
  const vin = String(fields.vin || "");
  const idem = (await sha256Hex(`v1|car|${p.fleetParkId}|${vin || plate}`)).slice(0, 32);
  const created = await fleetJson(p, "POST", "/v2/parks/vehicles/car", {
    park_profile: {
      callsign: plate.slice(0, 16),
      status: "working",
      is_park_property: false,
      fuel_type: fields.fuel,
      categories: [fields.carClass],
    },
    vehicle_licenses: {
      licence_plate_number: plate,
      registration_certificate: fields.sts,
    },
    vehicle_specifications: {
      brand: fields.brand,
      model: fields.model,
      color: fields.color,
      year: fields.year,
      transmission: fields.transmission,
      vin,
    },
  }, { "X-Idempotency-Token": idem });
  const vehicleId = String(created.vehicle_id || created.car_id || created.id || "");
  if (!vehicleId) throw new Error("empty car id");
  const qs = new URLSearchParams({
    park_id: p.fleetParkId,
    driver_profile_id: driverId,
    car_id: vehicleId,
  });
  const bind = await fetch(`${FLEET}/v1/parks/driver-profiles/car-bindings?${qs}`, {
    method: "PUT",
    headers: {
      "Accept-Language": "ru",
      "X-Client-ID": p.clientId,
      "X-API-Key": p.apiKey,
      "X-Park-ID": p.fleetParkId,
    },
  });
  if (!bind.ok) throw new Error(`bind HTTP ${bind.status}`);
  const { error } = await sb.from("drivers").update({
    car_brand: fields.brand,
    car_model: fields.model,
    car: [fields.brand, fields.model].filter(Boolean).join(" ") || null,
    car_number: plate,
    car_class: fields.carClass,
    car_class_source: "manual",
    updated_at: new Date().toISOString(),
  }).eq("id", driverId);
  if (error) throw new Error("crm car");
  return vehicleId;
}
