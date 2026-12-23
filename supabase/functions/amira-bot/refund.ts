const MONTHS = {
  января: 1,
  январ: 1,
  февраля: 2,
  феврал: 2,
  марта: 3,
  апреля: 4,
  апрел: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  август: 8,
  сентября: 9,
  сентябр: 9,
  октября: 10,
  октябр: 10,
  ноября: 11,
  ноябр: 11,
  декабря: 12,
  декабр: 12
};
export function isRefundRequest(body) {
  const x = String(body || "").toLowerCase().replace(/ё/g, "е");
  const ask = /верн|возврат|возмест|кайтар|кайтарып|баргардон|qaytar|qaytarib/.test(x);
  const charge = /спис|снял|сним|смен|деньг|два раза|2 раза|повтор/.test(x);
  return ask && charge;
}
export function requestedAmount(body) {
  const x = String(body || "").toLowerCase().replace(/ё/g, "е").replace(/\u00a0/g, " ");
  const found = [];
  const money = x.matchAll(/(\d{2,5})(?:[.,]\d{1,2})?\s*(?:₽|руб(?:лей|ля|ль)?|р\b)/g);
  for (const m of money) found.push(Number(m[1]));
  const asked = x.match(/(?:верн\w*|возврат\w*|возмест\w*)\D{0,28}(\d{2,5})(?:[.,]\d{1,2})?/);
  if (asked) found.push(Number(asked[1]));
  const uniq = [...new Set(found.filter((n)=>Number.isFinite(n) && n >= 50 && n <= 20000))];
  return uniq.length === 1 ? uniq[0] : null;
}
export function requestedDay(body) {
  const x = String(body || "").toLowerCase().replace(/ё/g, "е");
  const named = x.match(/(\d{1,2})\s*(января|январ|февраля|феврал|марта|апреля|апрел|мая|июня|июля|августа|август|сентября|сентябр|октября|октябр|ноября|ноябр|декабря|декабр)/);
  if (named) return {
    day: Number(named[1]),
    month: MONTHS[named[2]]
  };
  const dotted = x.match(/(\d{1,2})[./](\d{1,2})/);
  if (dotted) return {
    day: Number(dotted[1]),
    month: Number(dotted[2])
  };
  return null;
}
function msk(iso) {
  const d = new Date(Date.parse(iso) + 3 * 3600000);
  return {
    day: d.getUTCDate(),
    month: d.getUTCMonth() + 1,
    label: String(d.getUTCDate()).padStart(2, "0") + "." + String(d.getUTCMonth() + 1).padStart(2, "0") + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0")
  };
}
function money(n) {
  return Number(n).toFixed(2).replace(".", ",");
}
function isShiftDebit(t) {
  return Number(t.amount) < 0 && /смена/i.test(String(t.description || ""));
}
function isScheduleDebit(t) {
  return Number(t.amount) < 0 && /списание\s*№/i.test(String(t.description || ""));
}
function isRefundCredit(t, amount) {
  if (Number(t.amount) !== amount) return false;
  const desc = String(t.description || "");
  const cat = String(t.category_name || t.category_id || "");
  return /возврат|возмест/i.test(desc) || /бонус|partner/i.test(cat) || /перевод от партнера/i.test(desc);
}
export function findDuplicateExtras(transactions) {
  const debits = transactions.filter((t)=>Number(t.amount) < 0 && t.id && t.event_at).sort((a, b)=>Date.parse(a.event_at) - Date.parse(b.event_at));
  const extras = [];
  for (let i = 0; i < debits.length; i++) {
    const first = debits[i];
    if (!isShiftDebit(first)) continue;
    const amount = -Number(first.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 20000) continue;
    for (let j = i + 1; j < debits.length; j++) {
      const second = debits[j];
      const gap = Date.parse(second.event_at) - Date.parse(first.event_at);
      if (gap > 15 * 60000) break;
      if (-Number(second.amount) !== amount) continue;
      if (!isScheduleDebit(second) && !isShiftDebit(second)) continue;
      extras.push({
        first,
        extra: second,
        amount,
        at: Date.parse(second.event_at)
      });
      break;
    }
  }
  return extras;
}
export function unreimbursedExtras(transactions) {
  const extras = findDuplicateExtras(transactions);
  const credits = transactions.filter((t)=>Number(t.amount) > 0 && t.event_at).sort((a, b)=>Date.parse(a.event_at) - Date.parse(b.event_at));
  const covered = new Set();
  for (const extra of extras) {
    const txId = String(extra.extra.id);
    if (credits.some((c)=>String(c.description || "").includes(txId))) covered.add(txId);
  }
  for (const credit of credits) {
    const amount = Number(credit.amount);
    const at = Date.parse(credit.event_at);
    let pick = null;
    for (const extra of extras) {
      const txId = String(extra.extra.id);
      if (covered.has(txId) || extra.amount !== amount || extra.at > at) continue;
      if (!isRefundCredit(credit, amount) && !String(credit.description || "").includes(txId)) continue;
      if (!pick || extra.at > pick.at) pick = extra;
    }
    if (pick) covered.add(String(pick.extra.id));
  }
  return extras.filter((extra)=>!covered.has(String(extra.extra.id)));
}
export function chooseRefund(transactions, body) {
  const amount = requestedAmount(body);
  if (amount == null) return {
    ok: false,
    reason: "В запросе нет одной суммы возврата. Деньги не двигаю."
  };
  const open = unreimbursedExtras(transactions).filter((extra)=>extra.amount === amount);
  const want = requestedDay(body);
  const matched = want ? open.filter((extra)=>{
    const a = msk(extra.first.event_at);
    const b = msk(extra.extra.event_at);
    return a.day === want.day && a.month === want.month || b.day === want.day && b.month === want.month;
  }) : open;
  if (matched.length === 1) return {
    ok: true,
    extra: matched[0]
  };
  if (matched.length === 0) return {
    ok: false,
    reason: "Сумма " + amount + " ₽ не совпадает с непогашенным повторным списанием."
  };
  return {
    ok: false,
    reason: "Повторных списаний на " + amount + " ₽ несколько. Нужна дата, иначе возврат не делаю."
  };
}
async function listTransactions(fleet, park, driverId, fromIso, toIso) {
  const out = [];
  let cursor;
  for (let page = 0; page < 6; page++) {
    const payload = {
      query: {
        park: {
          id: park.fleet_park_id,
          driver_profile: {
            id: driverId
          },
          transaction: {
            event_at: {
              from: fromIso,
              to: toIso
            }
          }
        }
      },
      limit: 500
    };
    if (cursor) payload.cursor = cursor;
    const resp = await fleet(park, "/v2/parks/driver-profiles/transactions/list", payload);
    const rows = resp?.transactions;
    if (!Array.isArray(rows)) throw Error("list");
    for (const row of rows) {
      if (row.driver_profile_id && row.driver_profile_id !== driverId) throw Error("owner");
      out.push(row);
    }
    if (!rows.length || !resp.cursor || resp.cursor === cursor) break;
    cursor = resp.cursor;
  }
  return out;
}
async function fleetBalance(fleet, park, driverId) {
  const resp = await fleet(park, "/v1/parks/driver-profiles/list", {
    query: {
      park: {
        id: park.fleet_park_id,
        driver_profile: {
          id: [
            driverId
          ]
        }
      }
    },
    fields: {
      driver_profile: [
        "id"
      ],
      account: [
        "balance"
      ]
    },
    limit: 1
  });
  const item = resp?.driver_profiles?.[0];
  const acc = (item?.accounts || [
    item?.account || {}
  ])[0] || {};
  const balance = Number(acc.balance);
  if (!item || item.driver_profile?.id !== driverId || !Number.isFinite(balance)) throw Error("balance");
  return balance;
}
export async function refundDuplicateCharge(opts) {
  const { park, driverId, body, fleet, idem } = opts;
  const until = new Date();
  const from = new Date(until.getTime() - 16 * 86400000);
  const transactions = await listTransactions(fleet, park, driverId, from.toISOString(), until.toISOString());
  const choice = chooseRefund(transactions, body);
  if (!choice.ok) return {
    summary: choice.reason + " Деньги не менялись.",
    reply: "",
    complete: false
  };
  const extra = choice.extra;
  const txId = String(extra.extra.id);
  const amount = extra.amount;
  const already = transactions.find((t)=>Number(t.amount) === amount && String(t.description || "").includes(txId));
  const before = await fleetBalance(fleet, park, driverId);
  if (!already) {
    const description = "Возврат повторного списания " + amount + ", tx " + txId;
    await fleet(park, "/v2/parks/driver-profiles/transactions", {
      park_id: park.fleet_park_id,
      driver_profile_id: driverId,
      amount: amount.toFixed(4),
      category_id: "partner_service_manual",
      description
    }, {
      "X-Idempotency-Token": idem("rf" + txId)
    });
  }
  let after = before;
  let posted = already;
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve)=>setTimeout(resolve, 1500));
    const again = await listTransactions(fleet, park, driverId, from.toISOString(), new Date().toISOString());
    posted = again.find((t)=>Number(t.amount) === amount && String(t.description || "").includes(txId));
    after = await fleetBalance(fleet, park, driverId);
    if (posted && (already || Math.abs(after - before - amount) < 0.05)) break;
  }
  if (!posted || !already && Math.abs(after - before - amount) >= 0.05) return {
    summary: "Возврат не подтвердился в Fleet. Повторно не нажимайте, сверьте баланс.",
    reply: "",
    complete: false
  };
  const when = msk(extra.extra.event_at);
  const reply = already ? "Повторное списание " + money(amount) + " ₽ уже было возвращено. Сейчас на балансе " + money(after) + " ₽." : "Вернули " + money(amount) + " ₽ за повторное списание " + when.label + " МСК. Сейчас на балансе " + money(after) + " ₽.";
  return {
    summary: reply,
    reply,
    complete: true,
    refund_tx: String(posted.id || ""),
    amount
  };
}
