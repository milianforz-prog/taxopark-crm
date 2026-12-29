const MONTHS = {
  января: 1, январ: 1, февраля: 2, феврал: 2, марта: 3, апреля: 4, апрел: 4, мая: 5,
  июня: 6, июля: 7, августа: 8, август: 8, сентября: 9, сентябр: 9, октября: 10, октябр: 10,
  ноября: 11, ноябр: 11, декабря: 12, декабр: 12
};
function norm(body) {
  return String(body || "").toLowerCase().replace(/ё/g, "е").replace(/\u00a0/g, " ");
}
export function isRefundRequest(body) {
  const x = norm(body);
  const ask = /верн|возврат|возмест|разниц|кайтар|кайтарып|кайтарыңыз|кайтарып бер|баргардон|qaytar|qaytarib|qaytaring|qaytarilsin|акчаны кайтар|pulni qaytar/.test(x);
  const charge = /спис|снял|сним|смен|деньг|два раза|2 раза|дважды|повтор|разниц|акча|pul|пул|сом|yechildi|yechil|чегерил|ушлаб|\d/.test(x);
  return ask && charge || /верните разниц|кайтарып бери|кайтарып бергиле|pulni qaytar|pulni qaytaring/.test(x);
}
export function parseAmounts(body) {
  const x = norm(body);
  const found = [];
  const re = /(\d{1,3}(?:[ \u00a0]\d{3})+|\d{2,5})(?:[.,](\d{1,2}))?\s*(₽|руб(?:лей|ля|ль)?|сом|som|р\b)?/g;
  let m;
  while ((m = re.exec(x))) {
    const raw = m[1].replace(/[ \u00a0]/g, "");
    const whole = Number(raw);
    const frac = m[2] ? Number("0." + m[2]) : 0;
    const value = Math.round((whole + frac) * 100) / 100;
    const currency = !!m[3];
    const before = x.slice(Math.max(0, m.index - 18), m.index);
    const yearLike = whole >= 2010 && whole <= 2035 && !currency && !m[2];
    const dateLike = whole <= 31 && !currency && !m[2] && /(?:^|\s)$/.test(before) && /^\s*(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр|\.|\/)/.test(x.slice(m.index + m[0].length));
    if (!Number.isFinite(value) || value < 50 || value > 20000 || yearLike || dateLike) continue;
    found.push({
      value,
      currency,
      index: m.index,
      refundNear: /верн|возврат|возмест|разниц|кайтар|qaytar|qaytaring/.test(before),
      chargeNear: /спис|снял|сним|удерж|сняли|почему|yechildi|чегерил/.test(before)
    });
  }
  return found;
}
export function requestedAmount(body) {
  const ask = refundAsk(body);
  return ask.refundAmount;
}
export function refundAsk(body) {
  const x = norm(body);
  const amounts = parseAmounts(body);
  const difference = /разниц|переплат|айырма|farq|фарк/.test(x);
  const duplicate = /дважды|два раза|2 раза|повторн|кайра\s|qayta\s|эки жолу|ikki marta|ikki marta yechildi/.test(x);
  const status = /уже вернул|вернули ли|мне уже вернули|кайтарылдыбы|кайтарылдыбы|qaytarildimi|qaytarildimi/.test(x);
  const refundAmounts = amounts.filter((a)=>a.refundNear || a.currency && /верн|возврат|возмест/.test(x));
  const chargeAmounts = amounts.filter((a)=>a.chargeNear);
  let refundAmount = null;
  if (!difference && refundAmounts.length === 1) refundAmount = refundAmounts[0].value;
  else if (!difference && amounts.length === 1 && /верн|возврат|возмест|кайтар|qaytar|qaytaring/.test(x)) refundAmount = amounts[0].value;
  const chargeAmount = chargeAmounts.length === 1 ? chargeAmounts[0].value : (amounts.length === 1 && /спис/.test(x) && refundAmount == null ? amounts[0].value : null);
  if(difference&&amounts.length===1&&refundAmounts.length===1&&!chargeAmounts.length)refundAmount=refundAmounts[0].value;
  const ambiguousAmounts = refundAmounts.length > 1 || difference&&amounts.length>1;
  return {
    difference,
    duplicate,
    status,
    refundAmount: ambiguousAmounts ? null : refundAmount,
    chargeAmount,
    ambiguousAmounts,
    wantsRefund: isRefundRequest(body) || difference || status
  };
}
export function requestedDay(body) {
  const x = norm(body);
  const named = x.match(/(\d{1,2})\s*(января|январ|февраля|феврал|марта|апреля|апрел|мая|июня|июля|августа|август|сентября|сентябр|октября|октябр|ноября|ноябр|декабря|декабр)/);
  if (named) return { day: Number(named[1]), month: MONTHS[named[2]] };
  const dotted = x.match(/(\d{1,2})[./](\d{1,2})/);
  if (dotted) return { day: Number(dotted[1]), month: Number(dotted[2]) };
  return null;
}
function msk(iso) {
  const d = new Date(Date.parse(iso) + 3 * 3600000);
  return {
    day: d.getUTCDate(),
    month: d.getUTCMonth() + 1,
    year: d.getUTCFullYear(),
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
function isRefundCredit(t) {
  const desc = String(t.description || "");
  const cat = String(t.category_name || t.category_id || "");
  if (!(Number(t.amount) > 0)) return false;
  if (/возврат|возмест|разниц|вернуть|вернули|ручн|корректир|компенс|кайтар|qaytar/i.test(desc)) return true;
  if (/перевод от партнера/i.test(desc)) return true;
  if (/partner_service_manual/i.test(cat) && !/реферал|приглас|referral/i.test(desc)) return true;
  return false;
}
function sameMskDay(a, b) {
  const x = msk(a), y = msk(b);
  return x.day === y.day && x.month === y.month && x.year === y.year;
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
      if (!sameMskDay(first.event_at, second.event_at)) continue;
      extras.push({ first, extra: second, amount, at: Date.parse(second.event_at) });
      break;
    }
  }
  return extras;
}
function coveredIds(transactions, extras) {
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
      if (!isRefundCredit(credit) && !String(credit.description || "").includes(txId)) continue;
      if (!pick || extra.at > pick.at) pick = extra;
    }
    if (pick) covered.add(String(pick.extra.id));
  }
  return covered;
}
export function unreimbursedExtras(transactions) {
  const extras = findDuplicateExtras(transactions);
  const covered = coveredIds(transactions, extras);
  return extras.filter((extra)=>!covered.has(String(extra.extra.id)));
}
function shiftDebits(transactions) {
  return transactions.filter((t)=>isShiftDebit(t) && t.id && t.event_at).sort((a, b)=>Date.parse(b.event_at) - Date.parse(a.event_at));
}
function alreadyRefunded(transactions, txId, amount) {
  return transactions.some((t)=>Number(t.amount) === amount && String(t.description || "").includes(String(txId)));
}
export function priorCompensationBlock(transactions, txId, amount) {
  const credits = (transactions || []).filter(isRefundCredit);
  const tied = credits.filter((c)=>String(c.description || "").includes(String(txId)));
  if (tied.length > 1) return "По этому списанию уже есть несколько компенсаций. Выплату не делаю.";
  if (tied.length === 1) return "По этому списанию компенсация уже есть. Повторно не возвращаю.";
  const same = credits.filter((c)=>Math.abs(Number(c.amount) - Number(amount)) < 0.009);
  if (same.length) return "Есть компенсация на ту же сумму без привязки к этому списанию. Выплату блокирую, пока сотрудник не сверит.";
  return "";
}
function fail(reason, extra = {}) {
  return { ok: false, executable: false, reason, ...extra };
}

function tariffChargeQuestion(body) {
  const x = norm(body);
  const aboutClass = /тариф|класс|комфорт|comfort|эконом|econom|бизнес|business|к\s*\+/.test(x);
  const aboutCharge = /смен|спис|снял|сним|снима|удерж|переплат/.test(x);
  return aboutClass && aboutCharge;
}
function differenceCoveredDays(transactions, diff) {
  let covered = 0;
  for (const t of transactions) {
    if (!(Number(t.amount) > 0)) continue;
    const desc = String(t.description || "");
    if (!/возврат разниц|разниц/i.test(desc)) continue;
    const amount = Number(t.amount);
    if (Math.abs(amount - diff) < 0.009) covered += 1;
    else if (diff > 0 && amount > diff && Math.abs(amount / diff - Math.round(amount / diff)) < 0.001) covered += Math.round(amount / diff);
  }
  return covered;
}
export function planRefund(transactions, body, ctx = {}) {
  const ask = refundAsk(body);
  const price = Number(ctx.correctPrice);
  const shiftPrice = ctx.shiftPrice == null ? null : Number(ctx.shiftPrice);
  if (ask.status) {
    const credits = transactions.filter((t)=>isRefundCredit(t)).sort((a, b)=>Date.parse(b.event_at) - Date.parse(a.event_at));
    if (!credits.length) return fail("Возврата в истории Fleet не видно.", { statusOnly: true, already: false });
    const last = credits[0];
    return fail("Последний возврат " + money(last.amount) + " ₽, " + msk(last.event_at).label + " МСК.", { statusOnly: true, already: true, amount: Number(last.amount) });
  }
  if (!ask.wantsRefund && !/почему списал|почему снял/.test(norm(body)) && !tariffChargeQuestion(body)) {
    return fail("Это не запрос на возврат.");
  }
  if (ask.ambiguousAmounts) return fail("В сообщении несколько сумм возврата. Деньги не двигаю.");
  if (shiftPrice != null && Number.isFinite(price) && Math.abs(shiftPrice - price) > 0.009) {
    return fail("Цена активной смены и цена класса не совпадают. Деньги не двигаю.");
  }
  const wantDay = requestedDay(body);
  const debits = shiftDebits(transactions).filter((t)=>{
    if (!wantDay) return true;
    const d = msk(t.event_at);
    return d.day === wantDay.day && d.month === wantDay.month;
  });
  if (ask.duplicate || /дважды|два раза|2 раза/.test(norm(body))) {
    const open = unreimbursedExtras(transactions).filter((extra)=>{
      if (!wantDay) return true;
      const a = msk(extra.first.event_at), b = msk(extra.extra.event_at);
      return a.day === wantDay.day && a.month === wantDay.month || b.day === wantDay.day && b.month === wantDay.month;
    });
    if (open.length !== 1) return fail(open.length ? "Повторных списаний несколько. Нужна дата." : "Непогашенного повторного списания в Fleet нет.");
    const extra = open[0];
    if (ask.refundAmount != null && ask.refundAmount !== extra.amount) return fail("Запрошено " + money(ask.refundAmount) + " ₽, а повторное списание " + money(extra.amount) + " ₽.");
    if (alreadyRefunded(transactions, extra.extra.id, extra.amount)) return fail("Этот повтор уже возвращён.", { already: true });
    const blockedDup = priorCompensationBlock(transactions, extra.extra.id, extra.amount);
    if (blockedDup) return fail(blockedDup);
    return {
      ok: true,
      executable: true,
      kind: "duplicate",
      amount: extra.amount,
      charged: extra.amount,
      correct: 0,
      txId: String(extra.extra.id),
      date: msk(extra.extra.event_at).label,
      reason: "Повторное списание той же суммы в течение 15 минут."
    };
  }

  if (tariffChargeQuestion(body) && !wantDay && ask.refundAmount == null) {
    if (!Number.isFinite(price) || price <= 0) return fail("Правильная стоимость смены не подтверждена. Деньги не двигаю.");
    const overs = debits.filter((t)=>-Number(t.amount) - price > 0.009);
    if (overs.length>1)return fail("Есть несколько списаний. Уточните конкретную дату и сумму.");
    if (!overs.length) return fail("Списания смены не выше цены класса. Разницы к возврату нет.");
    const diffs = overs.map((t)=>Math.round((-Number(t.amount) - price) * 100) / 100);
    if (diffs.some((d)=>Math.abs(d - diffs[0]) > 0.009)) return fail("Разница по дням разная. Нужна проверка сотрудника, деньги не двигаю.");
    const one = diffs[0];
    const covered = differenceCoveredDays(transactions, one);
    const remain = overs.length - covered;
    if (remain <= 0) return fail("Разница по этим списаниям уже возвращена.", { already: true });
    const amount = Math.round(remain * one * 100) / 100;
    const blockedDiff = priorCompensationBlock(transactions, overs[0].id, amount);
    if (blockedDiff) return fail(blockedDiff);
    return {
      ok: true,
      executable: true,
      kind: "difference",
      amount,
      charged: -Number(overs[0].amount),
      correct: price,
      txId: String(overs[0].id),
      date: msk(overs[0].event_at).label,
      reason: "Списано больше цены класса за " + remain + " " + (remain === 1 ? "смену" : "смены") + ". Уже возвращённые дни не повторяю."
    };
  }

  const mentioned = ask.chargeAmount;
  if(mentioned!=null&&!debits.some((t:{amount:number|string})=>Math.abs(-Number(t.amount)-mentioned)<0.009))return fail("Не найдено указанное списание.");
  const charge = (mentioned != null ? debits.find((t)=>Math.abs(-Number(t.amount) - mentioned) < 0.009) : null) || debits[0];
  if (!charge) return fail("Списание смены в Fleet не найдено.");
  const charged = -Number(charge.amount);
  if (!Number.isFinite(price) || price <= 0) return fail("Правильная стоимость смены не подтверждена. Деньги не двигаю.");
  const diff = Math.round((charged - price) * 100) / 100;
  if (ask.difference || tariffChargeQuestion(body) || /почему списал/.test(norm(body)) || (ask.refundAmount != null && diff > 0 && Math.abs(ask.refundAmount - diff) < 0.009)) {
    if (diff <= 0) return fail("Списано " + money(charged) + " ₽, правильная стоимость " + money(price) + " ₽. Разницы к возврату нет.");
    if (ask.refundAmount != null && Math.abs(ask.refundAmount - diff) > 0.009) {
      return fail("Запрошено " + money(ask.refundAmount) + " ₽, а разница между списанием " + money(charged) + " ₽ и ценой " + money(price) + " ₽ равна " + money(diff) + " ₽.");
    }
    if (ask.refundAmount != null && Math.abs(ask.refundAmount - charged) < 0.009 && Math.abs(charged - diff) > 0.009) {
      return fail("Сумма списания не является суммой возврата.");
    }
    if (transactions.some((t)=>String(t.description || "").includes(String(charge.id)) && Number(t.amount) === diff)) {
      return fail("Разница по этому списанию уже возвращена.", { already: true });
    }
    const blockedOne = priorCompensationBlock(transactions, charge.id, diff);
    if (blockedOne) return fail(blockedOne);
    return {
      ok: true,
      executable: true,
      kind: "difference",
      amount: diff,
      charged,
      correct: price,
      txId: String(charge.id),
      date: msk(charge.event_at).label,
      reason: "Списано больше подтверждённой цены класса."
    };
  }
  if (ask.refundAmount != null && Math.abs(ask.refundAmount - charged) < 0.009 && diff > 0.009) {
    return fail("В сообщении сумма списания " + money(charged) + " ₽, а не сумма возврата. Разница была бы " + money(diff) + " ₽. Деньги не двигаю.");
  }
  if (ask.refundAmount != null) {
    const open = unreimbursedExtras(transactions).filter((extra)=>extra.amount === ask.refundAmount && (!wantDay||debits.some((t:{id:string})=>t.id===extra.extra.id)));
    if (open.length === 1 && (diff <= 0 || Math.abs(ask.refundAmount - charged) > 0.009)) {
      const extra = open[0];
      const blockedAsk = priorCompensationBlock(transactions, extra.extra.id, extra.amount);
      if (blockedAsk) return fail(blockedAsk);
      return {
        ok: true,
        executable: true,
        kind: "duplicate",
        amount: extra.amount,
        charged: extra.amount,
        correct: 0,
        txId: String(extra.extra.id),
        date: msk(extra.extra.event_at).label,
        reason: "Запрошенная сумма совпадает с непогашенным повтором."
      };
    }
    return fail("Сумма " + money(ask.refundAmount) + " ₽ не совпадает ни с разницей, ни с непогашенным повтором.");
  }
  return fail("Сумма возврата неясна. Деньги не двигаю.");
}
export function chooseRefund(transactions, body, ctx) {
  const plan = planRefund(transactions, body, ctx || {});
  if (!plan.ok) return { ok: false, reason: plan.reason };
  return { ok: true, extra: { amount: plan.amount, extra: { id: plan.txId, event_at: plan.date } }, plan };
}
export async function listTransactions(fleet: any, park: any, driverId: string, fromIso: string, toIso: string) {
  const out = [];
  let cursor;
  for (let page = 0; page < 6; page++) {
    const payload = {
      query: { park: { id: park.fleet_park_id, driver_profile: { id: driverId }, transaction: { event_at: { from: fromIso, to: toIso } } } },
      limit: 500
    };
    if (cursor) Object.assign(payload,{cursor});
    const resp = await fleet(park, "/v2/parks/driver-profiles/transactions/list", payload);
    const rows = resp?.transactions;
    if (!Array.isArray(rows)) throw Error("list");
    for (const row of rows) {
      if (row.driver_profile_id && row.driver_profile_id !== driverId) throw Error("owner");
      out.push(row);
    }
    if (!resp.cursor) break;
    if (!rows.length || resp.cursor===cursor || page===5)throw Error("incomplete transaction history");
    cursor = resp.cursor;
  }
  return out;
}
async function fleetBalance(fleet, park, driverId) {
  const resp = await fleet(park, "/v1/parks/driver-profiles/list", {
    query: { park: { id: park.fleet_park_id, driver_profile: { id: [driverId] } } },
    fields: { driver_profile: ["id"], account: ["balance","currency","type"] },
    limit: 1
  });
  const item = resp?.driver_profiles?.[0];
  const rub=(item?.accounts||[]).filter((a:{type:string,currency:string})=>a.type==="current"&&a.currency==="RUB");
  if(resp?.driver_profiles?.length!==1||rub.length!==1)throw Error("account");
  const acc=rub[0];
  if(acc.balance==null||acc.balance==="")throw Error("balance");
  const balance = Number(acc.balance);
  if (!item || item.driver_profile?.id !== driverId || !Number.isFinite(balance)) throw Error("balance");
  return balance;
}
export async function refundDuplicateCharge(opts) {
  const { park, driverId, body, fleet, idem, correctPrice, shiftPrice, expected } = opts;
  const until = new Date();
  const from = new Date(until.getTime() - 16 * 86400000);
  const transactions = await listTransactions(fleet, park, driverId, from.toISOString(), until.toISOString());
  const plan = planRefund(transactions, body, { correctPrice, shiftPrice });
  if (!plan.ok || !plan.executable) return { summary: (plan.reason || "Возврат не выполнен.") + " Деньги не менялись.", reply: "", complete: false, plan };
  const blocked = priorCompensationBlock(transactions, plan.txId, plan.amount);
  if (blocked) return { summary: blocked + " Деньги не менялись.", reply: "", complete: false, plan };
  if (expected && (Number(expected.amount) !== plan.amount || String(expected.txId) !== String(plan.txId))) {
    return { summary: "Перед возвратом Fleet показал другую сумму или другое списание. Деньги не менялись.", reply: "", complete: false, plan };
  }
  const txId = String(plan.txId);
  const amount = plan.amount;
  const already = transactions.find((t)=>Number(t.amount) === amount && String(t.description || "").includes(txId));
  const before = await fleetBalance(fleet, park, driverId);
  if (!already) {
    const description = (plan.kind === "difference" ? "Возврат разницы " : "Возврат повторного списания ") + amount + ", tx " + txId;
    await fleet(park, "/v2/parks/driver-profiles/transactions", {
      park_id: park.fleet_park_id,
      driver_profile_id: driverId,
      amount: amount.toFixed(4),
      category_id: "partner_service_manual",
      description
    }, { "X-Idempotency-Token": idem("rf" + txId.slice(0, 28)) });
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
  if (!posted || !already && Math.abs(after - before - amount) >= 0.05) {
    return { summary: "Возврат не подтвердился в Fleet. Повторно не нажимайте, сверьте баланс.", reply: "", complete: false };
  }
  const reply = already ? "Повторно не возвращал: " + money(amount) + " ₽ уже были на балансе. Сейчас на балансе " + money(after) + " ₽." : "Вернули " + money(amount) + " ₽. Списание " + plan.date + " МСК. Сейчас на балансе " + money(after) + " ₽.";
  return { summary: reply, reply, complete: true, refund_tx: String(posted.id || ""), amount, plan };
}
export function refundMoney(n) {
  return money(n);
}
