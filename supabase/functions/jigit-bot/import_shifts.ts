/**
 * Импорт активных смен из Fleet (все условия со «смена»: 6%/8%/…) в CRM `shifts`
 * без повторного списания дня 1 и без сброса started_at.
 */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  listWorkRules,
  parseWorkRulePercent,
  type Park,
} from "./park_add.ts";

export const MIN_SHIFT_DAYS = 6;
const TZ = "Europe/Moscow";
/** Окно поиска стартовой проводки (диспетчерские ежедневные списания). */
const LOOKBACK_DAYS = 45;

export type ImportBucket =
  | "create"
  | "skip_ok"
  | "needs_started_at"
  | "no_price"
  | "not_on_shift"
  | "ambiguous";

export type ImportSample = {
  driver_id: string;
  name: string;
  phone: string | null;
  rule_name?: string | null;
  started_at: string | null;
  min_end_at: string | null;
  price: number | null;
  charge_count: number | null;
  next_charge_at: string | null;
  bucket: ImportBucket;
  note?: string;
};

export type RuleCount = {
  id: string;
  name: string;
  percent: number | null;
  fleet_total: number;
  fleet_working: number;
  fleet_not_working: number;
  fleet_fired: number;
  candidates: number;
};

export type ImportResult = {
  ok: true;
  dry_run: boolean;
  /** Все shift-правила (имя содержит «смена»). */
  rules: RuleCount[];
  rule_id: string;
  rule_name: string;
  on_shift: number;
  create: number;
  imported: number;
  skip_ok: number;
  needs_started_at: number;
  no_price: number;
  ambiguous: number;
  crm_upserted: number;
  samples: ImportSample[];
};

export type MoscowHelpers = {
  nextMoscowMidnight: (from?: Date) => Date;
  moscowDateKey: (d?: Date) => string;
};

export function shiftBillingFromStart(
  startedAt: Date,
  now: Date,
  helpers: MoscowHelpers,
): {
  charge_count: number;
  last_charged_at: string;
  next_charge_at: string | null;
  min_end_at: string;
} {
  let count = 1;
  let last = startedAt;
  let cursor = helpers.nextMoscowMidnight(startedAt);
  while (cursor.getTime() <= now.getTime() && count < MIN_SHIFT_DAYS) {
    count++;
    last = cursor;
    cursor = helpers.nextMoscowMidnight(cursor);
  }
  const next = count < MIN_SHIFT_DAYS
    ? helpers.nextMoscowMidnight(now).toISOString()
    : null;
  return {
    charge_count: count,
    last_charged_at: last.toISOString(),
    next_charge_at: next,
    min_end_at: new Date(startedAt.getTime() + MIN_SHIFT_DAYS * 86400_000).toISOString(),
  };
}

function fullName(d: {
  last_name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
}): string {
  return [d.last_name, d.first_name, d.middle_name].filter(Boolean).join(" ") || "Водитель";
}

function amountKey(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

type TxRow = {
  event_at: string;
  amount: number;
  description: string | null;
  category_name: string | null;
};

/** Старт смены: первая (самая ранняя) подходящая проводка в текущей «серии». */
export function inferStartedAtFromTransactions(
  txs: TxRow[],
  knownPrices: Set<number>,
): { started_at: Date; price: number | null; note: string } | null {
  const debits = txs
    .filter((t) => Number(t.amount) < 0)
    .map((t) => ({
      ...t,
      abs: amountKey(Math.abs(Number(t.amount))),
      at: new Date(t.event_at),
    }))
    .filter((t) => Number.isFinite(t.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  if (!debits.length) return null;

  const isShiftLike = (t: typeof debits[number]) => {
    const text = `${t.description || ""} ${t.category_name || ""}`;
    if (/аренда|на карту|перевод от партн/i.test(text) && !/смен/i.test(text)) {
      return false;
    }
    if (/смен/i.test(text)) return true;
    if (/маша\s*босс/i.test(text) && /день\s*\d/i.test(text)) return true;
    if (/списание\s*№?\s*\d+/i.test(text) && knownPrices.has(t.abs)) return true;
    if (knownPrices.has(t.abs) && /ручн/i.test(String(t.category_name || ""))) return true;
    return false;
  };

  const hits = debits.filter(isShiftLike);
  if (!hits.length) return null;

  const last = hits[hits.length - 1];
  let first = last;
  for (let i = hits.length - 2; i >= 0; i--) {
    const prev = hits[i];
    const gapMs = first.at.getTime() - prev.at.getTime();
    if (gapMs > 36 * 3600_000) break;
    first = prev;
  }

  const priceFromTx = knownPrices.has(first.abs)
    ? first.abs
    : (knownPrices.has(last.abs) ? last.abs : first.abs);
  return {
    started_at: first.at,
    price: priceFromTx > 0 ? priceFromTx : null,
    note: `tx ${first.at.toISOString()} · ${priceFromTx} ₽`,
  };
}

async function loadClassPrices(sb: SupabaseClient): Promise<Map<string, number>> {
  const { data } = await sb.from("jigit_shift_class_prices").select("car_class, price");
  const map = new Map<string, number>();
  for (const row of data || []) {
    const p = Number(row.price);
    if (row.car_class && p > 0) map.set(String(row.car_class), p);
  }
  return map;
}

/** Все условия работы, в названии которых есть «смена» (6 смена, 8 смена, …). */
export async function listShiftWorkRules(park: Park): Promise<Array<{
  id: string;
  name: string;
  percent: number | null;
}>> {
  const rules = await listWorkRules(park);
  return rules
    .filter((r) => r.id && /смена/i.test(String(r.name || "")))
    .map((r) => ({
      id: String(r.id),
      name: String(r.name || ""),
      percent: parseWorkRulePercent(String(r.name || "")),
    }))
    .sort((a, b) => (a.percent ?? 99) - (b.percent ?? 99));
}

export type ShiftRosterDriver = {
  id: string;
  last_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  phone: string | null;
  work_status: string | null;
  rule_name: string;
};

/**
 * Водители с подключённой сменой: work rule со словом «смена»,
 * work_status working/not_working. Не путать со статусом «на линии».
 * Фильтр Fleet по work_rule_id, без выгрузки всего парка.
 */
/** Счётчик экрана «Водители»: все на work rule «смена», без выгрузки профилей. */
export async function countFleetShiftRoster(
  fleetPost: (p: Park, path: string, body: unknown) => Promise<any>,
  park: Park,
): Promise<{ total: number; summary: string }> {
  const rules = await listShiftWorkRules(park);
  const parts: string[] = [];
  let total = 0;
  for (const rule of rules) {
    const resp = await fleetPost(park, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: park.fleet_park_id,
          driver_profile: {
            work_rule_id: [rule.id],
            work_status: ["working", "not_working"],
          },
        },
      },
      fields: { driver_profile: ["id"] },
      limit: 1,
    });
    const n = Number(resp.total ?? 0);
    total += n;
    if (n > 0) parts.push(`${rule.name}: ${n}`);
  }
  return {
    total,
    summary: parts.length ? parts.join(" · ") : "нет водителей на условиях «смена»",
  };
}

export async function loadFleetShiftRoster(
  fleetPost: (p: Park, path: string, body: unknown) => Promise<any>,
  park: Park,
): Promise<{ summary: string; drivers: ShiftRosterDriver[] }> {
  const rules = await listShiftWorkRules(park);
  const drivers: ShiftRosterDriver[] = [];
  const parts: string[] = [];
  for (const rule of rules) {
    let offset = 0;
    let total = 0;
    while (true) {
      const resp = await fleetPost(park, "/v1/parks/driver-profiles/list", {
        query: {
          park: {
            id: park.fleet_park_id,
            driver_profile: {
              work_rule_id: [rule.id],
              work_status: ["working", "not_working"],
            },
          },
        },
        fields: {
          driver_profile: [
            "id", "first_name", "last_name", "middle_name", "phones",
            "work_status", "work_rule_id",
          ],
        },
        limit: 1000,
        offset,
      });
      const page = resp.driver_profiles ?? [];
      total = Number(resp.total ?? total);
      for (const item of page) {
        const dp = item.driver_profile ?? {};
        if (!dp.id) continue;
        drivers.push({
          id: String(dp.id),
          last_name: dp.last_name ?? null,
          first_name: dp.first_name ?? null,
          middle_name: dp.middle_name ?? null,
          phone: dp.phones?.[0] ?? null,
          work_status: dp.work_status ?? null,
          rule_name: rule.name,
        });
      }
      offset += page.length;
      if (!page.length || offset >= (resp.total ?? 0)) break;
    }
    parts.push(`${rule.name}: ${total}`);
  }
  drivers.sort((a, b) => {
    const byRule = a.rule_name.localeCompare(b.rule_name, "ru");
    if (byRule) return byRule;
    const na = [a.last_name, a.first_name, a.middle_name].filter(Boolean).join(" ");
    const nb = [b.last_name, b.first_name, b.middle_name].filter(Boolean).join(" ");
    return na.localeCompare(nb, "ru");
  });
  return {
    summary: parts.length ? parts.join(" · ") : "в парке нет условий со словом «смена»",
    drivers,
  };
}

type FleetShiftDriver = {
  id: string;
  last_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  phone: string | null;
  work_status: string | null;
  work_rule_id: string;
};

async function fetchFleetShiftDrivers(
  fleetPost: (p: Park, path: string, body: unknown) => Promise<any>,
  park: Park,
  shiftRuleIds: Set<string>,
): Promise<FleetShiftDriver[]> {
  const out: FleetShiftDriver[] = [];
  let offset = 0;
  while (true) {
    const resp = await fleetPost(park, "/v1/parks/driver-profiles/list", {
      query: { park: { id: park.fleet_park_id } },
      fields: {
        driver_profile: [
          "id", "first_name", "last_name", "middle_name", "phones",
          "work_status", "work_rule_id",
        ],
      },
      limit: 1000,
      offset,
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page) {
      const dp = item.driver_profile ?? {};
      if (!dp.id) continue;
      const rid = dp.work_rule_id ? String(dp.work_rule_id) : "";
      if (!shiftRuleIds.has(rid)) continue;
      // Берём всех со сменой: working / not_working / fired — «есть смена» = work_rule.
      out.push({
        id: String(dp.id),
        last_name: dp.last_name ?? null,
        first_name: dp.first_name ?? null,
        middle_name: dp.middle_name ?? null,
        phone: dp.phones?.[0] ?? null,
        work_status: dp.work_status ?? null,
        work_rule_id: rid,
      });
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  return out;
}

/** Подтянуть в CRM только shift-водителей (без car_* колонок). */
async function upsertShiftDriversToCrm(
  sb: SupabaseClient,
  park: Park,
  fleetDrivers: FleetShiftDriver[],
  percentByRule: Map<string, number | null>,
): Promise<number> {
  let upserted = 0;
  const existing = new Set<string>();
  const ids = fleetDrivers.map((d) => d.id);
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const { data } = await sb.from("drivers").select("id").in("id", chunk);
    for (const row of data || []) existing.add(String(row.id));
  }

  for (const d of fleetDrivers) {
    const patch = {
      work_rule_id: d.work_rule_id,
      park_percent: percentByRule.get(d.work_rule_id) ?? null,
      work_status: d.work_status,
      last_name: d.last_name,
      first_name: d.first_name,
      middle_name: d.middle_name,
      phone: d.phone,
      updated_at: new Date().toISOString(),
    };
    if (existing.has(d.id)) {
      const { error } = await sb.from("drivers").update(patch).eq("id", d.id);
      if (error) throw new Error(`drivers update ${d.id}: ${error.message}`);
    } else {
      const { error } = await sb.from("drivers").insert({
        id: d.id,
        park_id: park.id,
        balance: 0,
        ...patch,
      });
      if (error) throw new Error(`drivers insert ${d.id}: ${error.message}`);
      upserted++;
    }
  }
  return upserted;
}

async function loadTxsBatched(
  sb: SupabaseClient,
  parkId: string,
  driverIds: string[],
  fromIso: string,
  knownPrices: Set<number>,
): Promise<Map<string, TxRow[]>> {
  const map = new Map<string, TxRow[]>();
  for (const id of driverIds) map.set(id, []);
  // Только релевантные суммы смен (отрицательные) — иначе statement timeout на всём парке.
  const debitAmounts = [...knownPrices].map((p) => -Math.abs(p));
  if (!debitAmounts.length) return map;
  for (let i = 0; i < driverIds.length; i += 25) {
    const chunk = driverIds.slice(i, i + 25);
    const { data, error } = await sb.from("transactions")
      .select("driver_id, event_at, amount, description, category_name")
      .eq("park_id", parkId)
      .in("driver_id", chunk)
      .in("amount", debitAmounts)
      .gte("event_at", fromIso)
      .order("event_at", { ascending: true })
      .limit(3000);
    if (error) throw new Error(`transactions: ${error.message}`);
    for (const t of data || []) {
      const id = String(t.driver_id || "");
      if (!map.has(id)) continue;
      map.get(id)!.push({
        event_at: String(t.event_at),
        amount: Number(t.amount),
        description: t.description ?? null,
        category_name: t.category_name ?? null,
      });
    }
  }
  return map;
}

export type ImportDeps = {
  sb: SupabaseClient;
  park: Park;
  helpers: MoscowHelpers;
  fleetPost: (p: Park, path: string, body: unknown) => Promise<any>;
  resolveClassPrice: (driverId: string) => Promise<{
    price: number | null;
    carClass: string | null;
    label: string;
  }>;
  dryRun: boolean;
  sampleLimit?: number;
};

export async function importActiveFleetShifts(deps: ImportDeps): Promise<ImportResult> {
  const { sb, park, helpers, fleetPost, resolveClassPrice, dryRun } = deps;
  const sampleLimit = deps.sampleLimit ?? 20;
  const now = new Date();
  const fromIso = new Date(now.getTime() - LOOKBACK_DAYS * 86400_000).toISOString();

  const shiftRules = await listShiftWorkRules(park);
  if (!shiftRules.length) {
    throw new Error("В парке нет условий работы со словом «смена»");
  }
  const shiftRuleIds = new Set(shiftRules.map((r) => r.id));
  const percentByRule = new Map(shiftRules.map((r) => [r.id, r.percent] as const));
  const ruleNameById = new Map(shiftRules.map((r) => [r.id, r.name] as const));

  const fleetDrivers = await fetchFleetShiftDrivers(fleetPost, park, shiftRuleIds);
  const fleetStats = new Map<string, { total: number; working: number; not_working: number; fired: number }>();
  for (const r of shiftRules) {
    fleetStats.set(r.id, { total: 0, working: 0, not_working: 0, fired: 0 });
  }
  for (const d of fleetDrivers) {
    const st = fleetStats.get(d.work_rule_id) || {
      total: 0, working: 0, not_working: 0, fired: 0,
    };
    st.total++;
    const ws = String(d.work_status || "");
    if (ws === "fired") st.fired++;
    else if (ws === "not_working") st.not_working++;
    else st.working++;
    fleetStats.set(d.work_rule_id, st);
  }

  // Всегда синкаем CRM по live Fleet shift-водителям (без car_*)
  const crmUpserted = await upsertShiftDriversToCrm(sb, park, fleetDrivers, percentByRule);

  const classPrices = await loadClassPrices(sb);
  const knownPrices = new Set([...classPrices.values()].map(amountKey));

  // Кандидаты = live Fleet на любом shift-правиле, любой work_status (вкл. fired / not_working)
  const candidates = fleetDrivers.map((d) => ({
    id: d.id,
    last_name: d.last_name,
    first_name: d.first_name,
    middle_name: d.middle_name,
    phone: d.phone,
    work_status: d.work_status,
    work_rule_id: d.work_rule_id,
    park_percent: percentByRule.get(d.work_rule_id) ?? null,
  }));

  const candidateCountByRule = new Map<string, number>();
  for (const r of shiftRules) candidateCountByRule.set(r.id, 0);
  for (const d of candidates) {
    candidateCountByRule.set(d.work_rule_id, (candidateCountByRule.get(d.work_rule_id) || 0) + 1);
  }

  const openShiftByDriver = new Map<string, { id: string; started_at: string; price: number }>();
  {
    const { data, error } = await sb.from("shifts")
      .select("id, driver_id, started_at, price, status")
      .eq("park_id", park.id)
      .in("status", ["active", "pending"]);
    if (error) throw new Error(error.message);
    for (const row of data || []) {
      openShiftByDriver.set(String(row.driver_id), {
        id: String(row.id),
        started_at: String(row.started_at),
        price: Number(row.price),
      });
    }
  }

  const tgByDriver = new Map<string, number>();
  {
    const ids = candidates.map((c) => c.id);
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      if (!chunk.length) break;
      const { data } = await sb.from("jigit_telegram")
        .select("driver_id, telegram_id")
        .in("driver_id", chunk);
      for (const row of data || []) {
        tgByDriver.set(String(row.driver_id), Number(row.telegram_id));
      }
    }
  }

  const txsByDriver = await loadTxsBatched(
    sb,
    park.id,
    candidates.map((c) => c.id),
    fromIso,
    knownPrices,
  );

  const counts = {
    create: 0,
    imported: 0,
    skip_ok: 0,
    needs_started_at: 0,
    no_price: 0,
    ambiguous: 0,
  };
  const samples: ImportSample[] = [];
  const pushSample = (s: ImportSample) => {
    if (samples.length < sampleLimit) samples.push(s);
  };

  for (const d of candidates) {
    const name = fullName(d);
    const ruleName = ruleNameById.get(d.work_rule_id || "") || null;
    const open = openShiftByDriver.get(d.id);
    if (open) {
      counts.skip_ok++;
      pushSample({
        driver_id: d.id,
        name,
        phone: d.phone,
        rule_name: ruleName,
        started_at: open.started_at,
        min_end_at: null,
        price: open.price,
        charge_count: null,
        next_charge_at: null,
        bucket: "skip_ok",
        note: "уже active/pending в боте",
      });
      continue;
    }

    const txs = txsByDriver.get(d.id) || [];
    let inferred = inferStartedAtFromTransactions(txs, knownPrices);
    // Фоллбек: на условии «смена» без явных сменных проводок — старт = сейчас,
    // чтобы всё равно завести CRM-смену (Алексей: перевести всех, у кого есть смена).
    if (!inferred) {
      const classOffer = await resolveClassPrice(d.id);
      const fbPrice = classOffer.price && classOffer.price > 0
        ? classOffer.price
        : ([...knownPrices][0] || null);
      if (fbPrice && fbPrice > 0) {
        inferred = {
          started_at: now,
          price: fbPrice,
          note: `fallback_now · work_status=${d.work_status || "?"} · no shift txs`,
        };
      } else {
        counts.needs_started_at++;
        pushSample({
          driver_id: d.id,
          name,
          phone: d.phone,
          rule_name: ruleName,
          started_at: null,
          min_end_at: null,
          price: null,
          charge_count: null,
          next_charge_at: null,
          bucket: "needs_started_at",
          note: `нет проводок и цены · work_status=${d.work_status || "?"}`,
        });
        continue;
      }
    }

    let price = inferred.price;
    let priceNote = `${inferred.note}; rule=${ruleName}`;
    const needClass = !(price && price > 0 && knownPrices.has(amountKey(price)));
    if (needClass) {
      const classOffer = await resolveClassPrice(d.id);
      if (classOffer.price && classOffer.price > 0) {
        price = classOffer.price;
        priceNote = `${priceNote}; price=class ${classOffer.label}`;
      }
    }
    if (!(price && price > 0)) {
      counts.no_price++;
      pushSample({
        driver_id: d.id,
        name,
        phone: d.phone,
        rule_name: ruleName,
        started_at: inferred.started_at.toISOString(),
        min_end_at: null,
        price: null,
        charge_count: null,
        next_charge_at: null,
        bucket: "no_price",
        note: priceNote,
      });
      continue;
    }

    const billing = shiftBillingFromStart(inferred.started_at, now, helpers);
    // Импорт/диспетчер: кабинет видит дни/min_end, но cron бота НЕ ставит в очередь.
    // source=bot + next_charge_at — только после «Включить смену» в Telegram.
    const sample: ImportSample = {
      driver_id: d.id,
      name,
      phone: d.phone,
      rule_name: ruleName,
      started_at: inferred.started_at.toISOString(),
      min_end_at: billing.min_end_at,
      price,
      charge_count: billing.charge_count,
      next_charge_at: null,
      bucket: "create",
      note: `${priceNote}; source=import (dispatcher; no bot midnight bill)`,
    };
    counts.create++;
    pushSample(sample);

    if (dryRun) continue;

    const { data: inserted, error } = await sb.from("shifts").insert({
      driver_id: d.id,
      park_id: park.id,
      price,
      status: "active",
      started_at: inferred.started_at.toISOString(),
      min_end_at: billing.min_end_at,
      charge_count: billing.charge_count,
      last_charged_at: billing.last_charged_at,
      next_charge_at: null,
      source: "import",
      telegram_id: tgByDriver.get(d.id) ?? null,
      ended_reason: null,
      error: null,
    }).select("id").maybeSingle();

    if (error || !inserted) {
      const msg = String(error?.message || "insert failed");
      if (/shifts_one_open|duplicate key|unique/i.test(msg)) {
        counts.create--;
        counts.skip_ok++;
        sample.bucket = "skip_ok";
        sample.note = `race/skip: ${msg.slice(0, 120)}`;
      } else {
        counts.create--;
        counts.ambiguous++;
        sample.bucket = "ambiguous";
        sample.note = msg.slice(0, 180);
      }
      continue;
    }
    counts.imported++;
  }

  const rulesOut: RuleCount[] = shiftRules.map((r) => {
    const st = fleetStats.get(r.id) || { total: 0, working: 0, not_working: 0, fired: 0 };
    return {
      id: r.id,
      name: r.name,
      percent: r.percent,
      fleet_total: st.total,
      fleet_working: st.working,
      fleet_not_working: st.not_working,
      fleet_fired: st.fired,
      candidates: candidateCountByRule.get(r.id) || 0,
    };
  });

  return {
    ok: true,
    dry_run: dryRun,
    rules: rulesOut,
    rule_id: shiftRules.map((r) => r.id).join(","),
    rule_name: shiftRules.map((r) => r.name).join(" + "),
    on_shift: candidates.length,
    create: counts.create,
    imported: counts.imported,
    skip_ok: counts.skip_ok,
    needs_started_at: counts.needs_started_at,
    no_price: counts.no_price,
    ambiguous: counts.ambiguous,
    crm_upserted: crmUpserted,
    samples,
  };
}

export function formatImportReport(r: ImportResult): string {
  const lines = [
    r.dry_run ? "📥 <b>Импорт смен (dry-run)</b>" : "📥 <b>Импорт смен — применено</b>",
    `Условия Fleet: <b>${r.rule_name}</b>`,
  ];
  for (const rule of r.rules || []) {
    lines.push(
      `· ${rule.name}: Fleet <b>${rule.fleet_total}</b>` +
        ` (раб. ${rule.fleet_working}` +
        (rule.fleet_not_working ? ` · не раб. ${rule.fleet_not_working}` : "") +
        (rule.fleet_fired ? ` · увол. ${rule.fleet_fired}` : "") +
        ")",
    );
  }
  lines.push(
    `На смене итого: <b>${r.on_shift}</b>` +
      (r.crm_upserted ? ` · новых в CRM: ${r.crm_upserted}` : ""),
    `• create: <b>${r.create}</b>` + (r.dry_run ? "" : ` · imported: <b>${r.imported}</b>`),
    `• skip_ok (уже в боте): <b>${r.skip_ok}</b>`,
    `• needs_started_at: <b>${r.needs_started_at}</b>`,
    `• no_price: <b>${r.no_price}</b>`,
    `• ambiguous: <b>${r.ambiguous}</b>`,
  );
  if (r.samples.length) {
    lines.push("", "Примеры:");
    for (const s of r.samples.slice(0, 12)) {
      const start = s.started_at
        ? new Intl.DateTimeFormat("ru-RU", {
          timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
        }).format(new Date(s.started_at)).replace(",", "")
        : "—";
      const end = s.min_end_at
        ? new Intl.DateTimeFormat("ru-RU", {
          timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
        }).format(new Date(s.min_end_at)).replace(",", "")
        : "—";
      lines.push(
        `• [${s.bucket}] ${s.rule_name ? s.rule_name + " · " : ""}${s.name}` +
          (s.price != null ? ` · ${Math.round(s.price)} ₽` : "") +
          ` · с ${start}` +
          (s.min_end_at ? ` · до ${end}` : "") +
          (s.charge_count != null ? ` · ${s.charge_count} дн.` : ""),
      );
    }
  }
  return lines.join("\n");
}

export { parseWorkRulePercent };
