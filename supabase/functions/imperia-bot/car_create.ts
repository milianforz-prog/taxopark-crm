/** Создание авто в Fleet (POST /v2/parks/vehicles/car) для парка «Империя». */
import type { CarClass } from "./staff.ts";
import { fleetIdempotencyToken } from "./idempotency.ts";

export type ParkCreds = {
  fleet_park_id: string;
  client_id: string;
  api_key: string;
};

export type CarCreateInput = {
  plate: string;
  brand: string;
  model: string;
  color: string;
  year: number;
  vin: string;
  registrationCertificate: string;
  transmission: Transmission;
  fuelType: FuelType;
  carClass: CarClass;
  callsign?: string;
};

export const TRANSMISSIONS = [
  { code: "mechanical", label: "Механика" },
  { code: "automatic", label: "Автомат" },
  { code: "robotic", label: "Робот" },
  { code: "variator", label: "Вариатор" },
] as const;
export type Transmission = (typeof TRANSMISSIONS)[number]["code"];

export const FUEL_TYPES = [
  { code: "petrol", label: "Бензин" },
  { code: "methane", label: "Метан" },
  { code: "propane", label: "Пропан" },
  { code: "electricity", label: "Электро" },
] as const;
export type FuelType = (typeof FUEL_TYPES)[number]["code"];

/** Цвета из справочника Диспетчерской (кириллица). */
export const CAR_COLORS = [
  "Белый",
  "Черный",
  "Серый",
  "Серебристый",
  "Бежевый",
  "Красный",
  "Синий",
  "Голубой",
  "Зеленый",
  "Желтый",
  "Коричневый",
  "Оранжевый",
  "Пурпурный",
  "Розовый",
  "Фиолетовый",
  "Золотой",
] as const;

const FLEET = "https://fleet-api.taxi.yandex.net";

const CLASS_TO_CATEGORY: Record<CarClass, string> = {
  econom: "econom",
  comfort: "comfort",
  comfort_plus: "comfort_plus",
  business: "business",
  premier: "premier",
  ultima: "ultima",
};

export function normalizePlate(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/Ё/g, "Е")
    .replace(/\s+/g, "");
}

export function normalizeVin(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/О/g, "0")
    .replace(/І/g, "I");
}

export function normalizeSts(raw: string): string {
  return String(raw || "").replace(/\s+/g, "").toUpperCase();
}

export function parseCarYear(raw: string): number | null {
  const m = String(raw || "").match(/(19|20)\d{2}/);
  if (!m) return null;
  const y = Number(m[0]);
  const now = new Date().getFullYear() + 1;
  if (y < 1985 || y > now) return null;
  return y;
}

export function isValidVin(vin: string): boolean {
  // РФ: обычно 17; допускаем 11–17 (некоторые спецТС)
  return /^[A-HJ-NPR-Z0-9]{11,17}$/i.test(vin);
}

export function isValidSts(sts: string): boolean {
  // серия+номер СТС: 8–12 цифр/букв без пробелов
  return /^[A-ZА-Я0-9]{8,15}$/i.test(sts);
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function carIdempotencyToken(
  parkId: string,
  vin: string,
  plate: string,
): Promise<string> {
  const hex = await sha256Hex(`v1|car|${parkId}|${vin || plate}`);
  return fleetIdempotencyToken(hex.slice(0, 32));
}

export function buildCreateCarBody(input: CarCreateInput): Record<string, unknown> {
  const plate = normalizePlate(input.plate);
  const vin = normalizeVin(input.vin);
  const category = CLASS_TO_CATEGORY[input.carClass] || "econom";
  return {
    park_profile: {
      callsign: String(input.callsign || plate).slice(0, 16),
      status: "working",
      is_park_property: false,
      fuel_type: input.fuelType,
      categories: [category],
    },
    vehicle_licenses: {
      licence_plate_number: plate,
      registration_certificate: normalizeSts(input.registrationCertificate),
    },
    vehicle_specifications: {
      brand: input.brand,
      model: input.model,
      color: input.color,
      year: input.year,
      transmission: input.transmission,
      vin,
    },
  };
}

export async function createCarInFleet(
  p: ParkCreds,
  input: CarCreateInput,
): Promise<{ vehicle_id: string }> {
  const body = buildCreateCarBody(input);
  const idem = await carIdempotencyToken(
    p.fleet_park_id,
    normalizeVin(input.vin),
    normalizePlate(input.plate),
  );
  const res = await fetch(FLEET + "/v2/parks/vehicles/car", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": "ru",
      "X-Client-ID": p.client_id,
      "X-API-Key": p.api_key,
      "X-Park-ID": p.fleet_park_id,
      "X-Idempotency-Token": idem,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Fleet create car HTTP ${res.status}: ${text.slice(0, 400)}`);
  const data = text ? JSON.parse(text) : {};
  const vehicleId = String(data.vehicle_id || data.car_id || data.id || "");
  if (!vehicleId) throw new Error("Fleet create car: пустой vehicle_id");
  return { vehicle_id: vehicleId };
}

export function transmissionLabel(code: string): string {
  return TRANSMISSIONS.find((t) => t.code === code)?.label || code;
}

export function fuelLabel(code: string): string {
  return FUEL_TYPES.find((t) => t.code === code)?.label || code;
}
