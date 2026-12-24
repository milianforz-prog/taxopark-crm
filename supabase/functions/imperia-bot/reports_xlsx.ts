/** Генерация xlsx-отчётов для админки парка «Империя». */ import * as XLSX from "npm:xlsx@0.18.5";
import { SB_ROW_PAGE } from "./staff.ts";
export const REPORT_KIND_LABEL = {
  drivers: "Водители",
  shifts: "Смены",
  regs_new: "Рег. new",
  regs_existing: "Входы existing",
  referrals: "Рефералы"
};
export const REPORT_PERIOD_LABEL = {
  "1": "сегодня",
  "7": "7 дней",
  "30": "30 дней"
};
const TZ = "Europe/Moscow";
function periodStart(period) {
  const now = new Date();
  // «сегодня» — с 00:00 МСК
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const dayKey = fmt.format(now); // YYYY-MM-DD
  const moscowMidnightUtc = Date.parse(`${dayKey}T00:00:00+03:00`);
  if (period === "1") return new Date(moscowMidnightUtc);
  const days = period === "7" ? 7 : 30;
  return new Date(moscowMidnightUtc - (days - 1) * 86400_000);
}
function aoaToBook(sheetName, rows) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const out = XLSX.write(wb, {
    type: "array",
    bookType: "xlsx"
  });
  return new Uint8Array(out);
}
async function fetchAll(loadPage) {
  const all = [];
  for(let from = 0;; from += SB_ROW_PAGE){
    const page = await loadPage(from, from + SB_ROW_PAGE - 1);
    all.push(...page);
    if (page.length < SB_ROW_PAGE) break;
  }
  return all;
}
function driverName(d) {
  return [
    d.last_name,
    d.first_name,
    d.middle_name
  ].filter(Boolean).join(" ") || "";
}
export async function buildReportXlsx(sb, parkId, kind, period) {
  const since = periodStart(period);
  const sinceIso = since.toISOString();
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date()).replace(/-/g, "");
  if (kind === "drivers") {
    const drivers = await fetchAll(async (from, to)=>{
      const { data, error } = await sb.from("drivers").select("id, last_name, first_name, middle_name, phone, work_status, current_status, balance, park_percent, city, hire_date, car, car_number").eq("park_id", parkId).order("last_name", {
        ascending: true
      }).range(from, to);
      if (error) throw new Error(error.message);
      return data || [];
    });
    const tgByDriver = new Map();
    const tgRows = await fetchAll(async (from, to)=>{
      const { data, error } = await sb.from("imperia_telegram").select("driver_id, path, linked_at, telegram_id").order("linked_at", {
        ascending: false
      }).range(from, to);
      if (error) throw new Error(error.message);
      return data || [];
    });
    for (const row of tgRows){
      const id = String(row.driver_id || "");
      if (!id || tgByDriver.has(id)) continue;
      tgByDriver.set(id, {
        path: row.path ?? null,
        linked_at: row.linked_at ?? null,
        telegram_id: Number(row.telegram_id)
      });
    }
    const vpnByDriver = new Map();
    const vpnRows = await fetchAll(async (from, to)=>{
      const { data, error } = await sb.from("imperia_vpn").select("driver_id, status").range(from, to);
      if (error) throw new Error(error.message);
      return data || [];
    });
    for (const row of vpnRows){
      vpnByDriver.set(String(row.driver_id), String(row.status || ""));
    }
    const shiftActive = new Set();
    const shiftRows = await fetchAll(async (from, to)=>{
      const { data, error } = await sb.from("shifts").select("driver_id").eq("park_id", parkId).eq("status", "active").range(from, to);
      if (error) throw new Error(error.message);
      return data || [];
    });
    for (const row of shiftRows)shiftActive.add(String(row.driver_id));
    const aoa = [
      [
        "ФИО",
        "Телефон",
        "Статус работы",
        "Online",
        "path",
        "%",
        "Город",
        "Баланс",
        "TG id",
        "Смена бота",
        "VPN",
        "Привязка TG",
        "hire_date",
        "Авто"
      ]
    ];
    for (const d of drivers){
      const tg = tgByDriver.get(String(d.id));
      aoa.push([
        driverName(d),
        d.phone || "",
        d.work_status || "",
        d.current_status || "",
        tg?.path || "",
        d.park_percent ?? "",
        d.city || "",
        Number(d.balance || 0),
        tg?.telegram_id || "",
        shiftActive.has(String(d.id)) ? "active" : "",
        vpnByDriver.get(String(d.id)) || "",
        tg?.linked_at || "",
        d.hire_date || "",
        [
          d.car,
          d.car_number
        ].filter(Boolean).join(" · ")
      ]);
    }
    const bytes = aoaToBook("drivers", aoa);
    return {
      bytes,
      filename: `imperia_drivers_${stamp}.xlsx`,
      rows: aoa.length - 1
    };
  }
  if (kind === "shifts") {
    const shifts = await fetchAll(async (from, to)=>{
      const { data, error } = await sb.from("shifts").select("id, driver_id, status, price, started_at, ended_at, ended_reason, charge_count, next_charge_at, last_charged_at, error").eq("park_id", parkId).gte("started_at", sinceIso).order("started_at", {
        ascending: false
      }).range(from, to);
      if (error) throw new Error(error.message);
      return data || [];
    });
    const ids = [
      ...new Set(shifts.map((s)=>String(s.driver_id)))
    ];
    const driversById = new Map();
    for(let i = 0; i < ids.length; i += 200){
      const chunk = ids.slice(i, i + 200);
      const { data, error } = await sb.from("drivers").select("id, last_name, first_name, middle_name, phone").in("id", chunk);
      if (error) throw new Error(error.message);
      for (const d of data || []){
        driversById.set(String(d.id), {
          name: driverName(d),
          phone: d.phone || ""
        });
      }
    }
    const aoa = [
      [
        "Водитель",
        "Телефон",
        "Статус",
        "Цена/день",
        "Старт",
        "Конец",
        "Оплачено N",
        "След. списание",
        "Причина снятия",
        "Ошибка"
      ]
    ];
    for (const s of shifts){
      const d = driversById.get(String(s.driver_id));
      aoa.push([
        d?.name || s.driver_id,
        d?.phone || "",
        s.status || "",
        Number(s.price || 0),
        s.started_at || "",
        s.ended_at || "",
        Number(s.charge_count || 0),
        s.next_charge_at || "",
        s.ended_reason || "",
        s.error || ""
      ]);
    }
    const bytes = aoaToBook("shifts", aoa);
    return {
      bytes,
      filename: `imperia_shifts_${period}d_${stamp}.xlsx`,
      rows: aoa.length - 1
    };
  }
  if (kind === "regs_new" || kind === "regs_existing") {
    const path = kind === "regs_new" ? "new" : "existing";
    const links = await fetchAll(async (from, to)=>{
      const { data, error } = await sb.from("imperia_telegram").select("telegram_id, driver_id, phone, path, linked_at").eq("path", path).gte("linked_at", sinceIso).order("linked_at", {
        ascending: false
      }).range(from, to);
      if (error) throw new Error(error.message);
      return data || [];
    });
    const ids = [
      ...new Set(links.map((l)=>String(l.driver_id)))
    ];
    const driversById = new Map();
    for(let i = 0; i < ids.length; i += 200){
      const chunk = ids.slice(i, i + 200);
      const { data, error } = await sb.from("drivers").select("id, last_name, first_name, middle_name, phone, work_status, park_id").eq("park_id", parkId).in("id", chunk);
      if (error) throw new Error(error.message);
      for (const d of data || [])driversById.set(String(d.id), d);
    }
    let feesByDriver = new Map();
    let appsByDriver = new Map();
    if (kind === "regs_new") {
      const fees = await fetchAll(async (from, to)=>{
        const { data, error } = await sb.from("imperia_connect_fees").select("driver_id, status, amount, referrer_staff_id").range(from, to);
        if (error) throw new Error(error.message);
        return data || [];
      });
      const staffIds = [
        ...new Set(fees.map((f)=>f.referrer_staff_id).filter(Boolean).map(String))
      ];
      const staffCode = new Map();
      if (staffIds.length) {
        const { data } = await sb.from("imperia_staff").select("id, referral_code, note, phone").in("id", staffIds);
        for (const s of data || []){
          staffCode.set(String(s.id), s.referral_code || s.note || s.phone || String(s.id));
        }
      }
      for (const f of fees){
        feesByDriver.set(String(f.driver_id), {
          status: String(f.status),
          amount: Number(f.amount || 0),
          referrer: f.referrer_staff_id ? staffCode.get(String(f.referrer_staff_id)) || "" : ""
        });
      }
      const apps = await fetchAll(async (from, to)=>{
        const { data, error } = await sb.from("imperia_park_applications").select("driver_id, created_at, status, referral_code_used").not("driver_id", "is", null).range(from, to);
        if (error) throw new Error(error.message);
        return data || [];
      });
      for (const a of apps){
        if (!a.driver_id) continue;
        appsByDriver.set(String(a.driver_id), {
          created_at: a.created_at || "",
          status: a.status || "",
          code: a.referral_code_used || ""
        });
      }
    }
    const aoa = kind === "regs_new" ? [
      [
        "ФИО",
        "Телефон",
        "Статус CRM",
        "TG id",
        "linked_at",
        "Заявка",
        "Код реф.",
        "Плата 3000",
        "Сумма",
        "Реферер"
      ]
    ] : [
      [
        "ФИО",
        "Телефон",
        "Статус CRM",
        "TG id",
        "linked_at"
      ]
    ];
    for (const link of links){
      const d = driversById.get(String(link.driver_id));
      if (!d) continue;
      if (kind === "regs_new") {
        const fee = feesByDriver.get(String(link.driver_id));
        const app = appsByDriver.get(String(link.driver_id));
        aoa.push([
          driverName(d),
          d.phone || link.phone || "",
          d.work_status || "",
          link.telegram_id,
          link.linked_at || "",
          app ? `${app.status} ${app.created_at}` : "",
          app?.code || "",
          fee?.status || "",
          fee?.amount ?? "",
          fee?.referrer || ""
        ]);
      } else {
        aoa.push([
          driverName(d),
          d.phone || link.phone || "",
          d.work_status || "",
          link.telegram_id,
          link.linked_at || ""
        ]);
      }
    }
    const bytes = aoaToBook(path, aoa);
    return {
      bytes,
      filename: `imperia_${kind}_${period}d_${stamp}.xlsx`,
      rows: aoa.length - 1
    };
  }
  // referrals: payouts (pending + paid), не только ledger
  const payouts = await fetchAll(async (from, to)=>{
    const { data, error } = await sb.from("imperia_referral_payouts").select("id, staff_id, amount, status, driver_id, application_id, connect_fee_id, note, created_at, paid_at").gte("created_at", sinceIso).order("created_at", {
      ascending: false
    }).range(from, to);
    if (error) throw new Error(error.message);
    return data || [];
  });
  const staffIds = [
    ...new Set(payouts.map((r)=>String(r.staff_id)))
  ];
  const driverIds = [
    ...new Set(payouts.map((r)=>String(r.driver_id || "")).filter(Boolean))
  ];
  const staffById = new Map();
  if (staffIds.length) {
    const { data } = await sb.from("imperia_staff").select("id, referral_code, phone, note, bonus_balance").in("id", staffIds);
    for (const s of data || []){
      staffById.set(String(s.id), {
        code: s.referral_code || "",
        phone: s.phone || "",
        note: s.note || "",
        balance: Number(s.bonus_balance || 0)
      });
    }
  }
  const driversById = new Map();
  for(let i = 0; i < driverIds.length; i += 200){
    const chunk = driverIds.slice(i, i + 200);
    const { data } = await sb.from("drivers").select("id, last_name, first_name, middle_name, phone").eq("park_id", parkId).in("id", chunk);
    for (const d of data || []){
      driversById.set(String(d.id), {
        name: driverName(d),
        phone: d.phone || ""
      });
    }
  }
  const aoa = [
    [
      "Дата создания",
      "Дата оплаты",
      "Статус",
      "Сотрудник",
      "Код",
      "Тел. сотр.",
      "Сумма",
      "Бонусный баланс сейчас",
      "Водитель",
      "Тел. водителя",
      "connect_fee_id",
      "note"
    ]
  ];
  for (const row of payouts){
    const st = staffById.get(String(row.staff_id));
    const dr = row.driver_id ? driversById.get(String(row.driver_id)) : null;
    const statusRu = row.status === "paid" ? "оплачено" : row.status === "pending" ? "в ожидании" : String(row.status || "");
    aoa.push([
      row.created_at || "",
      row.paid_at || "",
      statusRu,
      st?.note || st?.phone || row.staff_id,
      st?.code || "",
      st?.phone || "",
      Number(row.amount || 0),
      st?.balance ?? "",
      dr?.name || row.driver_id || "",
      dr?.phone || "",
      row.connect_fee_id || "",
      row.note || ""
    ]);
  }
  const bytes = aoaToBook("referrals", aoa);
  return {
    bytes,
    filename: `imperia_referrals_${period}d_${stamp}.xlsx`,
    rows: aoa.length - 1
  };
}
