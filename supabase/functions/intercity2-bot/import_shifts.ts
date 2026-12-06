/**
 * Импорт активных смен из Fleet («6 смена») в CRM `shifts`
 * без повторного списания дня 1 и без сброса started_at.
 */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  parseWorkRulePercent,
  resolveWorkRuleByPercent,
  SHIFT_ON_PARK_PERCENT,
  type Park,
} from "./park_add.ts";

export const MIN_SHIFT_DAYS = 6;
const TZ = "Europe/Moscow";
const LOOKBACK_DAYS = 14;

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
  started_at: string | null;
  min_end_at: string | null;
  price: number | null;
  charge_count: number | null;
  next_charge_at: string | null;
  bucket: ImportBucket;
  note?: string;
};

export type ImportResult = {
  ok: true;
  dry_run: boolean;
  rule_id: string;
  rule_name: string;
  on_shift: number;
  create: number;
  imported: number;
  skip_ok: number;
  needs_started_at: number;
  no_price: number;
  ambiguous: number;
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
    // аренда / перевод на карту — не старт смены, даже если сумма = цене класса
    if (/аренда|на карту|перевод от партн/i.test(text) && !/смен/i.test(text)) {
      return false;
    }
    if (/смен/i.test(text)) return true;
    if (/интерсити\s*2/i.test(text) && /день\s*\d/i.test(text)) return true;
    // диспетчерские ежедневные «Списание №211» по цене класса
    if (/списание\s*№?\s*\d+/i.test(text) && knownPrices.has(t.abs)) return true;
    if (knownPrices.has(t.abs) && /ручн/i.test(String(t.category_name || ""))) return true;
    return false;
  };

  const hits = debits.filter(isShiftLike);
  if (!hits.length) return null;

  // Берём самую раннюю в окне lookback; если есть непрерывная серия с одним amount —
  // старт = первая в серии, заканчивающейся на последней.
  const last = hits[hits.length - 1];
  let first = last;
  for (let i = hits.length - 2; i >= 0; i--) {
    const prev = hits[i];
    const gapMs = first.at.getTime() - prev.at.getTime();
    // разрыв > 36ч — другая серия
    if (gapMs > 36 * 3600_000) break;
    first = prev;
  }

  const priceFromTx = knownPrices.has(first.abs) ? first.abs : (knownPrices.has(last.abs) ? last.abs : first.abs);
  return {
    started_at: first.at,
    price: priceFromTx > 0 ? priceFromTx : null,
    note: `tx ${first.at.toISOString()} · ${priceFromTx} ₽`,
  };
}

async function loadClassPrices(sb: SupabaseClient): Promise<Map<string, number>> {
  const { data } = await sb.from("i2_shift_class_prices").select("car_class, price");
  const map = new Map<string, number>();
  for (const row of data || []) {
    const p = Number(row.price);
    if (row.car_class && p > 0) map.set(String(row.car_class), p);
  }
  return map;
}

async function loadDriverTxs(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
  fromIso: string,
): Promise<TxRow[]> {
  const { data } = await sb.from("transactions")
    .select("event_at, amount, description, category_name")
    .eq("park_id", parkId)
    .eq("driver_id", driverId)
    .gte("event_at", fromIso)
    .order("event_at", { ascending: true })
    .limit(500);
  return (data || []).map((t) => ({
    event_at: String(t.event_at),
    amount: Number(t.amount),
    description: t.description ?? null,
    category_name: t.category_name ?? null,
  }));
}

async function fetchFleetDriverTxs(
  fleetPost: (path: string, body: unknown) => Promise<any>,
  park: Park,
  driverId: string,
  fromIso: string,
  toIso: string,
): Promise<TxRow[]> {
  const rows: TxRow[] = [];
  let cursor = "";
  for (let page = 0; page < 5; page++) {
    const body: Record<string, unknown> = {
      query: {
        park: { id: park.fleet_park_id },
        driver_profile: { id: driverId },
        // часть парков принимает event_at на уровне transaction
      },
      limit: 200,
    };
    // Совместимый вариант API driver-profiles/transactions/list
    const resp = await fleetPost("/v2/parks/driver-profiles/transactions/list", {
      ...body,
      query: {
        park: {
          id: park.fleet_park_id,
          driver_profile: {
            id: driverId,
            transaction: {
              event_at: { from: fromIso, to: toIso },
            },
          },
        },
      },
      ...(cursor ? { cursor } : {}),
    });
    for (const t of resp.transactions ?? []) {
      rows.push({
        event_at: String(t.event_at),
        amount: Number(t.amount ?? 0),
        description: t.description ?? null,
        category_name: t.category_name ?? null,
      });
    }
    cursor = (resp.transactions?.length ?? 0) > 0 ? (resp.cursor ?? "") : "";
    if (!cursor) break;
  }
  return rows.sort((a, b) => Date.parse(a.event_at) - Date.parse(b.event_at));
}

export type ImportDeps = {
  sb: SupabaseClient;
  park: Park;
  helpers: MoscowHelpers;
  /** POST Fleet helper из index.ts */
  fleetPost: (p: Park, path: string, body: unknown) => Promise<any>;
  /** Цена по классу авто водителя (каталог); null если нет */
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
  const sampleLimit = deps.sampleLimit ?? 15;
  const now = new Date();
  const fromIso = new Date(now.getTime() - LOOKBACK_DAYS * 86400_000).toISOString();

  const rule = await resolveWorkRuleByPercent(park, SHIFT_ON_PARK_PERCENT, { preferShift: true });
  if (!/смена/i.test(rule.name)) {
    throw new Error(`Ожидали условие со «смена» на ${SHIFT_ON_PARK_PERCENT}%, получили «${rule.name}»`);
  }

  const classPrices = await loadClassPrices(sb);
  const knownPrices = new Set([...classPrices.values()].map(amountKey));

  // Кандидаты: на work_rule «6 смена», не fired
  const candidates: Array<{
    id: string;
    last_name: string | null;
    first_name: string | null;
    middle_name: string | null;
    phone: string | null;
    work_rule_id: string | null;
    park_percent: number | null;
  }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("drivers")
      .select("id, last_name, first_name, middle_name, phone, work_rule_id, park_percent, work_status, car, car_number")
      .eq("park_id", park.id)
      .eq("work_rule_id", rule.id)
      .neq("work_status", "fired")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    const page = data || [];
    for (const row of page) candidates.push(row as typeof candidates[number]);
    if (page.length < 1000) break;
  }

  // Активные/pending смены бота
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

  // TG привязки
  const tgByDriver = new Map<string, number>();
  {
    const ids = candidates.map((c) => c.id);
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      if (!chunk.length) break;
      const { data } = await sb.from("i2_telegram")
        .select("driver_id, telegram_id")
        .in("driver_id", chunk);
      for (const row of data || []) {
        tgByDriver.set(String(row.driver_id), Number(row.telegram_id));
      }
    }
  }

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
    const open = openShiftByDriver.get(d.id);
    if (open) {
      counts.skip_ok++;
      pushSample({
        driver_id: d.id,
        name,
        phone: d.phone,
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

    // Проводки: CRM, при пустоте — Fleet
    let txs = await loadDriverTxs(sb, park.id, d.id, fromIso);
    if (txs.length < 1) {
      try {
        txs = await fetchFleetDriverTxs(
          (path, body) => fleetPost(park, path, body),
          park,
          d.id,
          fromIso,
          now.toISOString(),
        );
      } catch (e) {
        console.error("fleet txs:", d.id, e);
      }
    }

    const inferred = inferStartedAtFromTransactions(txs, knownPrices);
    if (!inferred) {
      counts.needs_started_at++;
      pushSample({
        driver_id: d.id,
        name,
        phone: d.phone,
        started_at: null,
        min_end_at: null,
        price: null,
        charge_count: null,
        next_charge_at: null,
        bucket: "needs_started_at",
        note: "нет сменных проводок для started_at",
      });
      continue;
    }

    const classOffer = await resolveClassPrice(d.id);
    let price = inferred.price;
    let priceNote = inferred.note;
    if (!(price && price > 0) || !knownPrices.has(amountKey(price))) {
      if (classOffer.price && classOffer.price > 0) {
        price = classOffer.price;
        priceNote = `${inferred.note}; price=class ${classOffer.label}`;
      }
    } else if (classOffer.price && amountKey(classOffer.price) !== amountKey(price)) {
      // тариф из проводки диспетчера важнее класса
      priceNote = `${inferred.note}; class would be ${classOffer.price}`;
    }
    if (!(price && price > 0)) {
      counts.no_price++;
      pushSample({
        driver_id: d.id,
        name,
        phone: d.phone,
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
    const sample: ImportSample = {
      driver_id: d.id,
      name,
      phone: d.phone,
      started_at: inferred.started_at.toISOString(),
      min_end_at: billing.min_end_at,
      price,
      charge_count: billing.charge_count,
      next_charge_at: billing.next_charge_at,
      bucket: "create",
      note: priceNote,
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
      next_charge_at: billing.next_charge_at,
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

  return {
    ok: true,
    dry_run: dryRun,
    rule_id: rule.id,
    rule_name: rule.name,
    on_shift: candidates.length,
    create: counts.create,
    imported: counts.imported,
    skip_ok: counts.skip_ok,
    needs_started_at: counts.needs_started_at,
    no_price: counts.no_price,
    ambiguous: counts.ambiguous,
    samples,
  };
}

export function formatImportReport(r: ImportResult): string {
  const lines = [
    r.dry_run ? "📥 <b>Импорт смен (dry-run)</b>" : "📥 <b>Импорт смен — применено</b>",
    `Условие Fleet: <b>${r.rule_name}</b>`,
    `На смене в диспетчерской: <b>${r.on_shift}</b>`,
    `• create: <b>${r.create}</b>` + (r.dry_run ? "" : ` · imported: <b>${r.imported}</b>`),
    `• skip_ok (уже в боте): <b>${r.skip_ok}</b>`,
    `• needs_started_at: <b>${r.needs_started_at}</b>`,
    `• no_price: <b>${r.no_price}</b>`,
    `• ambiguous: <b>${r.ambiguous}</b>`,
  ];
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
        `• [${s.bucket}] ${s.name}` +
          (s.price != null ? ` · ${Math.round(s.price)} ₽` : "") +
          ` · с ${start}` +
          (s.min_end_at ? ` · до ${end}` : "") +
          (s.charge_count != null ? ` · ${s.charge_count}/6` : ""),
      );
    }
  }
  return lines.join("\n");
}

/** Реэкспорт для тестов/админки: правило 6% со «смена». */
export async function resolveShiftOnRule(park: Park) {
  return resolveWorkRuleByPercent(park, SHIFT_ON_PARK_PERCENT, { preferShift: true });
}

export { parseWorkRulePercent };
