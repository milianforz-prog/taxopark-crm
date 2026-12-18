/** Кабинет сотрудника в боте «Джигит» (без веб-CRM). */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Keep in sync with car_catalog.COMFORT_PLUS_MIN_YEAR_NON_MERCEDES (avoid circular import). */
const COMFORT_PLUS_MIN_YEAR_NON_MERCEDES = 2022;

export type Staff = {
  id: string;
  telegram_id: number | null;
  phone: string | null;
  phone_key: string | null;
  role: "owner" | "manager";
  active: boolean;
  note: string | null;
  referral_code?: string | null;
  bonus_balance?: number | null;
};

export type Btn = { text: string; callback_data: string };

const PAGE = 8;
const TZ = "Europe/Moscow";
/**
 * «На линии» в диспетчерской Яндекс = current_status online.
 * Не путать с work_status=working (весь штат парка).
 * Fleet больше не отдаёт in_order: на заказе это in_order_free / in_order_busy.
 */
export const FLEET_ONLINE = ["free", "busy", "in_order", "in_order_free", "in_order_busy"] as const;
/** Статусы, которые принимает фильтр driver-profiles/list. `in_order` API уже не парсит. */
export const FLEET_LIVE_STATUS = ["free", "busy", "in_order_free", "in_order_busy"] as const;
export type FleetOnlineStatus = (typeof FLEET_ONLINE)[number];

export type OnlineDriverRow = {
  id: string;
  last_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  phone: string | null;
  current_status: string | null;
  balance?: number | null;
  car?: string | null;
  car_number?: string | null;
};

export type OnlineLiveMeta = {
  rows: OnlineDriverRow[];
  byStatus: Record<FleetOnlineStatus, number>;
  fetchedAt: string;
  source: "fleet" | "crm";
  /** Сколько профилей просмотрено в Fleet (для подписи). */
  scanned?: number;
};

const ONLINE_RANK: Record<string, number> = {
  in_order: 0, in_order_busy: 0, in_order_free: 1, busy: 2, free: 3,
};

export function isFleetOnline(status: string | null | undefined): status is FleetOnlineStatus {
  return !!status && (FLEET_ONLINE as readonly string[]).includes(status);
}

export function summarizeOnline(rows: OnlineDriverRow[]): Record<FleetOnlineStatus, number> {
  const by: Record<FleetOnlineStatus, number> = {
    free: 0, busy: 0, in_order: 0, in_order_free: 0, in_order_busy: 0,
  };
  for (const row of rows) {
    if (isFleetOnline(row.current_status)) by[row.current_status] += 1;
  }
  return by;
}

/** На заказе: старый in_order и актуальные in_order_free / in_order_busy. */
export function onlineOnOrder(by: Record<FleetOnlineStatus, number>): number {
  return (by.in_order || 0) + (by.in_order_free || 0) + (by.in_order_busy || 0);
}

export function sortOnlineDrivers(rows: OnlineDriverRow[]): OnlineDriverRow[] {
  return [...rows].sort((a, b) => {
    const ra = ONLINE_RANK[a.current_status || ""] ?? 9;
    const rb = ONLINE_RANK[b.current_status || ""] ?? 9;
    if (ra !== rb) return ra - rb;
    const na = [a.last_name, a.first_name, a.middle_name].filter(Boolean).join(" ");
    const nb = [b.last_name, b.first_name, b.middle_name].filter(Boolean).join(" ");
    return na.localeCompare(nb, "ru");
  });
}

export const BTN_ADMIN = "🛠 Админ";
export const BTN_DRIVER = "👤 Кабинет водителя";
export const BTN_STAFF_HOME = "📋 Очереди";
export const BTN_STAFF_TEAM = "👥 Сотрудники";
export const BTN_LOGOUT = "🚪 Выйти";

export const STAFF_KB = {
  keyboard: [
    [{ text: BTN_STAFF_HOME }, { text: BTN_STAFF_TEAM }],
    [{ text: BTN_LOGOUT }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

export const STAFF_AND_DRIVER_KB = {
  keyboard: [
    [{ text: BTN_DRIVER }, { text: BTN_ADMIN }],
    [{ text: BTN_STAFF_HOME }, { text: BTN_STAFF_TEAM }],
    [{ text: BTN_LOGOUT }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const btn = (text: string, data: string): Btn => ({ text, callback_data: data });
const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso)).replace(",", "");
const phoneKey = (phone: string | null | undefined) => {
  const d = String(phone || "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
};
const shortId = (id: string) => id.replace(/-/g, "").slice(0, 10);

export function staffKeyboard(alsoDriver: boolean) {
  return alsoDriver ? STAFF_AND_DRIVER_KB : STAFF_KB;
}

export async function loadStaff(
  sb: SupabaseClient,
  telegramId: number,
  phone?: string | null,
): Promise<Staff | null> {
  const { data, error } = await sb.rpc("jigit_bot_staff", {
    p_telegram_id: telegramId,
    p_phone: phone || null,
  });
  if (error) {
    console.error("jigit_bot_staff:", error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row ? (row as Staff) : null;
}

type Counts = {
  contracts_issued: number;
  contracts_requested: number;
  vpn_disabled: number;
  vpn_active: number;
  shifts_active: number;
  apps_pending: number;
  drivers_total: number;
  drivers_active: number;
  drivers_fired: number;
  drivers_working: number;
  tg_linked: number;
  /** Привязки jigit_telegram с path=new (регистрация «Новый водитель»). */
  regs_new: number;
  /** Привязки jigit_telegram с path=existing («Уже работаю»). */
  regs_existing: number;
  /** Сообщения driver↔staff за 48ч. */
  messages_recent: number;
  /** Ожидают ✅/❌ сотрудника. */
  approvals_pending: number;
};

/** Count park drivers among given ids (no FK embed — jigit_* не ссылаются на drivers в схеме). */
async function countParkDriverIds(
  sb: SupabaseClient,
  parkId: string,
  driverIds: string[],
): Promise<number> {
  if (!driverIds.length) return 0;
  let total = 0;
  for (let i = 0; i < driverIds.length; i += 200) {
    const chunk = driverIds.slice(i, i + 200);
    const { count, error } = await sb.from("drivers")
      .select("id", { count: "exact", head: true })
      .eq("park_id", parkId)
      .in("id", chunk);
    if (error) {
      console.error("countParkDriverIds:", error.message);
      continue;
    }
    total += count ?? 0;
  }
  return total;
}

async function counts(sb: SupabaseClient, parkId: string): Promise<Counts> {
  const sinceMsg = new Date(Date.now() - 48 * 3600_000).toISOString();
  const [
    issued, requested, vpnOff, shifts, apps,
    driversTotal, driversActive, driversFired, driversOnline,
    vpnActiveRows, tgRows, regNewRows, regExistingRows, messagesRecent, approvalsPending,
  ] = await Promise.all([
    sb.from("jigit_contracts").select("id", { count: "exact", head: true }).eq("status", "issued"),
    sb.from("jigit_contracts").select("id", { count: "exact", head: true }).eq("status", "requested"),
    sb.from("jigit_vpn").select("id", { count: "exact", head: true }).eq("status", "disabled"),
    sb.from("shifts").select("id", { count: "exact", head: true }).eq("park_id", parkId).eq("status", "active"),
    sb.from("jigit_park_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("drivers").select("id", { count: "exact", head: true }).eq("park_id", parkId),
    sb.from("drivers").select("id", { count: "exact", head: true }).eq("park_id", parkId).neq("work_status", "fired"),
    sb.from("drivers").select("id", { count: "exact", head: true }).eq("park_id", parkId).eq("work_status", "fired"),
    sb.from("drivers").select("id", { count: "exact", head: true }).eq("park_id", parkId)
      .in("current_status", [...FLEET_ONLINE]),
    sb.from("jigit_vpn").select("driver_id").eq("status", "active"),
    sb.from("jigit_telegram").select("driver_id"),
    sb.from("jigit_telegram").select("driver_id").eq("path", "new"),
    sb.from("jigit_telegram").select("driver_id").eq("path", "existing"),
    sb.from("jigit_messages").select("id", { count: "exact", head: true }).gte("created_at", sinceMsg),
    sb.from("jigit_staff_approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);

  const vpnIds = [...new Set((vpnActiveRows.data || []).map((r) => String(r.driver_id)).filter(Boolean))];
  const tgIds = [...new Set((tgRows.data || []).map((r) => String(r.driver_id)).filter(Boolean))];
  const regNewIds = [...new Set((regNewRows.data || []).map((r) => String(r.driver_id)).filter(Boolean))];
  const regExistingIds = [...new Set((regExistingRows.data || []).map((r) => String(r.driver_id)).filter(Boolean))];
  const [vpn_active, tg_linked, regs_new, regs_existing] = await Promise.all([
    countParkDriverIds(sb, parkId, vpnIds),
    countParkDriverIds(sb, parkId, tgIds),
    countParkDriverIds(sb, parkId, regNewIds),
    countParkDriverIds(sb, parkId, regExistingIds),
  ]);

  return {
    contracts_issued: issued.count ?? 0,
    contracts_requested: requested.count ?? 0,
    vpn_disabled: vpnOff.count ?? 0,
    vpn_active,
    shifts_active: shifts.count ?? 0,
    apps_pending: apps.count ?? 0,
    drivers_total: driversTotal.count ?? 0,
    drivers_active: driversActive.count ?? 0,
    drivers_fired: driversFired.count ?? 0,
    drivers_working: driversOnline.count ?? 0, // free/busy/in_order_*
    tg_linked,
    regs_new,
    regs_existing,
    messages_recent: messagesRecent.count ?? 0,
    approvals_pending: approvalsPending.count ?? 0,
  };
}

export const EMP_LABEL: Record<string, string> = {
  park_employee: "штатный",
  selfemployed: "самозанятый",
  individual_entrepreneur: "ИП",
};

export const CAR_CLASSES = [
  "econom", "minivan", "comfort", "comfort_plus", "business", "premier", "ultima",
] as const;
export type CarClass = (typeof CAR_CLASSES)[number];
export const CAR_CLASS_LABEL: Record<CarClass, string> = {
  econom: "Эконом",
  minivan: "Минивен",
  comfort: "Комфорт",
  comfort_plus: "Комфорт+",
  business: "Бизнес",
  premier: "Премьер",
  ultima: "Ультима",
};

/** Админка: класс только из catalog; fleet/business в CRM не показываем. */
export function formatDriverCatalogClass(data: {
  car_class?: string | null;
  car_class_source?: string | null;
  car_brand?: string | null;
  car_model?: string | null;
  car?: string | null;
}): string {
  const cls = data.car_class;
  const src = data.car_class_source;
  if (cls && CAR_CLASSES.includes(cls as CarClass) && src === "catalog") {
    return `Класс/тариф: <b>${CAR_CLASS_LABEL[cls as CarClass]}</b>`;
  }
  const name = [data.car_brand, data.car_model].filter(Boolean).join(" ") || data.car || "";
  if (name || src === "fleet" || cls) {
    return name
      ? `Класс/тариф: по каталогу после синка/кабинета (${esc(String(name))})`
      : "Класс/тариф: по каталогу после синка/кабинета";
  }
  return "Класс/тариф: не определён";
}

/** Проценты условий работы для фильтра разового списания. */
export const PARK_PERCENTS = [3, 4, 6, 8] as const;
export type ParkPercent = (typeof PARK_PERCENTS)[number];
/** Staff/driver work-rule quick picks on driver card (3% off / 6% СПб / 8% Москва). */
export const STAFF_WORK_RULE_PERCENTS = [3, 6, 8] as const;
export type StaffWorkRulePercent = (typeof STAFF_WORK_RULE_PERCENTS)[number];
/** Continuous billing: driver cannot self-disable before this many paid days. */
export const SHIFT_MIN_PAID_DAYS = 6;

/** Supabase/PostgREST отдаёт максимум 1000 строк за запрос — листаем range. */
export const SB_ROW_PAGE = 1000;

export const CITY_LABEL: Record<"spb" | "msk" | "other", string> = {
  spb: "Санкт-Петербург",
  msk: "Москва",
  other: "Другой город → СПб",
};

/**
 * Страница списка водителей выбранного % для разового списания.
 * Полный список — через ⬅️/➡️ (Telegram ≤4096 символов / PAGE кнопок).
 */
export async function staffBulkDriversPage(
  sb: SupabaseClient,
  parkId: string,
  parkPercent: number,
  page: number,
): Promise<[string, Btn[][]]> {
  const safePage = Math.max(0, Math.floor(page) || 0);
  const from = safePage * PAGE;
  const { data, count, error } = await sb.from("drivers")
    .select("id, last_name, first_name, middle_name, phone, balance, work_status", { count: "exact" })
    .eq("park_id", parkId)
    .eq("park_percent", parkPercent)
    .neq("work_status", "fired")
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .range(from, from + PAGE - 1);
  if (error) throw new Error(error.message);
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE) || 1);
  const lines = [
    `💸 <b>Разовое списание · ${parkPercent}%</b>`,
    `Водители (не уволены): <b>${total}</b> · стр. <b>${safePage + 1}/${totalPages}</b>`,
    "",
  ];
  const kb: Btn[][] = [];
  if (!data?.length) {
    lines.push("Никого с таким % в CRM. Сначала «🔄 Синк водителей».");
  } else {
    for (const row of data) {
      const name = [row.last_name, row.first_name, row.middle_name].filter(Boolean).join(" ") || "без имени";
      lines.push(
        `• ${esc(name)} · ${esc(row.phone || "—")} · ${Number(row.balance).toFixed(0)} ₽`,
      );
    }
  }
  const nav: Btn[] = [];
  if (safePage > 0) nav.push(btn("⬅️", `SBL|${parkPercent}|${safePage - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SBL|${parkPercent}|${safePage + 1}`));
  if (nav.length) kb.push(nav);
  if (total > 0) {
    kb.push([btn(`💸 Ввести сумму · ${total} чел.`, `SBA|${parkPercent}`)]);
  }
  kb.push([btn("⬅️ К %", "SB"), staffSectionBack("f")]);
  return [lines.join("\n"), kb];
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

/** Секции компактного админ-меню. */
export type StaffSection = "q" | "d" | "f" | "s" | "t";

export const STAFF_SECTION_LABEL: Record<StaffSection, string> = {
  q: "Очереди",
  d: "Водители",
  f: "Финансы",
  s: "Синк",
  t: "Команда",
};

export function staffSectionBack(section: StaffSection): Btn {
  return btn(`⬅️ ${STAFF_SECTION_LABEL[section]}`, `SM|${section}`);
}

function queueAttention(c: Counts): number {
  return c.apps_pending + c.contracts_issued + c.contracts_requested + c.vpn_disabled +
    c.approvals_pending;
}

/** Ключевые цифры шапки: роль + 3–4 метрики; нулевые очереди скрыты. */
function homeHeaderStats(c: Counts, staff: Staff, fleetShifts?: number | null): string[] {
  const role = staff.role === "owner" ? "владелец" : "менеджер";
  const shiftCount = fleetShifts != null ? fleetShifts : c.shifts_active;
  const keys: string[] = [
    `🟢 <b>${c.drivers_working}</b>`,
    `🚕 <b>${c.drivers_total}</b>`,
  ];
  const queueKeys: Array<[number, string]> = [
    [c.apps_pending, `🆕 <b>${c.apps_pending}</b>`],
    [c.contracts_issued, `📄 <b>${c.contracts_issued}</b>`],
    [c.contracts_requested, `📝 <b>${c.contracts_requested}</b>`],
    [c.vpn_disabled, `🔐 <b>${c.vpn_disabled}</b>`],
  ];
  for (const [n, label] of queueKeys) {
    if (keys.length >= 4) break;
    if (n > 0) keys.push(label);
  }
  if (keys.length < 3 || (keys.length < 4 && !keys.some((k) => k.startsWith("🕐")))) {
    keys.push(`🕐 <b>${shiftCount}</b>`);
  }
  return [
    `🛠 <b>Админ</b> · ${role}`,
    keys.slice(0, 4).join(" · "),
  ];
}

export async function staffHome(
  sb: SupabaseClient,
  parkId: string,
  staff: Staff,
  fleetShifts?: number | null,
): Promise<[string, Btn[][]]> {
  const c = await counts(sb, parkId);
  const attn = queueAttention(c);
  const text = [
    ...homeHeaderStats(c, staff, fleetShifts),
    "",
    "Раздел:",
  ].join("\n");
  const kb: Btn[][] = [
    [btn(attn > 0 ? `📋 Очереди (${attn})` : "📋 Очереди", "SM|q")],
    [btn(`🚕 Водители (${c.drivers_total})`, "SM|d")],
    [btn("💰 Финансы", "SM|f")],
    [btn("🔄 Синк", "SM|s")],
    [btn("👥 Команда", "SM|t")],
  ];
  return [text, kb];
}

/** Хаб раздела: вложенные действия. Нулевые очереди — только здесь. */
export async function staffSection(
  sb: SupabaseClient,
  parkId: string,
  staff: Staff,
  section: StaffSection,
  fleetShifts?: { total: number; summary: string } | null,
): Promise<[string, Btn[][]]> {
  if (section === "t") return staffTeamPage(sb, staff);

  const c = await counts(sb, parkId);
  const backHome = btn("⬅️ Админ", "S");

  if (section === "q") {
    const lines = [
      "📋 <b>Очереди</b>",
      "Согласования, заявки, регистрации, договоры, VPN, переписка.",
      "",
    ];
    const kb: Btn[][] = [];
    const queueBtns: Array<[number, string, string]> = [
      [c.approvals_pending, `⏳ Согласования (${c.approvals_pending})`, "SAP|0"],
      [c.apps_pending, `🆕 Заявки в парк (${c.apps_pending})`, "SA|0"],
      [c.messages_recent, `💬 Переписка (48ч: ${c.messages_recent})`, "SMG|0"],
      [c.regs_new, `📲 Новые через бота (${c.regs_new})`, "SRN|0"],
      [c.regs_existing, `✅ Уже в парке (${c.regs_existing})`, "SRE|0"],
      [c.contracts_issued, `📄 К подписи (${c.contracts_issued})`, "SC|0"],
      [c.contracts_requested, `📝 Запрошены (${c.contracts_requested})`, "SCR|0"],
      [c.vpn_disabled, `🔐 VPN проблемы (${c.vpn_disabled})`, "SV|0"],
    ];
    let shown = 0;
    for (const [n, label, data] of queueBtns) {
      // Нулевые — показываем только внутри раздела (все пункты доступны).
      kb.push([btn(label, data)]);
      if (n > 0) shown += 1;
    }
    if (shown === 0) lines.push("Сейчас пусто — очередей с ненулевым счётчиком нет.");
    kb.push([backHome]);
    return [lines.join("\n"), kb];
  }

  if (section === "d") {
    const shiftTotal = fleetShifts ? fleetShifts.total : c.shifts_active;
    const shiftLine = fleetShifts
      ? `смены <b>${shiftTotal}</b>`
      : `смены бота <b>${c.shifts_active}</b>`;
    const text = [
      "🚕 <b>Водители</b>",
      `CRM: <b>${c.drivers_total}</b> · на линии <b>${c.drivers_working}</b> · ${shiftLine}`,
      fleetShifts ? fleetShifts.summary : "",
      "",
      "Смены — все водители на условии Fleet со словом «смена», не только строки бота.",
    ].filter((line) => line !== undefined).join("\n");
    const kb: Btn[][] = [
      [btn(`🚕 Все (${c.drivers_total})`, "SD|0")],
      [btn(`🟢 На линии live (${c.drivers_working})`, "SW|0")],
      [btn(`🕐 Смены парка (${shiftTotal})`, "SH|0")],
      [btn("📊 Тарифы / условия", "SF")],
      [backHome],
    ];
    return [text, kb];
  }

  if (section === "f") {
    let bonus: string;
    if (staff.referral_code) {
      bonus =
        `Реф. код <code>${esc(staff.referral_code)}</code> · бонус <b>${Number(staff.bonus_balance || 0).toFixed(0)} ₽</b>`;
    } else if (staff.role === "owner") {
      const { count: pendCnt } = await sb.from("jigit_referral_payouts")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      bonus = pendCnt
        ? `Рефералка парка · в ожидании выплат: <b>${pendCnt}</b> (откройте 🎁 Рефералка)`
        : "Рефералка парка, отчёты, цены смен, разовое списание.";
    } else {
      bonus = "Рефералка и отчёты, цены смен, разовое списание.";
    }
    const text = ["💰 <b>Финансы</b>", bonus].join("\n");
    const kb: Btn[][] = [
      [btn("📊 Отчёты (xlsx)", "SX")],
      [btn("🎁 Рефералка", "SREF")],
      [btn("🎁 Приглашения водителей", "SDRV|a|0")],
      [btn("💰 Цены смен", "SP")],
      [btn("💸 Разовое списание по %", "SB")],
      [backHome],
    ];
    return [text, kb];
  }

  if (section === "s") {
    const text = [
      "🔄 <b>Синк</b>",
      "Обновить CRM из Fleet и подтянуть смены «6 смена».",
    ].join("\n");
    const kb: Btn[][] = [
      [btn("🔄 Синк водителей из Fleet", "SSY")],
      [btn("📥 Импорт смен (6 смена)", "SIS")],
      [backHome],
    ];
    return [text, kb];
  }

  return staffHome(sb, parkId, staff);
}

/** Условие работы Fleet для фильтра «кто на каком тарифе». */
export type TariffRuleInfo = {
  id: string;
  name: string;
  percent: number | null;
};

export function sortTariffRules(rules: TariffRuleInfo[]): TariffRuleInfo[] {
  return [...rules].sort((a, b) => {
    const pa = a.percent ?? 999;
    const pb = b.percent ?? 999;
    if (pa !== pb) return pa - pb;
    const shiftA = /смена/i.test(a.name) ? 0 : 1;
    const shiftB = /смена/i.test(b.name) ? 0 : 1;
    if (shiftA !== shiftB) return shiftA - shiftB;
    return a.name.localeCompare(b.name, "ru");
  });
}

/** Сводка: сколько водителей CRM на каждом work_rule (и без правила). */
export async function staffTariffsHome(
  sb: SupabaseClient,
  parkId: string,
  rules: TariffRuleInfo[],
): Promise<[string, Btn[][]]> {
  const sorted = sortTariffRules(rules.filter((r) => r.id));
  const counts = new Map<string, number>();
  await Promise.all(sorted.map(async (r) => {
    const { count, error } = await sb.from("drivers")
      .select("id", { count: "exact", head: true })
      .eq("park_id", parkId)
      .eq("work_rule_id", r.id)
      .neq("work_status", "fired");
    if (error) throw new Error(error.message);
    counts.set(r.id, count ?? 0);
  }));
  const { count: noneCount, error: noneErr } = await sb.from("drivers")
    .select("id", { count: "exact", head: true })
    .eq("park_id", parkId)
    .is("work_rule_id", null)
    .neq("work_status", "fired");
  if (noneErr) throw new Error(noneErr.message);
  const none = noneCount ?? 0;

  // CRM work_rule_id, которых нет в ответе Fleet (устаревшие / ручные).
  const known = new Set(sorted.map((r) => r.id));
  const orphanCounts = new Map<string, number>();
  for (let from = 0; ; from += SB_ROW_PAGE) {
    const { data, error } = await sb.from("drivers")
      .select("work_rule_id")
      .eq("park_id", parkId)
      .neq("work_status", "fired")
      .not("work_rule_id", "is", null)
      .range(from, from + SB_ROW_PAGE - 1);
    if (error) throw new Error(error.message);
    const page = data || [];
    for (const row of page) {
      const id = row.work_rule_id ? String(row.work_rule_id) : "";
      if (!id || known.has(id)) continue;
      orphanCounts.set(id, (orphanCounts.get(id) || 0) + 1);
    }
    if (page.length < SB_ROW_PAGE) break;
  }

  const totalOnRules = [...counts.values()].reduce((a, b) => a + b, 0) +
    [...orphanCounts.values()].reduce((a, b) => a + b, 0);
  const lines = [
    "📊 <b>Тарифы / условия работы</b>",
    "Кто на каком work rule (CRM, не уволены).",
    "Имена — из Fleet; счётчики — после «🔄 Синк водителей».",
    "",
  ];
  if (!sorted.length && !orphanCounts.size) {
    lines.push("Условий Fleet не видно. Проверьте ключи парка / синк.");
  }
  for (const r of sorted) {
    const n = counts.get(r.id) || 0;
    const pct = r.percent != null ? `${r.percent}%` : "?%";
    lines.push(`• <b>${esc(r.name)}</b> · ${pct} · <b>${n}</b> чел.`);
  }
  for (const [id, n] of [...orphanCounts.entries()].sort((a, b) => b[1] - a[1])) {
    lines.push(`• <b>неизв. правило</b> · <code>${esc(shortId(id))}</code> · <b>${n}</b> чел.`);
  }
  lines.push(
    "",
    `Без work_rule: <b>${none}</b>`,
    `На условиях (не увол.): <b>${totalOnRules}</b>`,
  );

  const kb: Btn[][] = [];
  const pushRuleBtn = (label: string, data: string) => {
    const last = kb[kb.length - 1];
    if (last && last.length < 2) last.push(btn(label, data));
    else kb.push([btn(label, data)]);
  };
  for (const r of sorted) {
    const n = counts.get(r.id) || 0;
    const label = `${String(r.name).slice(0, 18)} · ${n}`;
    pushRuleBtn(label, `SF|${r.id}|0`);
  }
  for (const [id, n] of orphanCounts.entries()) {
    pushRuleBtn(`? ${shortId(id)} · ${n}`, `SF|${id}|0`);
  }
  if (none > 0) {
    kb.push([btn(`Без правила · ${none}`, "SF0|0")]);
  }
  kb.push([staffSectionBack("d")]);
  return [lines.join("\n"), kb];
}

/** Список водителей одного work_rule_id (или без правила, если workRuleId = null). */
export async function staffTariffDriversPage(
  sb: SupabaseClient,
  parkId: string,
  workRuleId: string | null,
  ruleLabel: string,
  page: number,
): Promise<[string, Btn[][]]> {
  const safePage = Math.max(0, Math.floor(page) || 0);
  const from = safePage * PAGE;
  const base = sb.from("drivers")
    .select(
      "id, last_name, first_name, middle_name, phone, balance, work_status, park_percent, work_rule_id",
      { count: "exact" },
    )
    .eq("park_id", parkId)
    .neq("work_status", "fired");
  const filtered = workRuleId == null
    ? base.is("work_rule_id", null)
    : base.eq("work_rule_id", workRuleId);
  const { data, count, error } = await filtered
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .range(from, from + PAGE - 1);
  if (error) throw new Error(error.message);
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE) || 1);
  const lines = [
    `📊 <b>${esc(ruleLabel)}</b>`,
    `Водители (не уволены): <b>${total}</b> · стр. <b>${safePage + 1}/${totalPages}</b>`,
    "",
  ];
  const kb: Btn[][] = [];
  if (!data?.length) {
    lines.push("Никого с этим условием в CRM. Сначала «🔄 Синк водителей».");
  } else {
    for (const row of data) {
      const name = [row.last_name, row.first_name, row.middle_name].filter(Boolean).join(" ") || "без имени";
      const pct = row.park_percent != null ? `${Number(row.park_percent)}%` : "?%";
      lines.push(
        `• ${esc(name)} · ${esc(row.phone || "—")} · ${esc(row.work_status || "?")} · ${pct} · ${Number(row.balance).toFixed(0)} ₽`,
      );
      kb.push([btn(`ℹ️ ${String(name).slice(0, 28)}`, `SDI|${row.id}`)]);
    }
  }
  const nav: Btn[] = [];
  const prefix = workRuleId == null ? "SF0" : `SF|${workRuleId}`;
  if (safePage > 0) nav.push(btn("⬅️", `${prefix}|${safePage - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `${prefix}|${safePage + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn("⬅️ К тарифам", "SF"), staffSectionBack("d")]);
  return [lines.join("\n"), kb];
}

export async function staffDriversPage(
  sb: SupabaseClient,
  parkId: string,
  page: number,
): Promise<[string, Btn[][]]> {
  const c = await counts(sb, parkId);
  const from = page * PAGE;
  const { data, count } = await sb.from("drivers")
    .select("id, last_name, first_name, middle_name, phone, work_status, balance, car_class, car_class_source", { count: "exact" })
    .eq("park_id", parkId)
    .order("last_name", { ascending: true })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  const lines = [
    `🚕 <b>Водители парка</b> · стр. ${page + 1}`,
    `Всего <b>${c.drivers_total}</b> · активных <b>${c.drivers_active}</b> · увол. <b>${c.drivers_fired}</b>`,
    `online <b>${c.drivers_working}</b> · TG <b>${c.tg_linked}</b> · VPN on <b>${c.vpn_active}</b> · смены <b>${c.shifts_active}</b>`,
    "",
  ];
  const kb: Btn[][] = [
    [btn("🔎 Поиск ФИО/телефон", "SDS"), btn("📊 По тарифам", "SF")],
  ];
  if (!data?.length) {
    lines.push("Список пуст — нажмите «Синк водителей».");
  } else {
    for (const row of data) {
      const name = [row.last_name, row.first_name, row.middle_name].filter(Boolean).join(" ") || "без имени";
      const st = row.work_status || "?";
      const cls = row.car_class && row.car_class_source === "catalog" &&
          CAR_CLASSES.includes(row.car_class as CarClass)
        ? CAR_CLASS_LABEL[row.car_class as CarClass]
        : null;
      lines.push(
        `• ${esc(name)} · ${esc(row.phone || "—")} · ${esc(st)} · ${Number(row.balance).toFixed(0)} ₽` +
          (cls ? ` · ${esc(cls)}` : ""),
      );
      kb.push([btn(`ℹ️ ${String(name).slice(0, 28)}`, `SDI|${row.id}`)]);
    }
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SD|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SD|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("d")]);
  return [lines.join("\n"), kb];
}

export async function staffDriverCard(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
): Promise<[string, Btn[][]]> {
  const { data } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", parkId).maybeSingle();
  if (!data) return ["Водитель не найден в CRM этого парка.", [[btn("⬅️ К списку", "SD|0")]]];
  const name = [data.last_name, data.first_name, data.middle_name].filter(Boolean).join(" ") || "—";
  const [{ data: link }, { data: vpn }, { data: shift }, { data: contract }] = await Promise.all([
    sb.from("jigit_telegram").select("telegram_id, phone, path").eq("driver_id", driverId).maybeSingle(),
    sb.from("jigit_vpn").select("status, next_charge_at, price").eq("driver_id", driverId).maybeSingle(),
    sb.from("shifts")
      .select("id, status, price, started_at, charge_count, next_charge_at, source, min_end_at")
      .eq("driver_id", driverId)
      .eq("status", "active")
      .maybeSingle(),
    sb.from("jigit_contracts").select("status").eq("driver_id", driverId).maybeSingle(),
  ]);
  const pctNum = data.park_percent != null ? Number(data.park_percent) : null;
  const pct = pctNum != null ? `${pctNum}%` : "—";
  const ruleLine = data.work_rule_id
    ? `Условия: <b>${esc(pct)}</b> · work_rule <code>${esc(shortId(String(data.work_rule_id)))}</code>`
    : `Условия: <b>${esc(pct)}</b> · work_rule не задан`;
  const charged = shift ? Math.max(0, Number(shift.charge_count || 0)) : 0;
  const canSelfEnd = charged >= SHIFT_MIN_PAID_DAYS;
  let shiftLine = "Смена бота: <b>выкл</b>";
  if (shift) {
    const src = String(shift.source || "bot");
    shiftLine =
      `Смена бота: <b>вкл</b> · ${Math.round(Number(shift.price))} ₽/день` +
      ` · оплачено <b>${charged}</b>` +
      (charged < SHIFT_MIN_PAID_DAYS ? `/${SHIFT_MIN_PAID_DAYS}` : "") +
      ` · ${esc(src)}` +
      (shift.started_at ? ` · с ${fmt(shift.started_at)}` : "") +
      (shift.next_charge_at ? ` · след. ${fmt(shift.next_charge_at)}` : "");
    shiftLine += canSelfEnd
      ? "\n✅ Можно снять (≥6 оплаченных дней)"
      : `\n🔒 Рано для водителя (&lt;${SHIFT_MIN_PAID_DAYS} дн.) — сотрудник может снять принудительно`;
  }
  const text = [
    `🚕 <b>${esc(name)}</b>`,
    `Телефон: <b>${esc(data.phone || "—")}</b>`,
    `Статус работы: <b>${esc(data.work_status || "—")}</b>`,
    `Онлайн (Fleet): <b>${esc(data.current_status || "—")}</b>`,
    ruleLine,
    `Баланс: <b>${Number(data.balance).toFixed(2)} ₽</b>`,
    data.car || data.car_number || data.car_brand || data.car_model
      ? `Авто: ${esc([
        [data.car_brand, data.car_model].filter(Boolean).join(" ") || data.car,
        data.car_number,
      ].filter(Boolean).join(" · "))}`
      : "",
    formatDriverCatalogClass(data),
    `TG: ${link ? `<code>${link.telegram_id}</code> · path=${esc(link.path || "—")}` : "не привязан"}`,
    `VPN: ${vpn ? `${esc(vpn.status)} · ${Number(vpn.price)} ₽` : "нет"}`,
    shiftLine,
    `Договор: ${contract ? esc(contract.status) : "нет"}`,
    `<code>${esc(driverId)}</code>`,
  ].filter(Boolean).join("\n");
  const backKb: Btn[][] = [];
  if (shift) {
    backKb.push([
      btn(
        canSelfEnd ? "⛔ Выключить смену" : "⛔ Снять смену (force)",
        `SDE|${driverId}`,
      ),
    ]);
  } else {
    backKb.push([btn("🛒 Включить смену", `SDON|${driverId}`)]);
  }
  backKb.push(
    STAFF_WORK_RULE_PERCENTS.map((p) =>
      btn(
        pctNum === p ? `✅ ${p}%` : `${p}%`,
        `SDW|${driverId}|${p}`,
      ),
    ),
  );
  backKb.push([btn("🏷 Сменить класс/тариф", `SDT|${driverId}`)]);
  if (link?.telegram_id) {
    backKb.push([
      btn("💬 Написать", `MSD|${driverId}`),
      btn("📜 Переписка", `SMT|${driverId}`),
    ]);
  } else {
    backKb.push([btn("📜 Переписка", `SMT|${driverId}`)]);
  }
  if (data.work_rule_id) {
    backKb.push([btn("📊 Этот тариф", `SF|${data.work_rule_id}|0`)]);
  } else {
    backKb.push([btn("📊 Тарифы", "SF")]);
  }
  backKb.push([btn("⬅️ К списку", "SD|0"), staffSectionBack("d")]);
  return [text, backKb];
}

/** Confirm screen: end bot shift (force allowed when charge_count < 6). */
export async function staffDriverEndShiftConfirm(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
): Promise<[string, Btn[][]]> {
  const { data: driver } = await sb.from("drivers")
    .select("id, last_name, first_name, middle_name, park_percent")
    .eq("id", driverId)
    .eq("park_id", parkId)
    .maybeSingle();
  if (!driver) {
    return ["Водитель не найден.", [[btn("⬅️ Назад", `SDI|${driverId}`)]]];
  }
  const { data: shift } = await sb.from("shifts")
    .select("id, price, charge_count, started_at, next_charge_at, source")
    .eq("driver_id", driverId)
    .eq("status", "active")
    .maybeSingle();
  if (!shift) {
    return [
      "Активной смены бота нет — нечего снимать.",
      [[btn("⬅️ К карточке", `SDI|${driverId}`)]],
    ];
  }
  const name = [driver.last_name, driver.first_name, driver.middle_name].filter(Boolean).join(" ") || "—";
  const charged = Math.max(0, Number(shift.charge_count || 0));
  const early = charged < SHIFT_MIN_PAID_DAYS;
  const lines = [
    early
      ? `⚠️ <b>Принудительно снять смену?</b>`
      : `⛔ <b>Выключить смену?</b>`,
    `Водитель: <b>${esc(name)}</b>`,
    `Оплачено дней: <b>${charged}</b>` +
      (early ? ` (меньше ${SHIFT_MIN_PAID_DAYS} — водитель сам выключить не может)` : ""),
    `Цена: <b>${Math.round(Number(shift.price))} ₽/день</b>`,
    shift.started_at ? `С: ${fmt(shift.started_at)}` : "",
    "Условия после снятия → <b>3%</b>. Деньги за смену не возвращаются.",
  ].filter(Boolean);
  return [lines.join("\n"), [
    [btn("✅ Снять смену", `SDEX|${driverId}`), btn("❌ Отмена", `SDI|${driverId}`)],
  ]];
}

/** City picker before staff enables bot shift. */
export function staffDriverEnableShiftCity(
  driverId: string,
): [string, Btn[][]] {
  return [
    "🛒 <b>Включить смену бота</b>\n\n" +
      "Выберите город условий (как у водителя при «Включить смену»):\n" +
      `· СПб / другой → <b>6%</b>\n· Москва → <b>8%</b>\n\n` +
      "День 1 спишется сразу по цене класса авто; дальше — каждый день с 23:58 МСК.",
    [
      [btn("🏙 СПб · 6%", `SDC|${driverId}|spb`), btn("🏙 Москва · 8%", `SDC|${driverId}|msk`)],
      [btn("🏙 Другой · 6%", `SDC|${driverId}|other`)],
      [btn("❌ Отмена", `SDI|${driverId}`)],
    ],
  ];
}

/** Confirm enable with city + resolved price/class. */
export function staffDriverEnableShiftConfirm(opts: {
  driverId: string;
  name: string;
  city: "spb" | "msk" | "other";
  cityLabel: string;
  parkPercent: number;
  carLabel: string;
  classLabel: string;
  price: number;
  balance: number;
}): [string, Btn[][]] {
  const after = opts.balance - opts.price;
  return [
    [
      `🛒 <b>Включить смену?</b>`,
      `Водитель: <b>${esc(opts.name)}</b>`,
      `Город: <b>${esc(opts.cityLabel)}</b> → условия <b>${opts.parkPercent}%</b>`,
      `Авто: <b>${esc(opts.carLabel)}</b> · ${esc(opts.classLabel)}`,
      `Списание дня 1: <b>${Math.round(opts.price)} ₽</b>`,
      `Баланс: ${opts.balance.toFixed(2)} → ${after.toFixed(2)} ₽`,
      `Счётчик смены с нуля; отключить водителю — после ${SHIFT_MIN_PAID_DAYS} оплаченных дней.`,
    ].join("\n"),
    [
      [btn("✅ Включить и списать", `SDOX|${opts.driverId}|${opts.city}`), btn("❌ Отмена", `SDI|${opts.driverId}`)],
    ],
  ];
}

/** Confirm work-rule / commission change. */
export async function staffDriverWorkRuleConfirm(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
  percent: number,
): Promise<[string, Btn[][]]> {
  if (!(STAFF_WORK_RULE_PERCENTS as readonly number[]).includes(percent)) {
    return ["Недопустимый процент.", [[btn("⬅️ Назад", `SDI|${driverId}`)]]];
  }
  const { data: driver } = await sb.from("drivers")
    .select("id, last_name, first_name, middle_name, park_percent")
    .eq("id", driverId)
    .eq("park_id", parkId)
    .maybeSingle();
  if (!driver) {
    return ["Водитель не найден.", [[btn("⬅️ К списку", "SD|0")]]];
  }
  const { data: shift } = await sb.from("shifts")
    .select("id, charge_count")
    .eq("driver_id", driverId)
    .eq("status", "active")
    .maybeSingle();
  const name = [driver.last_name, driver.first_name, driver.middle_name].filter(Boolean).join(" ") || "—";
  const cur = driver.park_percent != null ? `${Number(driver.park_percent)}%` : "—";
  const hint = percent === 3
    ? "3%. Активную смену бота эта кнопка <b>не</b> выключает."
    : percent === 8
    ? "8%. Смену бота эта кнопка <b>не</b> включает и ночное списание не останавливает."
    : "6%. Смену бота эта кнопка <b>не</b> включает и ночное списание не останавливает.";
  const lines = [
    `📊 <b>Сменить условия на ${percent}%</b>`,
    `Водитель: <b>${esc(name)}</b>`,
    `Сейчас: <b>${esc(cur)}</b> → будет <b>${percent}%</b>`,
    hint,
    shift
      ? `Смена бота сейчас <b>вкл</b> (оплачено ${Math.max(0, Number(shift.charge_count || 0))} дн.).`
      : "Смена бота сейчас <b>выкл</b>.",
  ];
  return [lines.join("\n"), [
    [btn(`✅ Поставить ${percent}%`, `SDWX|${driverId}|${percent}`), btn("❌ Отмена", `SDI|${driverId}`)],
  ]];
}

/** Staff picker: class/tariff (Эконом…Ультима) — not commission %. */
export async function staffDriverCarClassPicker(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
): Promise<[string, Btn[][]]> {
  const { data: driver } = await sb.from("drivers")
    .select("id, last_name, first_name, middle_name, car_class, car_class_source, car_brand, car_model, car")
    .eq("id", driverId)
    .eq("park_id", parkId)
    .maybeSingle();
  if (!driver) {
    return ["Водитель не найден.", [[btn("⬅️ К списку", "SD|0")]]];
  }
  const name = [driver.last_name, driver.first_name, driver.middle_name].filter(Boolean).join(" ") || "—";
  const cur = driver.car_class && CAR_CLASSES.includes(driver.car_class as CarClass) &&
      driver.car_class_source === "catalog"
    ? CAR_CLASS_LABEL[driver.car_class as CarClass]
    : "не задан";
  const carName = [driver.car_brand, driver.car_model].filter(Boolean).join(" ") || driver.car || "—";
  const { data: prices } = await sb.from("jigit_shift_class_prices").select("car_class, price");
  const priceBy = new Map(
    (prices || []).map((r) => [String(r.car_class), Number(r.price)]),
  );
  const lines = [
    `🏷 <b>Класс / тариф авто</b>`,
    `Водитель: <b>${esc(name)}</b>`,
    `Авто: <b>${esc(String(carName))}</b>`,
    `Сейчас: <b>${esc(cur)}</b>`,
    "",
    `Правило парка: год ≤${COMFORT_PLUS_MIN_YEAR_NON_MERCEDES - 1} — не Комфорт+` +
      ((`${driver.car_brand || ""} ${driver.car || ""}`.toLowerCase().includes("mercedes") ||
        `${driver.car_brand || ""} ${driver.car || ""}`.toLowerCase().includes("мерседес"))
        ? " (Mercedes: исключение)."
        : " (кроме Mercedes)."),
    "",
    "Меняет Fleet categories + CRM и цену активной смены. Условия 3/6/8% и вкл/выкл смены — отдельно.",
  ];
  const kb: Btn[][] = [];
  const row: Btn[] = [];
  for (const cls of CAR_CLASSES) {
    const label = CAR_CLASS_LABEL[cls];
    const price = priceBy.get(cls);
    const mark = cur === label ? "✅ " : "";
    const priceNote = price != null && Number.isFinite(price) ? ` · ${Math.round(price)}₽` : "";
    row.push(btn(`${mark}${label}${priceNote}`.slice(0, 64), `SDTC|${driverId}|${cls}`));
    if (row.length === 2) {
      kb.push([...row]);
      row.length = 0;
    }
  }
  if (row.length) kb.push([...row]);
  kb.push([btn("❌ Отмена", `SDI|${driverId}`)]);
  return [lines.join("\n"), kb];
}

/** Confirm car class / tariff change. */
export async function staffDriverCarClassConfirm(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
  carClass: CarClass,
): Promise<[string, Btn[][]]> {
  if (!CAR_CLASSES.includes(carClass)) {
    return ["Недопустимый класс.", [[btn("⬅️ Назад", `SDT|${driverId}`)]]];
  }
  const { data: driver } = await sb.from("drivers")
    .select("id, last_name, first_name, middle_name, car_class, car_class_source")
    .eq("id", driverId)
    .eq("park_id", parkId)
    .maybeSingle();
  if (!driver) {
    return ["Водитель не найден.", [[btn("⬅️ К списку", "SD|0")]]];
  }
  const { data: shift } = await sb.from("shifts")
    .select("id, price, charge_count")
    .eq("driver_id", driverId)
    .eq("status", "active")
    .maybeSingle();
  const { data: priceRow } = await sb.from("jigit_shift_class_prices")
    .select("price")
    .eq("car_class", carClass)
    .maybeSingle();
  const newPrice = priceRow != null ? Number(priceRow.price) : null;
  const name = [driver.last_name, driver.first_name, driver.middle_name].filter(Boolean).join(" ") || "—";
  const cur = driver.car_class && CAR_CLASSES.includes(driver.car_class as CarClass) &&
      driver.car_class_source === "catalog"
    ? CAR_CLASS_LABEL[driver.car_class as CarClass]
    : "не задан";
  const lines = [
    `🏷 <b>Сменить класс на ${esc(CAR_CLASS_LABEL[carClass])}?</b>`,
    `Водитель: <b>${esc(name)}</b>`,
    `Сейчас: <b>${esc(cur)}</b> → будет <b>${esc(CAR_CLASS_LABEL[carClass])}</b>`,
    "Fleet: categories capped под выбранный класс; CRM: car_class=catalog.",
  ];
  if (carClass === "comfort_plus") {
    lines.push(
      `⚠️ Правило: год ≤${COMFORT_PLUS_MIN_YEAR_NON_MERCEDES - 1} и не Mercedes → обычно Комфорт, не Комфорт+.`,
    );
  }
  if (shift) {
    const oldP = Math.round(Number(shift.price));
    lines.push(
      `Смена бота <b>вкл</b> (оплачено ${Math.max(0, Number(shift.charge_count || 0))} дн.)` +
        (newPrice != null
          ? `: цена ${oldP} → <b>${Math.round(newPrice)} ₽/день</b>`
          : `: цена сейчас ${oldP} ₽ (таблица цен пуста — не тронем)`),
    );
  } else {
    lines.push(
      newPrice != null
        ? `Смена бота <b>выкл</b>. При включении цена будет <b>${Math.round(newPrice)} ₽</b>.`
        : "Смена бота <b>выкл</b>.",
    );
  }
  return [lines.join("\n"), [
    [
      btn(`✅ ${CAR_CLASS_LABEL[carClass]}`, `SDTX|${driverId}|${carClass}`),
      btn("❌ Отмена", `SDI|${driverId}`),
    ],
    [btn("⬅️ К выбору", `SDT|${driverId}`)],
  ]];
}

export async function staffDriverSearch(
  sb: SupabaseClient,
  parkId: string,
  query: string,
): Promise<[string, Btn[][]]> {
  const q = query.trim().replace(/[%_,]/g, " ").replace(/\s+/g, " ").trim();
  if (q.length < 2) {
    return ["Введите минимум 2 символа (ФИО или телефон).", [[btn("⬅️ К списку", "SD|0")]]];
  }
  const digits = q.replace(/\D/g, "");
  let rows: Array<Record<string, unknown>> = [];
  if (digits.length >= 4) {
    const { data } = await sb.from("drivers")
      .select("id, last_name, first_name, middle_name, phone, work_status, balance")
      .eq("park_id", parkId)
      .ilike("phone", `%${digits.slice(-10)}%`)
      .limit(20);
    rows = data || [];
  }
  if (!rows.length) {
    const { data } = await sb.from("drivers")
      .select("id, last_name, first_name, middle_name, phone, work_status, balance")
      .eq("park_id", parkId)
      .or(`last_name.ilike.%${q}%,first_name.ilike.%${q}%,middle_name.ilike.%${q}%`)
      .limit(20);
    rows = data || [];
  }
  if (!rows.length) {
    return [`Никого не нашли по «${esc(q)}».`, [[btn("🔎 Ещё поиск", "SDS")], [btn("⬅️ К списку", "SD|0")]]];
  }
  const lines = [`🔎 Найдено: <b>${rows.length}</b> (макс. 20)`, ""];
  const kb: Btn[][] = [];
  for (const row of rows) {
    const name = [row.last_name, row.first_name, row.middle_name].filter(Boolean).join(" ") || "без имени";
    lines.push(`• ${esc(name)} · ${esc(row.phone || "—")} · ${esc(row.work_status || "?")}`);
    kb.push([btn(`ℹ️ ${String(name).slice(0, 28)}`, `SDI|${row.id}`)]);
  }
  kb.push([btn("🔎 Ещё поиск", "SDS"), btn("⬅️ К списку", "SD|0")]);
  return [lines.join("\n"), kb];
}

type BotRegLink = {
  telegram_id: number;
  driver_id: string;
  phone: string | null;
  path: string | null;
  linked_at: string;
};

/**
 * Кто зашёл через бота с path=new|existing.
 * new — «🆕 Новый водитель»; existing — «✅ Уже работаю» (уже в парке).
 */
export async function staffBotRegsPage(
  sb: SupabaseClient,
  parkId: string,
  page: number,
  path: "new" | "existing" = "new",
): Promise<[string, Btn[][]]> {
  const safePage = Math.max(0, Math.floor(page) || 0);
  const cbPrefix = path === "existing" ? "SRE" : "SRN";
  const byDriver = new Map<string, BotRegLink>();
  for (let from = 0; ; from += SB_ROW_PAGE) {
    const { data: linkRows, error } = await sb.from("jigit_telegram")
      .select("telegram_id, driver_id, phone, path, linked_at")
      .eq("path", path)
      .order("linked_at", { ascending: false })
      .range(from, from + SB_ROW_PAGE - 1);
    if (error) throw new Error(error.message);
    const pageRows = (linkRows || []) as BotRegLink[];
    for (const row of pageRows) {
      const id = String(row.driver_id || "");
      if (!id || byDriver.has(id)) continue;
      byDriver.set(id, row);
    }
    if (pageRows.length < SB_ROW_PAGE) break;
  }
  const allIds = [...byDriver.keys()];

  type DriverRow = {
    id: string;
    last_name: string | null;
    first_name: string | null;
    middle_name: string | null;
    phone: string | null;
    work_status: string | null;
  };
  const driversById = new Map<string, DriverRow>();
  for (let i = 0; i < allIds.length; i += 200) {
    const chunk = allIds.slice(i, i + 200);
    const { data, error: dErr } = await sb.from("drivers")
      .select("id, last_name, first_name, middle_name, phone, work_status")
      .eq("park_id", parkId)
      .in("id", chunk);
    if (dErr) throw new Error(dErr.message);
    for (const row of data || []) {
      driversById.set(String(row.id), row as DriverRow);
    }
  }

  const ordered = allIds
    .filter((id) => driversById.has(id))
    .map((id) => ({ link: byDriver.get(id)!, driver: driversById.get(id)! }));
  const total = ordered.length;
  const from = safePage * PAGE;
  const slice = ordered.slice(from, from + PAGE);
  const totalPages = Math.max(1, Math.ceil(total / PAGE) || 1);

  const title = path === "new"
    ? "📲 Новые через бота"
    : "✅ Уже в парке, зашли в бот";
  const hint = path === "new"
    ? "Водители, прошедшие «🆕 Новый водитель» (path=new)."
    : "Уже работали в парке и открыли кабинет через «✅ Уже работаю» (path=existing). Без платы 3000 ₽.";

  const lines = [
    `<b>${title}</b>`,
    `path=<code>${path}</code> · всего в парке: <b>${total}</b> · стр. <b>${safePage + 1}/${totalPages}</b>`,
    hint,
    "",
  ];
  const kb: Btn[][] = [];
  if (!slice.length) {
    lines.push(`Пока никого с path=${path} в этом парке.`);
  } else {
    for (const { link, driver } of slice) {
      const name = [driver.last_name, driver.first_name, driver.middle_name].filter(Boolean).join(" ") ||
        "без имени";
      const phone = driver.phone || link.phone || "—";
      const when = link.linked_at ? fmt(link.linked_at) : "—";
      lines.push(
        `• ${esc(name)} · ${esc(phone)} · ${esc(driver.work_status || "?")} · ${esc(when)}`,
      );
      kb.push([btn(`ℹ️ ${String(name).slice(0, 28)}`, `SDI|${driver.id}`)]);
    }
  }
  const nav: Btn[] = [];
  if (safePage > 0) nav.push(btn("⬅️", `${cbPrefix}|${safePage - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `${cbPrefix}|${safePage + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([
    btn("📲 Новые", "SRN|0"),
    btn("✅ Existing", "SRE|0"),
  ]);
  kb.push([staffSectionBack("q")]);
  return [lines.join("\n"), kb];
}

function referralStatusRu(status: string | null | undefined): string {
  if (status === "paid") return "оплачено";
  if (status === "pending") return "в ожидании";
  return String(status || "?");
}

function appStatusRu(status: string | null | undefined): string {
  if (status === "approved") return "одобрена";
  if (status === "pending") return "на рассмотрении";
  if (status === "rejected") return "отклонена";
  return String(status || "?");
}

/** Реферальная ссылка / бонусный баланс. Owner без своего кода видит сводку парка. */
export async function staffReferralPage(
  sb: SupabaseClient,
  staff: Staff,
  botUsername: string | null,
): Promise<[string, Btn[][]]> {
  // свежие поля на случай устаревшего RPC-кэша в сессии
  const { data: fresh, error: freshErr } = await sb.from("jigit_staff")
    .select("id, referral_code, bonus_balance, phone, note, role")
    .eq("id", staff.id)
    .maybeSingle();
  if (freshErr) console.error("staffReferralPage staff:", freshErr.message);

  const code = fresh?.referral_code || staff.referral_code || null;
  const balance = Number(fresh?.bonus_balance ?? staff.bonus_balance ?? 0);
  const role = (fresh?.role || staff.role) as Staff["role"];
  const parkWide = role === "owner" && !code;
  const link = code && botUsername
    ? `https://t.me/${botUsername}?start=ref_${code}`
    : null;

  const kb: Btn[][] = [
    [btn("🔄 Обновить", "SREF")],
    [staffSectionBack("f")],
  ];

  // --- Owner без личного кода: сводка по всему парку (иначе «Пока пусто» при живых рефералах Маши) ---
  if (parkWide) {
    const { data: payouts, error: poErr } = await sb.from("jigit_referral_payouts")
      .select("amount, status, driver_id, staff_id, created_at, paid_at, note")
      .order("created_at", { ascending: false })
      .limit(20);
    if (poErr) {
      console.error("staffReferralPage park payouts:", poErr.message);
      return [
        `🎁 <b>Рефералка парка</b>\n\n❌ Не удалось загрузить выплаты: ${esc(poErr.message)}`,
        kb,
      ];
    }

    const staffIds = [...new Set((payouts || []).map((r) => String(r.staff_id)).filter(Boolean))];
    const staffById = new Map<string, { code: string; note: string; balance: number }>();
    if (staffIds.length) {
      const { data: staffRows } = await sb.from("jigit_staff")
        .select("id, referral_code, note, bonus_balance")
        .in("id", staffIds);
      for (const s of staffRows || []) {
        staffById.set(String(s.id), {
          code: s.referral_code || "",
          note: s.note || "",
          balance: Number(s.bonus_balance || 0),
        });
      }
    }

    // сотрудники с кодом (даже без выплат) — чтобы было видно Машу и ссылку
    const { data: codedStaff } = await sb.from("jigit_staff")
      .select("id, referral_code, note, bonus_balance, phone, telegram_id")
      .eq("active", true)
      .not("referral_code", "is", null)
      .order("referral_code", { ascending: true });

    const pendingAll = (payouts || []).filter((r) => r.status === "pending");
    const pendingSum = pendingAll.reduce((s, r) => s + Number(r.amount || 0), 0);
    const paidAll = (payouts || []).filter((r) => r.status === "paid");

    const lines = [
      "🎁 <b>Рефералка парка</b>",
      "У вас нет личного кода — ниже сводка по сотрудникам с реф. кодом.",
      `Выплат в ожидании: <b>${pendingSum.toFixed(0)} ₽</b> (${pendingAll.length})` +
        (paidAll.length ? ` · оплачено в списке: ${paidAll.length}` : ""),
      "",
      "<b>Сотрудники с кодом:</b>",
    ];

    if (!codedStaff?.length) {
      lines.push("Нет активных сотрудников с <code>referral_code</code>.");
    } else {
      for (const s of codedStaff) {
        const sLink = botUsername
          ? `https://t.me/${botUsername}?start=ref_${s.referral_code}`
          : null;
        const mine = (payouts || []).filter((r) => String(r.staff_id) === String(s.id));
        const pend = mine.filter((r) => r.status === "pending");
        const pendSum = pend.reduce((a, r) => a + Number(r.amount || 0), 0);
        lines.push(
          `• <b>${esc(s.note || s.phone || s.referral_code || shortId(String(s.id)))}</b>` +
            ` · код <code>${esc(String(s.referral_code))}</code>` +
            ` · баланс <b>${Number(s.bonus_balance || 0).toFixed(0)} ₽</b>` +
            (pend.length ? ` · ожидание <b>${pendSum.toFixed(0)} ₽</b> (${pend.length})` : " · выплат нет") +
            (s.telegram_id ? "" : " · ⚠️ TG не привязан (нужен контакт)"),
        );
        if (sLink) lines.push(`  <code>${esc(sLink)}</code>`);
      }
    }

    lines.push("", "<b>Последние выплаты:</b>");
    const out = [lines.filter((x) => x !== "").join("\n")];
    if (!payouts?.length) {
      out.push("Пока пусто — после approve + списания 3000 появятся здесь.");
    } else {
      for (const row of payouts) {
        const st = staffById.get(String(row.staff_id));
        const who = st?.note || st?.code || String(row.staff_id).slice(0, 8);
        const when = row.status === "paid" && row.paid_at ? row.paid_at : row.created_at;
        out.push(
          `• ${esc(fmt(when))} · ${esc(who)}` +
            (st?.code ? ` (<code>${esc(st.code)}</code>)` : "") +
            ` · +${Number(row.amount || 0).toFixed(0)} ₽ · <b>${esc(referralStatusRu(row.status))}</b>` +
            (row.note ? ` · ${esc(row.note)}` : ""),
        );
      }
    }
    out.push("", "Личный код сотруднику: задайте <code>referral_code</code> в jigit_staff или Excel «Рефералы».");
    return [out.join("\n"), kb];
  }

  // --- Личная рефералка (Маша и др. с кодом) ---
  const { data: payouts, error: poErr } = await sb.from("jigit_referral_payouts")
    .select("amount, status, driver_id, created_at, paid_at, note")
    .eq("staff_id", staff.id)
    .order("created_at", { ascending: false })
    .limit(12);
  if (poErr) console.error("staffReferralPage payouts:", poErr.message);

  const { data: apps, error: appErr } = await sb.from("jigit_park_applications")
    .select("full_name, status, yandex_phone, referral_code_used, created_at")
    .eq("referrer_staff_id", staff.id)
    .order("created_at", { ascending: false })
    .limit(12);
  if (appErr) console.error("staffReferralPage apps:", appErr.message);

  const pendingCount = (payouts || []).filter((r) => r.status === "pending").length;
  const pendingSum = (payouts || [])
    .filter((r) => r.status === "pending")
    .reduce((s, r) => s + Number(r.amount || 0), 0);

  const lines = [
    "🎁 <b>Рефералка</b>",
    fresh?.note ? `Сотрудник: ${esc(fresh.note)}` : "",
    code
      ? `Код: <code>${esc(code)}</code>`
      : "Код не выдан. Owner может прописать <code>referral_code</code> в jigit_staff.",
    link ? `Ссылка:\n<code>${esc(link)}</code>` : (botUsername ? "" : "Username бота пока неизвестен — откройте раздел ещё раз."),
    `Бонусный баланс: <b>${balance.toFixed(0)} ₽</b>` +
      (pendingCount
        ? ` · в ожидании: <b>${pendingSum.toFixed(0)} ₽</b> (${pendingCount})`
        : ""),
    "",
    "Бонус 3000 ₽: водитель по вашей ссылке → «🆕 Новый» → approve → списание 3000.",
    "Сразу после approve бонус <b>в ожидании</b>; зачисление на баланс — когда у водителя баланс снова ≥ 0 (долг подключения покрыт).",
    "Обычный вход по username бота — бонуса нет.",
    "",
    "<b>Заявки по вашей ссылке:</b>",
  ].filter((x) => x !== "");

  const out: string[] = [lines.join("\n")];
  if (appErr) {
    out.push(`❌ Заявки: ${esc(appErr.message)}`);
  } else if (!apps?.length) {
    out.push("Заявок пока нет (нужен /start=ref_" + esc(code || "…") + " → «🆕 Новый»).");
  } else {
    for (const row of apps) {
      out.push(
        `• ${esc(fmt(row.created_at))} · ${esc(row.full_name || "—")}` +
          ` · ${esc(row.yandex_phone || "")}` +
          ` · <b>${esc(appStatusRu(row.status))}</b>` +
          (row.referral_code_used ? ` · <code>${esc(row.referral_code_used)}</code>` : ""),
      );
    }
  }

  out.push("", "<b>Последние выплаты:</b>");
  if (poErr) {
    out.push(`❌ Выплаты: ${esc(poErr.message)}`);
  } else if (!payouts?.length) {
    out.push("Пока пусто — появятся после approve и списания 3000 ₽.");
  } else {
    for (const row of payouts) {
      const when = row.status === "paid" && row.paid_at ? row.paid_at : row.created_at;
      out.push(
        `• ${esc(fmt(when))} · +${Number(row.amount || 0).toFixed(0)} ₽ · <b>${esc(referralStatusRu(row.status))}</b>` +
        (row.note ? ` · ${esc(row.note)}` : ""),
      );
    }
  }

  return [out.join("\n"), kb];
}

/** Меню выбора xlsx-отчёта. */
export function staffReportsHome(): [string, Btn[][]] {
  const text = [
    "📊 <b>Отчёты (Excel)</b>",
    "Выберите тип, затем период. PDF позже.",
    "",
    "Водители — снимок CRM (период не режет список).",
    "Остальные типы фильтруются по дате за период.",
  ].join("\n");
  const kb: Btn[][] = [
    [btn("🚕 Водители", "SX|drivers")],
    [btn("🕐 Смены", "SX|shifts")],
    [btn("📲 Рег. new", "SX|regs_new")],
    [btn("✅ Входы existing", "SX|regs_existing")],
    [btn("🎁 Рефералы", "SX|referrals")],
    [staffSectionBack("f")],
  ];
  return [text, kb];
}

export function staffReportPeriodPage(kind: string): [string, Btn[][]] {
  const text = [
    `📊 Отчёт: <b>${esc(kind)}</b>`,
    "Период (МСК):",
  ].join("\n");
  const kb: Btn[][] = [
    [btn("Сегодня", `SXP|${kind}|1`)],
    [btn("7 дней", `SXP|${kind}|7`)],
    [btn("30 дней", `SXP|${kind}|30`)],
    [btn("⬅️ К типам", "SX")],
    [staffSectionBack("f")],
  ];
  return [text, kb];
}

export type ParkApplication = {
  id: string;
  telegram_id: number;
  status: string;
  full_name: string;
  yandex_phone: string;
  employment_type: string;
  selfemployed_phone: string | null;
  tax_system: string | null;
  id_doc_address: string | null;
  value_added_tax: boolean | null;
  license_number: string;
  license_country: string;
  license_issue: string;
  license_expiry: string;
  city: string | null;
  park_percent: number | null;
  car_brand?: string | null;
  car_model?: string | null;
  car_class?: string | null;
  created_at: string;
  referrer_staff_id?: string | null;
  referral_code_used?: string | null;
  start_payload?: string | null;
  driver_id?: string | null;
};

export async function staffAppsPage(
  sb: SupabaseClient,
  page: number,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  const { data, count } = await sb.from("jigit_park_applications")
    .select("*", { count: "exact" })
    .or("status.eq.pending,and(status.eq.approved,driver_id.is.null)")
    .order("created_at", { ascending: false })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  if (!data?.length) {
    return ["🆕 <b>Заявки в парк</b>\n\nНовых заявок нет.", [[staffSectionBack("q")]]];
  }
  const lines = [`🆕 <b>Заявки в парк</b> · стр. ${page + 1}`, ""];
  const kb: Btn[][] = [];
  for (const row of data as ParkApplication[]) {
    const emp = EMP_LABEL[row.employment_type] || row.employment_type;
    const city = row.city && row.city in CITY_LABEL
      ? CITY_LABEL[row.city as keyof typeof CITY_LABEL]
      : null;
    const pct = row.park_percent != null ? `${Number(row.park_percent)}%` : null;
    const extra = [city, pct].filter(Boolean).join(" · ");
    lines.push(`• ${esc(row.full_name)} · ${esc(row.yandex_phone)} · ${emp}` +
      (extra ? ` · ${esc(extra)}` : "") +
      (row.status === "approved" ? " · без профиля в Fleet" : ""));
    kb.push([btn(`ℹ️ ${String(row.full_name).slice(0, 28)}`, `SAI|${row.id}`)]);
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SA|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SA|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("q")]);
  return [lines.join("\n"), kb];
}

export async function staffAppCard(
  sb: SupabaseClient,
  appId: string,
): Promise<[string, Btn[][]]> {
  const { data } = await sb.from("jigit_park_applications").select("*").eq("id", appId).maybeSingle();
  if (!data) return ["Заявка не найдена.", [[btn("⬅️ К заявкам", "SA|0")]]];
  const row = data as ParkApplication;
  const emp = EMP_LABEL[row.employment_type] || row.employment_type;
  const cityLabel = row.city && row.city in CITY_LABEL
    ? CITY_LABEL[row.city as keyof typeof CITY_LABEL]
    : row.city;
  const text = [
    `🆕 <b>Заявка в парк</b>`,
    `Статус: <b>${esc(appStatusRu(row.status))}</b>` +
      (row.status === "approved" && row.driver_id ? " · профиль уже в парке" : "") +
      (row.status === "approved" && !row.driver_id ? " · в Fleet ещё не создан" : ""),
    `ФИО: <b>${esc(row.full_name)}</b>`,
    `Телефон Про: <b>${esc(row.yandex_phone)}</b>`,
    `Занятость: <b>${emp}</b>`,
    cityLabel ? `Город: <b>${esc(cityLabel)}</b>` : "",
    row.park_percent != null ? `Условия парка: <b>${Number(row.park_percent)}%</b>` : "",
    row.car_brand || row.car_model
      ? `Авто: <b>${esc([row.car_brand, row.car_model].filter(Boolean).join(" "))}</b>`
      : "",
    formatDriverCatalogClass(row),
    row.selfemployed_phone ? `Мой налог: ${esc(row.selfemployed_phone)}` : "",
    row.tax_system ? `Налогообложение: ${esc(row.tax_system)}` : "",
    row.id_doc_address ? `Адрес ИП: ${esc(row.id_doc_address)}` : "",
    row.value_added_tax != null ? `НДС: ${row.value_added_tax ? "да" : "нет"}` : "",
    `ВУ: ${esc(row.license_number)} · ${esc(row.license_country)}`,
    `ВУ даты: ${esc(row.license_issue)} — ${esc(row.license_expiry)}`,
    row.referral_code_used || row.referrer_staff_id
      ? `🎁 Реферал: код <code>${esc(row.referral_code_used || "—")}</code>` +
        (row.referrer_staff_id ? ` · staff <code>${esc(String(row.referrer_staff_id).slice(0, 8))}</code>` : "")
      : "🎁 Реферал: нет (зашли без ссылки)",
    `Telegram id: <code>${row.telegram_id}</code>`,
    `Создана: ${fmt(row.created_at)}`,
  ].filter(Boolean).join("\n");
  const kb: Btn[][] = [];
  // pending и approved без профиля — та же кнопка «В парк».
  // approved с driver_id тоже оставляет кнопку: повтор не создаёт второй профиль.
  if (row.status === "pending" || row.status === "approved") {
    const actions: Btn[] = [btn("✅ В парк", `SAA|${row.id}`)];
    if (row.status === "pending") actions.push(btn("❌ Отклонить", `SAR|${row.id}`));
    kb.push(actions);
    if (row.driver_id) kb.push([btn("🚕 Водитель", `SDI|${row.driver_id}`)]);
  }
  if (row.telegram_id) {
    kb.push([btn("💬 Отправить сообщение", `MSA|${row.id}`)]);
  }
  kb.push([btn("⬅️ К заявкам", "SA|0")]);
  return [text, kb];
}

async function driverLabel(sb: SupabaseClient, driverId: string): Promise<string> {
  const { data } = await sb.from("drivers")
    .select("last_name, first_name, middle_name, phone")
    .eq("id", driverId).maybeSingle();
  if (!data) return driverId.slice(0, 8);
  const name = [data.last_name, data.first_name, data.middle_name].filter(Boolean).join(" ") || "Без имени";
  const ph = data.phone ? ` · ${data.phone}` : "";
  return `${name}${ph}`;
}

export async function staffContractsPage(
  sb: SupabaseClient,
  status: "issued" | "requested",
  page: number,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  const { data, count } = await sb.from("jigit_contracts")
    .select("id, driver_id, full_name, status, issued_at, requested_at", { count: "exact" })
    .eq("status", status)
    .order(status === "issued" ? "issued_at" : "requested_at", { ascending: false })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  const title = status === "issued"
    ? "Договоры на подписи (ждут файл от админа)"
    : "Договоры запрошены (анкета)";
  if (!data?.length) {
    return [`📄 <b>${title}</b>\n\nСписок пуст.`, [[staffSectionBack("q")]]];
  }
  const lines = [
    `📄 <b>${title}</b> · стр. ${page + 1}`,
    status === "issued"
      ? "Подпишите PDF и <b>загрузите</b> файл в бота — только тогда водитель получит договор."
      : "",
    "",
  ].filter((x) => x !== undefined);
  const kb: Btn[][] = [];
  for (const row of data) {
    const label = row.full_name || await driverLabel(sb, row.driver_id);
    const when = row.issued_at || row.requested_at;
    lines.push(`• ${esc(label)}${when ? ` · ${fmt(when)}` : ""}`);
    kb.push([btn(`ℹ️ ${String(label).slice(0, 28)}`, `SCI|${row.driver_id}`)]);
    if (status === "issued") {
      kb.push([btn(`📤 Загрузить подписанный · ${String(label).slice(0, 18)}`, `SCU|${row.driver_id}`)]);
    }
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `${status === "issued" ? "SC" : "SCR"}|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `${status === "issued" ? "SC" : "SCR"}|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("q")]);
  return [lines.join("\n"), kb];
}

export async function markContractSignedWithFile(
  sb: SupabaseClient,
  driverId: string,
  fileId: string,
  fileName: string | null,
  staffTelegramId: number,
): Promise<{ ok: boolean; name?: string; telegramId?: number; error?: string }> {
  const { data: before } = await sb.from("jigit_contracts")
    .select("full_name, status, telegram_id")
    .eq("driver_id", driverId).maybeSingle();
  if (!before) return { ok: false, error: "Договор не найден" };
  if (before.status === "signed") return { ok: false, error: "Уже подписан" };
  if (before.status !== "issued" && before.status !== "requested") {
    return { ok: false, error: "Нельзя подписать в этом статусе" };
  }
  if (!fileId) return { ok: false, error: "Нет файла" };
  const { error } = await sb.from("jigit_contracts").update({
    status: "signed",
    signed_at: new Date().toISOString(),
    signed_file_id: fileId,
    signed_file_name: fileName,
    signed_by_telegram_id: staffTelegramId,
  }).eq("driver_id", driverId).in("status", ["requested", "issued"]);
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    name: before.full_name || undefined,
    telegramId: before.telegram_id ? Number(before.telegram_id) : undefined,
  };
}

export async function contractInfo(
  sb: SupabaseClient,
  driverId: string,
): Promise<[string, Btn[][]]> {
  const { data } = await sb.from("jigit_contracts").select("*").eq("driver_id", driverId).maybeSingle();
  if (!data) return ["Договор не найден.", [[btn("⬅️", "SCR|0")]]];
  const text = [
    `📄 <b>${esc(data.full_name || await driverLabel(sb, driverId))}</b>`,
    `Статус: <b>${data.status}</b>`,
    data.citizenship ? `Гражданство: ${esc(data.citizenship)}` : "",
    data.passport_number ? `Паспорт: ${esc(data.passport_number)}` : "",
    data.inn ? `ИНН: ${esc(data.inn)}` : "",
    data.address ? `Адрес: ${esc(data.address)}` : "",
    "",
    data.status === "issued"
      ? "Черновик ушёл сотрудникам. Подпишите и <b>загрузите PDF</b> — водитель получит файл только после загрузки."
      : data.status === "signed"
      ? `Подписан${data.signed_file_name ? `: ${esc(data.signed_file_name)}` : ""}.`
      : "Анкета ещё заполняется.",
  ].filter(Boolean).join("\n");
  const kb: Btn[][] = [];
  if (data.status === "issued" || data.status === "requested") {
    kb.push([btn("📤 Загрузить подписанный файл", `SCU|${driverId}`)]);
  }
  kb.push([btn("⬅️ К списку", data.status === "issued" ? "SC|0" : "SCR|0")]);
  return [text, kb];
}

export async function staffVpnPage(
  sb: SupabaseClient,
  page: number,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  const { data, count } = await sb.from("jigit_vpn")
    .select("id, driver_id, status, disabled_reason, price, next_charge_at", { count: "exact" })
    .eq("status", "disabled")
    .order("created_at", { ascending: false })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  if (!data?.length) {
    return ["🔐 <b>VPN · отключённые</b>\n\nСписок пуст.", [[staffSectionBack("q")]]];
  }
  const lines = [`🔐 <b>VPN · отключённые</b> · стр. ${page + 1}`, ""];
  for (const row of data) {
    const label = await driverLabel(sb, row.driver_id);
    lines.push(`• ${esc(label)}`);
    lines.push(`  ${esc(row.disabled_reason || "причина не указана")}`);
  }
  const kb: Btn[][] = [];
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SV|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SV|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("q")]);
  return [lines.join("\n"), kb];
}

export async function staffShiftsPage(
  sb: SupabaseClient,
  parkId: string,
  page: number,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  const { data, count } = await sb.from("shifts")
    .select("id, driver_id, price, started_at, min_end_at, status, charge_count, next_charge_at", { count: "exact" })
    .eq("park_id", parkId)
    .eq("status", "active")
    .order("started_at", { ascending: false })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  const lines = [
    `🕐 <b>Активные смены бота</b> · стр. ${page + 1}`,
    `Всего с включённой сменой: <b>${total}</b>`,
    "Водители, которые оплатили и включили смену в боте.",
    "Статусы Fleet — после «🔄 Синк» или точечного обновления.",
    "",
  ];
  const kb: Btn[][] = [
    [btn("🔄 Обновить статусы этих смен", "SHRF")],
    [btn("🟢 На линии live", "SW|0")],
  ];
  if (!data?.length) {
    lines.push("Список пуст — никто не включил смену через бота.");
  } else {
    const ids = data.map((r) => r.driver_id);
    const { data: drivers } = await sb.from("drivers")
      .select("id, last_name, first_name, middle_name, phone, current_status, work_status")
      .in("id", ids);
    const byId = new Map((drivers || []).map((d) => [d.id, d]));
    for (const row of data) {
      const d = byId.get(row.driver_id);
      const name = d
        ? [d.last_name, d.first_name, d.middle_name].filter(Boolean).join(" ") || "без имени"
        : await driverLabel(sb, row.driver_id);
      const charged = Math.max(0, Number(row.charge_count || 0));
      const canEnd = charged >= SHIFT_MIN_PAID_DAYS;
      const fleetSt = d?.current_status || "—";
      const online = FLEET_ONLINE.includes(fleetSt as typeof FLEET_ONLINE[number]) ? "🟢" : "⚫";
      lines.push(`• ${online} ${esc(name)} · ${esc(d?.phone || "—")}`);
      lines.push(
        `  смена ${Math.round(Number(row.price))} ₽/день · с ${fmt(row.started_at)}` +
          ` · оплачено ${charged}` +
          (charged < SHIFT_MIN_PAID_DAYS ? `/${SHIFT_MIN_PAID_DAYS}` : "") +
          (canEnd ? " · можно снять" : " · рано — force с карточки") +
          (row.next_charge_at ? ` · след. ${fmt(row.next_charge_at)}` : "") +
          ` · Fleet: <b>${esc(fleetSt)}</b>`,
      );
      kb.push([btn(`ℹ️ ${String(name).slice(0, 28)}`, `SDI|${row.driver_id}`)]);
      // End goes through driver-card confirm (SDE) so early force always needs ✅.
      kb.push([
        btn(
          canEnd
            ? `⛔ Снять · ${String(name).slice(0, 18)}`
            : `⛔ Force · ${String(name).slice(0, 18)}`,
          `SDE|${row.driver_id}`,
        ),
      ]);
    }
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SHB|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SHB|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("d")]);
  return [lines.join("\n"), kb];
}

/** Список водителей на условии Fleet «смена» (как импорт смен Интерсити 2), не «на линии». */
export async function staffShiftRosterPage(
  sb: SupabaseClient,
  parkId: string,
  page: number,
  drivers: Array<{
    id: string;
    last_name: string | null;
    first_name: string | null;
    middle_name: string | null;
    phone: string | null;
    work_status: string | null;
    rule_name: string;
  }>,
  summary: string,
): Promise<[string, Btn[][]]> {
  const from = Math.max(0, page) * PAGE;
  const total = drivers.length;
  const pageRows = drivers.slice(from, from + PAGE);
  const ids = pageRows.map((d) => d.id);
  const botByDriver = new Map<string, {
    id: string;
    price: number;
    started_at: string;
    min_end_at: string;
    charge_count: number;
    next_charge_at: string | null;
  }>();
  if (ids.length) {
    const { data } = await sb.from("shifts")
      .select("id, driver_id, price, started_at, min_end_at, charge_count, next_charge_at")
      .eq("park_id", parkId)
      .eq("status", "active")
      .in("driver_id", ids);
    for (const row of data || []) {
      botByDriver.set(String(row.driver_id), {
        id: String(row.id),
        price: Number(row.price),
        started_at: String(row.started_at),
        min_end_at: String(row.min_end_at),
        charge_count: Number(row.charge_count || 0),
        next_charge_at: row.next_charge_at ? String(row.next_charge_at) : null,
      });
    }
  }
  const lines = [
    `🕐 <b>Смены парка</b> · стр. ${Math.max(0, page) + 1}`,
    "Все водители на условии Fleet со словом «смена» (6 смена, 8 смена).",
    "Не только те, кто включил смену в боте, и не статус «на линии».",
    `Всего: <b>${total}</b>`,
    esc(summary),
    "",
  ];
  const kb: Btn[][] = [
    [btn("🔄 Обновить из Fleet", "SH|0")],
    [btn("🕐 Смены, включённые в боте", "SHB|0")],
  ];
  if (!pageRows.length) {
    lines.push("На условиях «смена» никого нет.");
  } else {
    for (const row of pageRows) {
      const name = [row.last_name, row.first_name, row.middle_name].filter(Boolean).join(" ") || "без имени";
      const bot = botByDriver.get(row.id);
      lines.push(`• ${esc(name)} · ${esc(row.phone || "—")}`);
      lines.push(
        `  ${esc(row.rule_name)} · ${esc(row.work_status || "—")}` +
          (bot ? ` · в боте ${Math.round(bot.price)} ₽/день` : ""),
      );
      kb.push([btn(`ℹ️ ${name.slice(0, 28)}`, `SDI|${row.id}`)]);
    }
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SH|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SH|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("d")]);
  return [lines.join("\n"), kb];
}

/**
 * Водители «на линии» = free / busy / in_order / in_order_free / in_order_busy
 * (как счётчик online в диспетчерской; не весь work_status=working).
 * Предпочтительно передать live из Fleet; иначе — снимок CRM.
 */
export async function staffWorkingPage(
  sb: SupabaseClient,
  parkId: string,
  page: number,
  live?: OnlineLiveMeta | null,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  let rows: OnlineDriverRow[] = [];
  let source: "fleet" | "crm" = "crm";
  let fetchedAt: string | null = null;
  let scanned: number | undefined;

  if (live?.rows) {
    rows = sortOnlineDrivers(live.rows);
    source = live.source;
    fetchedAt = live.fetchedAt;
    scanned = live.scanned;
  } else {
    const { data } = await sb.from("drivers")
      .select("id, last_name, first_name, middle_name, phone, current_status, balance, car, car_number")
      .eq("park_id", parkId)
      .in("current_status", [...FLEET_ONLINE])
      .order("last_name", { ascending: true });
    rows = sortOnlineDrivers((data || []) as OnlineDriverRow[]);
    source = "crm";
  }

  const by = live?.byStatus ?? summarizeOnline(rows);
  const total = rows.length;
  const pageRows = rows.slice(from, from + PAGE);
  const when = fetchedAt ? fmt(fetchedAt) : null;
  const lines = [
    `🟢 <b>На линии (Яндекс online)</b> · стр. ${page + 1}`,
    `Всего: <b>${total}</b>` +
      ` · свободен <b>${by.free}</b> · занят <b>${by.busy}</b> · на заказе <b>${onlineOnOrder(by)}</b>`,
    "Как «на линии» в диспетчерской: free / busy / in_order_free / in_order_busy",
    "(не весь work_status=working и не только «выполняют заказ»).",
    source === "fleet"
      ? `Источник: <b>live Fleet</b>${when ? ` · ${when}` : ""}${scanned != null ? ` · профилей ${scanned}` : ""}.`
      : "Источник: <b>CRM</b> (может отставать) — нажмите «🔄 Live из Fleet».",
    "",
  ];
  const kb: Btn[][] = [
    [btn("🔄 Live из Fleet", "SWL|0")],
    [btn("🔄 Полный синк водителей", "SSY")],
    [btn("🕐 Смены бота", "SH|0")],
  ];
  if (!pageRows.length) {
    lines.push(
      source === "fleet"
        ? "Сейчас никого online по Fleet."
        : "В CRM никого online. Нажмите «🔄 Live из Fleet».",
    );
  } else {
    for (const row of pageRows) {
      const name = [row.last_name, row.first_name, row.middle_name].filter(Boolean).join(" ") || "без имени";
      const online = row.current_status || "—";
      const car = [row.car, row.car_number].filter(Boolean).join(" · ");
      lines.push(`• ${esc(name)} · ${esc(row.phone || "—")} · <b>${esc(online)}</b>`);
      if (car) lines.push(`  ${esc(car)}`);
      kb.push([btn(`ℹ️ ${String(name).slice(0, 28)}`, `SDI|${row.id}`)]);
    }
  }
  const nav: Btn[] = [];
  // SW|/SWL| в index.ts каждый раз делает live Fleet, затем эту страницу.
  if (page > 0) nav.push(btn("⬅️", `SW|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SW|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([staffSectionBack("d")]);
  return [lines.join("\n"), kb];
}

export async function staffEndShift(
  sb: SupabaseClient,
  shiftId: string,
  opts?: { reason?: string; force?: boolean },
): Promise<{ ok: boolean; error?: string; driver_id?: string; charge_count?: number; forced?: boolean }> {
  const { data: cur, error: curErr } = await sb.from("shifts")
    .select("id, driver_id, charge_count, status")
    .eq("id", shiftId)
    .eq("status", "active")
    .maybeSingle();
  if (curErr) return { ok: false, error: curErr.message };
  if (!cur) return { ok: false, error: "Смена не найдена или уже снята" };
  const charged = Math.max(0, Number(cur.charge_count || 0));
  const early = charged < SHIFT_MIN_PAID_DAYS;
  if (early && !opts?.force) {
    return {
      ok: false,
      error: `Рано снимать: оплачено ${charged}/${SHIFT_MIN_PAID_DAYS}. Нужен force с подтверждением.`,
      driver_id: cur.driver_id ? String(cur.driver_id) : undefined,
      charge_count: charged,
    };
  }
  const reason = opts?.reason ||
    (early ? "сотрудник снял принудительно (<6 дн.)" : "сотрудник снял");
  const { data, error } = await sb.from("shifts").update({
    status: "ended",
    ended_at: new Date().toISOString(),
    ended_reason: reason,
    next_charge_at: null,
    error: early
      ? "завершена сотрудником force (бот Джигит)"
      : "завершена сотрудником (бот Джигит)",
  }).eq("id", shiftId).eq("status", "active").select("id, driver_id, charge_count").maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Смена не найдена или уже снята" };
  return {
    ok: true,
    driver_id: data.driver_id ? String(data.driver_id) : undefined,
    charge_count: Math.max(0, Number(data.charge_count || charged)),
    forced: early,
  };
}

/** End active bot shift by driver id (staff card confirm). Always force-capable. */
export async function staffEndShiftByDriver(
  sb: SupabaseClient,
  parkId: string,
  driverId: string,
): Promise<{ ok: boolean; error?: string; driver_id?: string; charge_count?: number; forced?: boolean }> {
  const { data: shift } = await sb.from("shifts")
    .select("id")
    .eq("park_id", parkId)
    .eq("driver_id", driverId)
    .eq("status", "active")
    .maybeSingle();
  if (!shift?.id) return { ok: false, error: "Активной смены нет" };
  return staffEndShift(sb, String(shift.id), { force: true });
}

export async function staffPricesPage(
  sb: SupabaseClient,
): Promise<[string, Btn[][]]> {
  const { data } = await sb.from("jigit_shift_class_prices").select("car_class, price, updated_at");
  const byClass = new Map((data || []).map((r) => [r.car_class as CarClass, r]));
  const lines = [
    "💰 <b>Цены смен по классу авто</b>",
    "Водитель выбирает авто → цена берётся по классу (эконом…ультима).",
    "",
  ];
  const kb: Btn[][] = [];
  for (const cls of CAR_CLASSES) {
    const row = byClass.get(cls);
    const label = CAR_CLASS_LABEL[cls];
    if (row) {
      const price = Math.round(Number(row.price)).toLocaleString("ru-RU").replace(/,/g, " ");
      lines.push(`• <b>${label}</b> — ${price} ₽`);
      kb.push([btn(`✏️ ${label} · ${price} ₽`, `SPE|${cls}`)]);
    } else {
      lines.push(`• <b>${label}</b> — не задана`);
      kb.push([btn(`➕ ${label} · задать`, `SPE|${cls}`)]);
    }
  }
  kb.push([staffSectionBack("f")]);
  return [lines.join("\n"), kb];
}

export async function setClassPrice(
  sb: SupabaseClient,
  carClass: CarClass,
  price: number,
  telegramId: number,
): Promise<{ ok: boolean; error?: string }> {
  if (!CAR_CLASSES.includes(carClass)) return { ok: false, error: "Неизвестный класс" };
  if (!(price > 0) || !Number.isFinite(price)) return { ok: false, error: "Цена должна быть > 0" };
  const { error } = await sb.from("jigit_shift_class_prices").upsert({
    car_class: carClass,
    price,
    updated_at: new Date().toISOString(),
    updated_by_telegram_id: telegramId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function buildShiftReport(
  sb: SupabaseClient,
  parkId: string,
  windowHours = 12,
): Promise<string> {
  const since = new Date(Date.now() - windowHours * 3600_000).toISOString();
  const [{ count: active }, { data: ended }] = await Promise.all([
    sb.from("shifts").select("id", { count: "exact", head: true }).eq("park_id", parkId).eq("status", "active"),
    sb.from("shifts")
      .select("driver_id, ended_at, ended_reason, error, price")
      .eq("park_id", parkId)
      .eq("status", "ended")
      .gte("ended_at", since)
      .order("ended_at", { ascending: false })
      .limit(40),
  ]);
  const when = new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date()).replace(",", "");
  const lines = [
    `📊 <b>Смены · Джигит</b>`,
    `⏰ ${when} (МСК) · окно ${windowHours} ч`,
    "",
    `🟢 Сейчас на смене: <b>${active ?? 0}</b>`,
    `⛔ Отключилось: <b>${ended?.length ?? 0}</b>`,
  ];
  if (ended?.length) {
    lines.push("");
    const byReason = new Map<string, number>();
    for (const row of ended) {
      const reason = row.ended_reason || row.error || "не указано";
      byReason.set(reason, (byReason.get(reason) || 0) + 1);
    }
    lines.push("<b>Почему отключились:</b>");
    for (const [reason, n] of byReason) {
      lines.push(`• ${esc(reason)} — ${n}`);
    }
    lines.push("", "<b>Кто:</b>");
    for (const row of ended.slice(0, 15)) {
      const label = await driverLabel(sb, row.driver_id);
      const reason = row.ended_reason || row.error || "—";
      const at = row.ended_at ? fmt(row.ended_at) : "—";
      lines.push(`• ${esc(label)} · ${at} · ${esc(reason)}`);
    }
    if (ended.length > 15) lines.push(`… ещё ${ended.length - 15}`);
  }
  return lines.join("\n");
}

export async function listStaffTelegramIds(sb: SupabaseClient): Promise<number[]> {
  const { data } = await sb.from("jigit_staff")
    .select("telegram_id")
    .eq("active", true)
    .not("telegram_id", "is", null);
  return (data || [])
    .map((r) => Number(r.telegram_id))
    .filter((id) => Number.isFinite(id) && id > 0);
}

export async function staffTeamPage(
  sb: SupabaseClient,
  me: Staff,
): Promise<[string, Btn[][]]> {
  const { data } = await sb.from("jigit_staff")
    .select("id, telegram_id, phone, role, active, note")
    .eq("active", true)
    .order("created_at", { ascending: true });
  const lines = [
    "👥 <b>Сотрудники бота</b>",
    "Whitelist: Telegram id и/или телефон (как TELEGRAM_CHAT_ID у balance-бота).",
    "Bootstrap: private.settings → <code>jigit_staff_telegram_ids</code>, <code>jigit_staff_phones</code>.",
    "",
  ];
  const kb: Btn[][] = [];
  for (const s of data || []) {
    const who = s.telegram_id ? `tg:${s.telegram_id}` : "";
    const ph = s.phone ? `tel:${s.phone}` : "";
    lines.push(`• <b>${s.role}</b> ${esc([who, ph].filter(Boolean).join(" · ") || shortId(s.id))}`);
    if (me.role === "owner" && s.id !== me.id) {
      kb.push([btn(`🗑 Убрать ${s.telegram_id || s.phone || shortId(s.id)}`.slice(0, 40), `STR|${s.id}`)]);
    }
  }
  if (!data?.length) lines.push("Пока никого нет — добавьте или пропишите bootstrap в settings.");
  kb.push([btn("➕ Добавить (id или телефон)", "STA")]);
  if (me.role === "owner") kb.push([btn("➕ Добавить владельца", "STAO")]);
  kb.push([btn("⬅️ Админ", "S")]);
  return [lines.join("\n"), kb];
}

export async function addStaffMember(
  sb: SupabaseClient,
  me: Staff,
  raw: string,
  asOwner: boolean,
): Promise<{ ok: boolean; error?: string; label?: string }> {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Пустое значение" };
  if (asOwner && me.role !== "owner") return { ok: false, error: "Только владелец может добавлять владельцев" };

  const role = asOwner ? "owner" : "manager";
  const rawLower = text.toLowerCase().trim();
  // tg:123 — явно Telegram id; 10–11 цифр / «+…» — телефон; иначе чистое число — Telegram id
  let asTelegramId: number | null = null;
  const pkGuess = phoneKey(text);
  if (rawLower.startsWith("tg:")) {
    const n = rawLower.slice(3).replace(/\D/g, "");
    if (!n) return { ok: false, error: "После tg: нужен числовой id" };
    asTelegramId = Number(n);
  } else if (/^\d+$/.test(rawLower) && !(pkGuess.length === 10 && (rawLower.length === 10 || rawLower.length === 11))) {
    asTelegramId = Number(rawLower);
  }

  if (asTelegramId != null) {
    const tid = asTelegramId;
    const { error } = await sb.from("jigit_staff").upsert({
      telegram_id: tid,
      role,
      active: true,
      note: `added by tg:${me.telegram_id}`,
      created_by_telegram_id: me.telegram_id,
    }, { onConflict: "telegram_id" });
    if (error) return { ok: false, error: error.message };
    await sb.from("jigit_staff").update({ active: true, role }).eq("telegram_id", tid);
    return { ok: true, label: `tg:${tid} (${role})` };
  }

  const pk = phoneKey(text);
  if (!pk) {
    return { ok: false, error: "Нужен телефон или Telegram id (числом / tg:123)" };
  }

  const { data: existing } = await sb.from("jigit_staff").select("id").eq("phone_key", pk).maybeSingle();
  if (existing) {
    const { error } = await sb.from("jigit_staff").update({
      active: true, role, phone: text, phone_key: pk,
      note: `added by tg:${me.telegram_id}`,
    }).eq("id", existing.id);
    if (error) return { ok: false, error: error.message };
    return { ok: true, label: `tel:…${pk} (${role})` };
  }
  const { error } = await sb.from("jigit_staff").insert({
    phone: text,
    phone_key: pk,
    role,
    active: true,
    note: `added by tg:${me.telegram_id}`,
    created_by_telegram_id: me.telegram_id,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, label: `tel:…${pk} (${role})` };
}

export async function removeStaffMember(
  sb: SupabaseClient,
  me: Staff,
  staffId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (me.role !== "owner") return { ok: false, error: "Убирать может только владелец" };
  if (staffId === me.id) return { ok: false, error: "Нельзя убрать себя" };
  const { data: target } = await sb.from("jigit_staff").select("role").eq("id", staffId).maybeSingle();
  if (!target) return { ok: false, error: "Не найден" };
  const { error } = await sb.from("jigit_staff").update({ active: false }).eq("id", staffId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function notifyDriverSigned(
  sendFn: (chat: number, text: string, markup?: unknown) => Promise<unknown>,
  sb: SupabaseClient,
  driverId: string,
) {
  const { data } = await sb.from("jigit_contracts").select("telegram_id, full_name").eq("driver_id", driverId).maybeSingle();
  if (data?.telegram_id) {
    await sendFn(Number(data.telegram_id),
      `✅ Договор <b>${esc(data.full_name || "")}</b> подписан администратором.\n` +
      "Ниже — файл, загруженный в бота. Смена и VPN доступны в кабинете.");
  }
}
