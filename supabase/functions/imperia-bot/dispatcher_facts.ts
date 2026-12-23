const CLASS_LABEL = {
  econom: "Эконом",
  comfort: "Комфорт",
  comfort_plus: "Комфорт+",
  business: "Бизнес",
  premier: "Премьер",
  ultima: "Ультима"
};
function norm(body) {
  return String(body || "").toLowerCase().replace(/ё/g, "е");
}
export function factTopic(body) {
  const s = norm(body);
  if (/экспресс|express|доставк|курьер/.test(s)) return "express";
  if (/бонус|пригла|реферал/.test(s)) return "bonus";
  if (/верн|возвр|списа|переплат|сняли|удерж/.test(s)) return "charge";
  if (/тариф|класс|комфорт|эконом|бизнес|категори/.test(s)) return "tariff";
  return "";
}
function stamp(iso) {
  const d = new Date(Date.parse(iso) + 3 * 3600000);
  return String(d.getUTCDate()).padStart(2, "0") + "." + String(d.getUTCMonth() + 1).padStart(2, "0") + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
function money(n) {
  return Number(n).toFixed(2).replace(".", ",");
}
async function listCharges(fleet, park, driverId) {
  const until = new Date();
  const from = new Date(until.getTime() - 10 * 86400000);
  const resp = await fleet(park, "/v2/parks/driver-profiles/transactions/list", {
    query: {
      park: {
        id: park.fleet_park_id,
        driver_profile: {
          id: driverId
        },
        transaction: {
          event_at: {
            from: from.toISOString(),
            to: until.toISOString()
          }
        }
      }
    },
    limit: 200
  });
  return Array.isArray(resp?.transactions) ? resp.transactions : [];
}
export async function factAnswer(opts) {
  const topic = factTopic(opts.body);
  if (!topic || !opts.driverId) return "";
  const lines = [];
  if (topic === "charge") {
    const tx = await listCharges(opts.fleet, opts.park, opts.driverId);
    const rows = tx.filter((t)=>Number(t.amount) < 0 && /смена|списание/i.test(String(t.description || ""))).sort((a, b)=>Date.parse(a.event_at) - Date.parse(b.event_at));
    if (!rows.length) lines.push("За последние 10 дней списаний смены в Fleet не видно.");
    else {
      lines.push("Списания за последние 10 дней:");
      for (const row of rows.slice(-8)) lines.push(stamp(row.event_at) + " МСК — " + money(-Number(row.amount)) + " ₽, " + String(row.description || "списание"));
    }
    const credits = tx.filter((t)=>Number(t.amount) > 0 && /возврат|бонус|перевод от партнера/i.test(String(t.description || "") + " " + String(t.category_name || "")));
    if (credits.length) {
      const last = credits.sort((a, b)=>Date.parse(b.event_at) - Date.parse(a.event_at))[0];
      lines.push("Последнее зачисление: " + stamp(last.event_at) + " МСК, +" + money(last.amount) + " ₽.");
    }
    lines.push("Возврат сам не делаю. Если повторное списание подтвердит сотрудник, верну только указанную сумму и только если она совпадает с непогашенным повтором.");
  }
  if (topic === "tariff" || topic === "express") {
    const { data: driver } = await opts.db.from("drivers").select("car_class").eq("id", opts.driverId).eq("park_id", opts.park.id).maybeSingle();
    const { data: shift } = await opts.db.from("shifts").select("price,status").eq("driver_id", opts.driverId).eq("park_id", opts.park.id).eq("status", "active").maybeSingle();
    const cls = CLASS_LABEL[driver?.car_class] || driver?.car_class || "не указан";
    lines.push("В парке сейчас класс «" + cls + "».");
    if (shift?.price) lines.push("Активная смена стоит " + money(shift.price) + " ₽ в день.");
    else lines.push("Активной смены сейчас нет.");
    if (opts.car) {
      const cats = (opts.car.category || []).join(", ") || "не указаны";
      lines.push("Машина " + [
        opts.car.brand,
        opts.car.model,
        opts.car.number
      ].filter(Boolean).join(" ") + ". Категории: " + cats + ".");
      if (topic === "express") {
        const on = (opts.car.category || []).some((c)=>/express|express_/i.test(String(c)) || String(c).toLowerCase() === "express");
        lines.push(on ? "Экспресс на этой машине уже есть." : "Экспресс на этой машине сейчас не включён.");
        lines.push("Подключение Экспресса без подтверждения сотрудника не делаю. Класс и цена смены от этого ответа не меняются.");
      }
    } else if (topic === "express") {
      lines.push("Привязанную машину в Fleet сейчас не вижу. Экспресс без подтверждения сотрудника не подключаю.");
    }
    if (topic === "tariff") lines.push("Класс и тариф меняются только после подтверждения сотрудника.");
  }
  if (topic === "bonus") {
    if (!opts.referralTable) lines.push("Отдельной таблицы реферальных бонусов у этого парка нет. Начисление без проверки сотрудника не делаю.");
    else {
      const { data, error } = await opts.db.from(opts.referralTable).select("status, amount, paid_at").eq("inviter_driver_id", opts.driverId).limit(500);
      if (error) lines.push("Реферальные начисления сейчас не прочитались. Бонус сам не начисляю.");
      else {
        const rows = data || [];
        const paid = rows.filter((r)=>r.status === "paid");
        const waiting = rows.filter((r)=>r.status === "approved" || r.status === "pending");
        const sum = paid.reduce((n, r)=>n + (Number(r.amount) || 0), 0);
        lines.push("Приглашено записей: " + rows.length + ". Выплачено: " + paid.length + " на " + money(sum) + " ₽. Ждут выплаты: " + waiting.length + ".");
        lines.push("Новый бонус без проверки сотрудника не начисляю.");
      }
    }
  }
  return lines.join("\n");
}
