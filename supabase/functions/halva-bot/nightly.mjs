import {
  checkedPrice,
  fromCatalog,
  indexCatalog,
  parks,
  token,
  vehicleKey,
} from "./vehicle.ts";
import catalog from "./data/spb_classifier.ts";

const models = indexCatalog(catalog.models);
const stop = (reason) => ({ ok: false, reason });
const aliases = {
  eco: "econom",
  start: "econom",
  standart: "econom",
  comfortplus: "comfort_plus",
  vip: "business",
  ultimate: "premier",
  maybach: "ultima",
};
function allowsCategory(car, target) {
  const values = car.category ?? car.categories;
  if (!Array.isArray(values)) return false;
  return values.some((raw) => {
    const key = String(raw).toLowerCase().replace(/-/g, "_");
    return (Object.hasOwn(aliases, key) ? aliases[key] : key) === target;
  });
}

// Never use Fleet's highest enabled category as a price. It can include multiple services.
export function classify(k, p, row, d, item, year, index = models) {
  if (
    !Object.hasOwn(parks, k) || !p?.id || !p.fleet_park_id || !d?.id ||
    p.id !== row.park_id || p.id !== d.park_id || d.id !== row.driver_id ||
    row.status !== "active" || row.source !== "bot"
  ) return stop("scope");
  if (
    item?.driver_profile?.id !== d.id ||
    (item.park?.id && item.park.id !== p.fleet_park_id)
  ) return stop("profile");
  if (
    item.driver_profile.work_status !== "working" || d.work_status === "fired"
  ) return stop("work_status");
  const accounts = (item.accounts ?? []).filter((a) =>
    a.type === "current" && a.currency === "RUB"
  );
  if (
    accounts.length !== 1 ||
    !/^-?\d+(?:\.\d+)?$/.test(String(accounts[0].balance)) ||
    !Number.isFinite(Number(accounts[0].balance))
  ) return stop("balance");
  const car = item.car;
  if (
    !car || typeof car.id !== "string" || !car.id.trim() ||
    car.status !== "working" ||
    !vehicleKey(car) || !token(car.number)
  ) return stop("vehicle");
  const y = Number(car.year);
  if (!Number.isInteger(y) || y < 1980 || y > year + 1) return stop("year");
  const prior = d.car_class_vehicle_id;
  const first = !prior;
  const manual = d.car_class_source === "manual";
  const oldKey = vehicleKey({ brand: d.car_brand, model: d.car_model });
  const distinctModel = Boolean(oldKey && oldKey !== vehicleKey(car));
  const plateMatches = Boolean(
    token(d.car_number) && token(d.car_number) === token(car.number),
  );
  const catalogClass = fromCatalog(k, car, index, year);
  if (first && !plateMatches && (!oldKey || !distinctModel)) {
    return stop("baseline_conflict");
  }
  // Existing staff decisions always take priority for a known vehicle. Never infer a new
  // manual binding from the number alone if the model and the tariff disagree.
  if (
    first && manual &&
    (!plateMatches || !oldKey ||
      (distinctModel && catalogClass !== d.car_class))
  ) {
    return stop("unbound_manual");
  }
  const changed = first ? distinctModel && !manual : prior !== car.id;
  const keep = manual && !changed;
  const cls = (!changed && d.car_class) || catalogClass;
  if (!cls) return stop("catalog");
  if ((changed || !d.car_class) && !allowsCategory(car, cls)) {
    return stop("category");
  }
  if (first && !d.car_class && distinctModel) return stop("baseline_conflict");
  const flag = !catalogClass
    ? "catalog_missing"
    : cls !== catalogClass
    ? "class_diff"
    : !allowsCategory(car, cls)
    ? "category_diff"
    : null;
  const reason = changed
    ? (first ? "initial_replacement" : "replacement")
    : keep
    ? (first ? "initial_manual" : "manual")
    : first
    ? "baseline"
    : "same";
  return {
    ok: true,
    reason,
    cls,
    changed,
    keep,
    flag,
    catalogClass,
    first,
    car,
    account: accounts[0],
  };
}

export async function inspectVehicle({ k, p, row, d, fleet, prices, now }) {
  const read = async () => {
    const result = await fleet(
      p,
      "/v1/parks/driver-profiles/list",
      {
        query: {
          park: {
            id: p.fleet_park_id,
            driver_profile: { id: [row.driver_id] },
          },
        },
        fields: {
          driver_profile: ["id", "work_status"],
          car: ["id", "brand", "model", "number", "year", "category", "status"],
          account: ["type", "currency", "balance"],
          current_status: ["status"],
          park: ["id"],
        },
        limit: 1,
      },
      {},
      AbortSignal.timeout(6000),
    );
    if (result?.driver_profiles?.length !== 1 || Number(result.total) > 1) {
      return stop("profile");
    }
    const item = result.driver_profiles[0];
    const plan = classify(k, p, row, d, item, now.getUTCFullYear());
    if (!plan.ok) return plan;
    return { ...plan, item: { ...item, accounts: [plan.account] } };
  };
  if (
    !Object.hasOwn(parks, k) || !p?.id || row.park_id !== p.id ||
    !row.driver_id || row.driver_id !== d.id ||
    d.park_id !== p.id || row.source !== "bot" || row.status !== "active"
  ) return stop("scope");
  let a;
  try {
    a = await read();
    if (!a.ok) return a;
    if (a.changed) {
      const second = await read();
      if (
        !second.ok || second.cls !== a.cls || second.car.id !== a.car.id ||
        second.car.year !== a.car.year ||
        vehicleKey(second.car) !== vehicleKey(a.car) ||
        token(second.car.number) !== token(a.car.number)
      ) return stop("unstable");
      a = second;
    }
  } catch {
    return stop("fleet");
  }
  try {
    const price = checkedPrice(k, a.cls, { [a.cls]: await prices(a.cls) });
    if (!price) return stop("price");
    if (a.first && !a.changed && price !== Number(row.price)) {
      return stop("baseline_price");
    }
    return { ...a, price };
  } catch {
    return stop("price");
  }
}

// The server compares the original lease, driver state, tariff and price under row locks.
/**
 * @typedef {{balance: number|string, type:string, currency:string}} Account
 * @typedef {{accounts:Account[], driver_profile:{id:string,work_status:string},current_status?:{status?:string}}} BillingItem
 * @typedef {{ok:true,reason:string,price:number,cls:string,car:{id:string},account:Account,keep:boolean,item:BillingItem}} Verified
 * @returns {Promise<Verified | {ok:false,reason:string}>}
 */
export async function reserveVehicle({ sb, lease, billingDay, ...args }) {
  const { p, row, d } = args;
  const decision = await inspectVehicle(args);
  if (!decision.ok && decision.reason === "scope") return decision;
  const car = decision.ok ? decision.car : null;
  const payload = {
    park: p.id,
    shift: row.id,
    driver: row.driver_id,
    day: billingDay,
    lease,
    count: row.charge_count,
    old_price: row.price,
    old_class: d.car_class ?? null,
    old_source: d.car_class_source ?? null,
    old_brand: d.car_brand ?? null,
    old_model: d.car_model ?? null,
    old_plate: d.car_number ?? null,
    flag: decision.flag ?? null,
    suggested: decision.catalogClass ?? null,
    old_vehicle: d.car_class_vehicle_id ?? null,
    reason: decision.reason,
    vehicle: car?.id ?? null,
    model: car?.model ?? null,
    brand: car?.brand ?? null,
    plate: car?.number ?? null,
    year: car?.year ?? null,
    cls: decision.cls ?? null,
    price: decision.price ?? null,
  };
  try {
    const { data, error } = await sb.rpc("quote_bound_vehicle", { q: payload });
    if (error || (decision.ok && data !== true)) {
      return stop("concurrent_change");
    }
    return decision;
  } catch {
    return stop("database");
  }
}
