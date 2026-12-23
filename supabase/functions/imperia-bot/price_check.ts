const names = {
  econom: "Эконом",
  comfort: "Комфорт",
  comfort_plus: "Комфорт+",
  business: "Бизнес",
  premier: "Премьер",
  ultima: "Ультима"
};
const profile = {
  ru: "Проверьте, пожалуйста, свой профиль в кабинете бота. Если выбран другой профиль, напишите об этом здесь. Коды и документы отправлять не нужно.",
  ky: "Сураныч, боттогу жеке кабинетиңизден өзүңүздүн профилиңиз тандалганын текшериңиз. Эгер башка профиль болсо, ушул чатка жазыңыз. Коддорду же документтерди жөнөтпөңүз.",
  uz: "Botdagi shaxsiy kabinetingizda o‘z profilingiz tanlanganini tekshiring. Boshqa profil bo‘lsa, shu yerga yozing. Kod yoki hujjat yubormang.",
  tg: "Лутфан дар кабинети бот санҷед, ки профили худатон интихоб шудааст. Агар профили дигар бошад, дар ҳамин ҷо нависед. Рамз ё ҳуҷҷат нафиристед."
};
const unclear = {
  ru: "Не удалось точно сопоставить списание со сменой. Уточните, пожалуйста, дату и примерное время списания по Москве. Сумму проверит сотрудник парка.",
  ky: "Кайсы смена үчүн акча кармалганын так аныктай алган жокпуз. Москва убактысы боюнча күнүн жана болжолдуу убактысын жазыңызчы. Сумманы парктын кызматкери текшерет.",
  uz: "To‘lovni smenaga aniq bog‘lay olmadik. Pul yechilgan sana va taxminiy vaqtni Moskva vaqti bilan yozing. Summani park xodimi tekshiradi.",
  tg: "Пардохтро ба басти корӣ дақиқ пайваст карда натавонистем. Сана ва вақти тахминии пардохтро бо вақти Маскав нависед. Маблағро корманди парк месанҷад."
};
const finish = (summary, reply = "")=>({
    summary,
    reply,
    complete: false
  });
const phone = (v)=>String(v ?? "").replace(/\D/g, "").slice(-10);
const stamp = (ms)=>new Date(ms + 10800000).toISOString().slice(5, 16).replace(/(\d\d)-(\d\d)T/, "$2.$1 ");
function lang(c) {
  if (/саламатсыз|иштейм|сменага|эмнеге|канча|кармал|кайтар|үчүн/iu.test(c.text)) return "ky";
  if (/qancha|yechildi|qaytari|smena uchun|hisobim/iu.test(c.text)) return "uz";
  if (/барои чӣ|чанд пул|баргардон|гирифтед/iu.test(c.text)) return "tg";
  return c.language;
}
// A staff reply, a pending send or a newer inbound invalidates this snapshot.
async function open(c) {
  const q = c.db.from(c.prefix + "_messages");
  const fields = c.prefix === "imperia" ? "id,created_at" : "id,created_at,answered_at";
  const msg = await q.select(fields).eq("id", c.message).eq("direction", "in").eq("driver_telegram_id", c.target).single();
  if (msg.error || !msg.data || "answered_at" in msg.data && msg.data.answered_at) return false;
  const later = await c.db.from(c.prefix + "_messages").select("direction,reply_to_id,staff_telegram_id,driver_tg_message_id").eq("driver_telegram_id", c.target).gt("created_at", msg.data.created_at).limit(2);
  if (later.error || !later.data || later.data.length > 1) return false;
  return later.data.every((x)=>x.direction === "out" && x.staff_telegram_id == null && x.reply_to_id === c.message && Number(x.driver_tg_message_id) > 0);
}
async function account(c) {
  if (!c.driver) return null;
  const [link, d] = await Promise.all([
    c.db.from(c.prefix + "_telegram").select("driver_id,phone,linked_at").eq("telegram_id", c.target).single(),
    c.db.from("drivers").select("phone,work_status,car_class").eq("id", c.driver).eq("park_id", c.parkId).single()
  ]);
  if (d.error || link.error || !d.data || !link.data || link.data.driver_id !== c.driver || d.data.work_status === "fired" || !(Date.parse(link.data.linked_at) <= Date.parse(c.created)) || phone(d.data.phone).length !== 10 || phone(link.data.phone) !== phone(d.data.phone)) return null;
  return {
    cls: String(d.data.car_class),
    at: link.data.linked_at
  };
}
async function current(c) {
  const r = await c.db.from("shifts").select("id,telegram_id,price,started_at,source,charge_count").eq("driver_id", c.driver).eq("park_id", c.parkId).eq("status", "active").maybeSingle();
  if (r.error || !r.data || r.data.source !== "bot" || !(Date.parse(r.data.started_at) <= Date.parse(c.created))) return null;
  return r.data;
}
function clock(ms) {
  return new Date(ms).toISOString();
}
export async function readCharges(c, from, until) {
  const tx = [];
  let cursor;
  for(let page = 0; page < 3; page++){
    const r = await c.postList({
      query: {
        park: {
          id: c.fleetPark,
          driver_profile: {
            id: c.driver
          },
          transaction: {
            event_at: {
              from: clock(from),
              to: clock(until)
            }
          }
        }
      },
      limit: 500,
      ...cursor ? {
        cursor
      } : {}
    });
    if (!Array.isArray(r?.transactions)) throw Error("list");
    for (const t of r.transactions){
      if (t.driver_profile_id != null && t.driver_profile_id !== c.driver) throw Error("owner");
      if (t.currency_code !== "RUB" || !(Date.parse(t.event_at) >= from && Date.parse(t.event_at) <= until) || !Number.isFinite(Number(t.amount))) throw Error("transaction");
      tx.push(t);
    }
    if (!r.transactions.length || !r.cursor) break;
    if (page === 2 || r.cursor === cursor) throw Error("pagination");
    cursor = r.cursor;
  }
  const list = tx.filter((x)=>x.category_id === "partner_service_manual" && Number(x.amount) < 0 && /^Смена\s.+,\s*день\s+\d+/iu.test(String(x.description))).sort((a, b)=>Date.parse(b.event_at) - Date.parse(a.event_at));
  const credits = tx.some((t)=>Number(t.amount) > 0 && (/partner_service_manual|refund|transfer|adjust|compens|deposit/i.test(String(t.category_id)) || /возврат|разниц|перевод|компенс|смен[уаы]/i.test(String(t.description))));
  if (list.length > 3 || new Set(list.map((x)=>Date.parse(x.event_at))).size !== list.length || list.some((x)=>!Number.isSafeInteger(-Number(x.amount)) || -Number(x.amount) > 50000)) throw Error("ambiguous");
  return {
    list,
    credits
  };
}
export function explain(language, list, price, cls, credits) {
  const values = list.map((t)=>-Number(t.amount));
  const entries = list.map((t, i)=>stamp(Date.parse(t.event_at)) + " — " + values[i] + " ₽").join(", ");
  const title = Object.hasOwn(names, cls) ? " «" + names[cls] + "»" : "";
  const diff = values.reduce((sum, n)=>sum + n - price, 0);
  const compare = !credits && diff > 0 && values.every((x)=>x >= price);
  const delta = compare ? String(diff) + " ₽" : "";
  const charge = entries + ".";
  const plus = list.find((t)=>/\(Комфорт\s*\+\),\s*день\s+1(?:\/\d+)?[, ]/iu.test(String(t.description)));
  const note = plus && cls === "comfort" ? ({
    ru: " При покупке в операции указан «Комфорт+».",
    ky: " Сменаны сатып алганда «Комфорт+» тарифи көрсөтүлгөн.",
    uz: " Smena sotib olinganda «Комфорт+» tarifi ko‘rsatilgan.",
    tg: " Ҳангоми хариди баст тарифи «Комфорт+» сабт шудааст."
  })[language] : "";
  const tariff = title + " — " + price + " ₽";
  const replies = {
    ru: "Проверили вашу смену. Сейчас в парке" + tariff + " в день.\nСписания по Москве — " + charge + note + (compare ? " Это на " + delta + " больше, чем по текущей цене." : "") + " Сотрудник парка сверит тариф на дату списания и проверит, нужно ли вернуть разницу.",
    ky: "Азыр сменанын баасы" + tariff + ". Москва убактысы боюнча кармалган суммалар — " + charge + note + (compare ? " Азыркы баага салыштырганда " + delta + " көп кармалган." : "") + " Парктын кызматкери ошол учурдагы тарифти жана акчаны кайтаруу керекпи, текшерет.",
    uz: "Hozir smena narxi" + tariff + ". Moskva vaqti bo‘yicha yechilgan summalar — " + charge + note + (compare ? " Hozirgi narxga nisbatan " + delta + " ko‘p yechilgan." : "") + " Park xodimi o‘sha paytdagi tarifni va pulni qaytarish kerakligini tekshiradi.",
    tg: "Нархи ҷории баст" + tariff + ". Маблағҳои гирифташуда бо вақти Маскав — " + charge + note + (compare ? " Нисбат ба нархи ҷорӣ " + delta + " бештар гирифта шудааст." : "") + " Корманди парк тарифи ҳамон вақт ва зарурати баргардонидани маблағро месанҷад."
  };
  return finish("Fleet за последние 72 часа · МСК\n" + entries + "\nТекущая цена" + tariff + "." + (compare ? " Разница " + delta + "." : "") + (credits ? " Есть зачисления. Сверьте их назначение." : "") + " Перед возвратом сверьте прошлый тариф и предыдущие зачисления. Деньги и класс не менялись.", replies[language]);
}
export async function checkPrice(c) {
  const language = lang(c);
  const conflict = ()=>finish("Профиль или привязка изменились. Сверьте водителя. Суммы в чат не переданы.", profile[language]);
  const unavailable = ()=>finish("Не удалось однозначно сверить смену и операции Fleet. Проверьте вручную.", unclear[language]);
  if (!Number.isSafeInteger(c.target) || c.target <= 0 || !(Date.now() - Date.parse(c.created) < 48 * 3600000)) return finish("Проверьте давность запроса и получателя вручную.");
  try {
    if (!await open(c)) return finish("Переписка обновилась или уже был ответ. Проверьте тред.");
    const first = await account(c);
    if (!first) return conflict();
    const s = await current(c);
    if (!s) return unavailable();
    if (Number(s.telegram_id) !== c.target) return conflict();
    const price = Number(s.price);
    if (!Number.isSafeInteger(price) || price <= 0 || price > 50000) return unavailable();
    const now = Date.now(), from = Math.max(Date.parse(s.started_at) - 30000, now - 72 * 3600000);
    let outcome;
    try {
      const { list, credits } = await readCharges(c, from, now);
      if (!list.length || Date.parse(s.started_at) >= from && list.length !== Number(s.charge_count) || !Number.isSafeInteger(Number(s.charge_count)) || Number(s.charge_count) < list.length || list.some((t)=>Date.parse(t.event_at) > Date.parse(c.created) + 5000)) return unavailable();
      const { data: rate } = await c.db.from(c.prefix + "_shift_class_prices").select("price").eq("car_class", first.cls).maybeSingle();
      outcome = explain(language, list, price, Number(rate?.price) === price ? first.cls : "", credits);
    } catch  {
      outcome = unavailable();
    }
    const [last, after, ready] = await Promise.all([
      account(c),
      current(c),
      open(c)
    ]);
    if (!ready) return finish("Переписка обновилась во время проверки. Откройте тред.");
    if (!last || first.at !== last.at || first.cls !== last.cls || !after || Number(after.telegram_id) !== c.target) return conflict();
    if (after.id !== s.id || Number(after.price) !== price || after.charge_count !== s.charge_count) return unavailable();
    return outcome;
  } catch  {
    return finish("Сбой проверки привязки или истории. Откройте тред перед ответом.");
  }
}
