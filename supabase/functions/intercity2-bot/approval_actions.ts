import { isRefundRequest } from "./refund.ts";
// Match complete instructions only. A tariff mentioned in a complaint is not a request to change it.
const labels = {
  econom: "Эконом",
  comfort: "Комфорт",
  comfort_plus: "Комфорт+",
  business: "Бизнес",
  premier: "Премьер",
  ultima: "Ультима",
  minivan: "Минивэн"
};
const names = {
  эконом: "econom",
  econom: "econom",
  комфорт: "comfort",
  comfort: "comfort",
  "комфорт+": "comfort_plus",
  "комфорт плюс": "comfort_plus",
  "comfort+": "comfort_plus",
  "comfort plus": "comfort_plus",
  бизнес: "business",
  business: "business",
  премьер: "premier",
  premier: "premier",
  ультима: "ultima",
  ultima: "ultima",
  минивэн: "minivan",
  минивен: "minivan",
  minivan: "minivan"
};
function looseShiftOff(x) {
  if (/я\s+(сам\s+)?отключ|сам\s+отключ|уже\s+отключ|смену\s+отключил|отключил\s+смен/.test(x) && !/отключите|выключите|отключи\s+мне|прошу\s+отключ/.test(x)) return false;
  return /(?:отключ|выключ|заверш|сними|снять|өчүр|o'chir).{0,40}(?:смен|smena)|(?:смен|smena).{0,40}(?:отключ|выключ|заверш|өчүр|o'chir)/.test(x);
}
function looseCashless(x) {
  if (/включ.{0,24}налич|наличн.{0,24}включ/.test(x) && !/безнал|карт/.test(x)) return false;
  if (/(?:^|\s)(?:не|нельзя|не надо|не нужно|не хочу)\s+(?:прошу |нужно )?(?:включ|остав|дела|помен|смен|став).{0,32}(?:безнал|безналич|карт)|не\s+включайте\s+безнал|оставьте\s+наличн|оставь\s+наличн/.test(x)) return false;
  return /безнал|безналич|только\s+(?:с\s+)?карт|оплат[аыуе]\s+карт/.test(x) && /помен|смен|сдела|включ|отключ|убери|оставь|только|можно|постав|перевед|хочу|нужн/.test(x);
}
function classChangeAsk(x) {
  if (/какой|какая|сколько|почему/.test(x) && !/поменя|открой|открыть|включи|постав|перевед|смени/.test(x)) return false;
  const charge = /верн|возвр|спис|снял|сним|удерж|кайтар|qaytar/.test(x);
  const verb = /поменя|смени|исправ|постав|перевед|измени|установ|открой|открыть/.test(x);
  const named = /(?:^|\s)(?:класс|тариф)\s+(?:авто|машины|автомобиля\s+)?(?:на\s+)?(?:комфорт|эконом|бизнес|премьер|ультима|минивэн|минивен|minivan)/.test(x)
    || /^(?:класс|тариф)\b/.test(x);
  if (charge && !verb && !named) return false;
  if (verb && /класс|тариф|комфорт|эконом|бизнес|премьер|ультима|минивэн|минивен|minivan|категори/.test(x)) return true;
  if (/включи/.test(x) && /класс|тариф/.test(x)) return true;
  if (named) return true;
  if (/открой|открыть/.test(x) && /класс|тариф/.test(x)) return true;
  return false;
}
function looseClass(x) {
  if (!classChangeAsk(x)) return "";
  if (/комфорт\s*\+|comfort\s*\+|к\s*\+/.test(x)) return "comfort_plus";
  if (/минивэн|минивен|minivan/.test(x)) return "minivan";
  if (/комфорт|comfort|камфорт/.test(x)) return "comfort";
  if (/эконом|econom/.test(x)) return "econom";
  if (/бизнес|business/.test(x)) return "business";
  if (/премьер|premier/.test(x)) return "premier";
  if (/ультима|ultima/.test(x)) return "ultima";
  return "";
}
export function approvalIntent(body) {
  const x = body.toLowerCase().replace(/komfort/gu,'comfort').replace(/комфорт\s*плюс|comfort\s*plus|komfort\s*plus/gu,"комфорт+").replace(/[’‘ʻʼ]/gu,"'").replace(/ё/g, "е").replace(/[«»",]/g, " ").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "").trim().replace(/^(?:здравствуйте |добрый день |добрый вечер |привет )/, "").replace(/^пожалуйста /, "").replace(/ (?:пожалуйста|спасибо)$/, "").trim().replace(/ *\+/g, "+");
  if (/^(?:смена(?:ны|мды)?\s+(?:өчүр(?:үп)?|жап(?:ып)?)(?:\s+(?:бер|бериңиз|бергиле|кой|коюңуз|койгула|берчи))?|(?:iltimos )?smena(?:ni|mni) (?:o'chir(?:ib)?(?: bering|ing)?|yoping)|сменани ўчириб беринг)$/iu.test(x)) return {type:"off",title:"Отключить текущую смену"};
  if (/(?:^|\s)(?:не|нельзя|отменяю|не надо)\s+(?:прошу |нужно )?(?:подключ|включ|отключ|перев|смен|верн|поменя|измен|став|сним|добав)/iu.test(x))return {type:"manual",title:"Нужна проверка сотрудника"};
  if (/^(?:(?:отключи|выключи|заверши|закончи|сними)(?:те)? (?:мне )?(?:пожалуйста )?смену|(?:отключить|выключить|завершить|снять) смену|смену (?:выключи|отключи|заверши)(?:те)?)$/.test(x)) return {
    type: "off",
    title: "Отключить текущую смену по решению сотрудника"
  };
  if (/^(?:(?:отключи|выключи|убери)(?:те)? (?:мне )?(?:наличные(?: заказы)?|наличку|оплату наличными|заказы за наличные)|(?:оставь|оставьте|включи|включите|сделай|сделайте|хочу) (?:мне )?(?:заказы )?только (?:безнал|по безналу|карту|оплату картой|безналичные заказы)|заказы только по безналу)$/.test(x)) return {
    type: "cashless",
    title: "Отключить оплату наличными"
  };
  const onto = x.match(/^(?:прошу )?(?:поменяй(?:те)?|смени(?:те)?|исправь(?:те)?|поставь(?:те)?|переведи(?:те)?|измени(?:те)?) (?:мне |меня )?(?:класс |тариф )?с (?:комфорт\+?|comfort\+?|эконом|econom|бизнес|business|премьер|ультима) на (комфорт\+?|comfort\+?|эконом|econom|бизнес|business|премьер|ультима)$/);
  const translated=x.match(/^(?:саламатсызбы |салам )?(?:мени |классты |тарифти )?(?:комфорт\+?(?:тан|тен) )?(комфорт\+?|эконом|бизнес|премьер|ультима)(?:ка|ке|га|ге) (?:которуп|өткөрүп|алмаштырып) (?:бер|бериңиз|бергиле|койгула)$/u)?.[1]??
    x.match(/^(?:iltimos )?(?:meni |tarifni )?(comfort\+?|econom|business|premier|ultima)ga (?:o'tkazib bering|o'zgartiring)$/u)?.[1];
  const target = translated ?? onto?.[1] ?? x.match(/^(?:прошу )?(?:поставь|поставьте|поменяй|поменяйте|измените|измени|исправь|исправьте|смените|смени|установи|установите|переведи|переведите|сделай|сделайте|поменять|изменить|исправить) (?:пожалуйста )?(?:мне |меня )?(?:(?:класс(?: авто| машины| автомобиля)?|тариф) )?(?:на )?(?:класс |тариф )?(.+)$/)?.[1] ?? x.match(/^(?:(?:моя )?(?:машина|авто|автомобиль) (?:проходит|подходит) (?:только )?(?:на |под )?)(.+?) (?:исправьте|исправь|поменяйте|поменяй)(?: класс| тариф)?$/)?.[1];
  if (/^(?:прошу )?(?:подключи(?:те|ть)?|включи(?:те|ть)?) (?:мне )?(?:тариф )?(?:экспресс|express)$/.test(x)) return {
    type: "express",
    title: "Подключить Экспресс на привязанной машине. Класс и цена смены не меняются."
  };
  if (target && Object.hasOwn(names, target)) {
    const cls = names[target];
    return {
      type: "class",
      cls,
      title: "Установить класс «" + labels[cls] + "» в Fleet и парке, обновить цену смены"
    };
  }
  if (looseShiftOff(x)) return { type: "off", title: "Отключить текущую смену по решению сотрудника" };
  if (looseCashless(x) && isRefundRequest(body)) return {
    type: "refund",
    title: "Вернуть одно непогашенное повторное списание после проверки Fleet"
  };
  if (looseCashless(x)) return { type: "cashless", title: "Отключить оплату наличными" };
  const loose = looseClass(x);
  if (loose && Object.hasOwn(names, loose) || loose && labels[loose]) {
    const cls = names[loose] || loose;
    return { type: "class", cls, title: "Установить класс «" + labels[cls] + "» в Fleet и парке, обновить цену смены" };
  }
  if (/открой|открыть/.test(x) && /класс|тариф/.test(x)) return { type: "manual", title: "Класс в запросе неоднозначен. Сотрудник выбирает класс." };
  if (isRefundRequest(body)) return {
    type: "refund",
    title: "Вернуть одно непогашенное повторное списание после проверки Fleet"
  };
  return {
    type: "manual",
    title: "Требуется ручная проверка. Автоматических изменений не будет."
  };
}
export function approvalPreview(body) {
  if (isPriceCheck(body)) return "Сверить активную смену с Fleet и отправить расчёт водителю. Без перевода денег и изменения тарифа.";
  const intent = approvalIntent(body);
  return intent.type === "cashless" && !true ? "Способ оплаты проверяет сотрудник вручную." : intent.title;
}
export function receipt(result) {
  if (!result) return "";
  const lines = [];
  if (result.stage === "running") return "⏳ Выполняется. Не повторяйте операцию.";
  if (result.summary) lines.push("Результат\n" + result.summary);
  if (result.delivery === "sent") lines.push("✅ Отправлено водителю\n" + result.reply);
  else if (result.delivery === "unconfirmed") lines.push("⚠️ Отправка не подтверждена. Проверьте переписку.\nТекст сообщения\n" + result.reply);
  else if (result.delivery === "paused") lines.push("Отправка приостановлена. Водителю ничего не отправлено.");
  else if (result.delivery === "sending") lines.push("Ожидается подтверждение отправки.");
  else if (result.summary) lines.push("Сообщение водителю не отправлено.");
  return lines.join("\n\n");
}
export function isPriceCheck(body) {
  const x = body.toLowerCase().replace(/komfort/gu,'comfort').replace(/комфорт\s*плюс|comfort\s*plus|komfort\s*plus/gu,"комфорт+").replace(/[’‘ʻʼ]/gu,"'").replace(/ё/g, "е");
  if (approvalIntent(x).type !== "manual") return false;
  if (/отключ|выключ|включ|подключ|заверш|срок|продл|144 час|сколько (?:дней|час|суток)|кога|когда откр|перевед|поменя|исправ|поставь|позвон|свяж|наличн|безнал|бонус|приглас|реферал|штраф|подключ|залог|аренд|страхов|пополн|комисси|вывод|заказ|vpn|впн|обман|парол/iu.test(x)) return false;
  const shift = /смен|smena|баст[аиу]? |комфор|эконом|камфорт|komfort|comfort|тариф|класс|категори/iu.test(x);
  const payment = /спис|спиш|снял|сним|удерж|минус|оплат|верн|верт|возвр|переплат|разниц|почему|сколько|стои[тм]|цен[ауые]|канча|кайтар|кармал|неге|акча|баасы|пул|qancha|yech|to.lov|нарх|гирифт|чанд|\d{3,5}/iu.test(x);
  return shift && payment;
}
export function approvalButton(body, kinds) {
  const intent = approvalIntent(body);
  if (kinds.length === 1 && kinds[0] === "pricing" && isPriceCheck(body)) return "🔎 Проверить списания и ответить";
  if (kinds.length !== 1 || intent.type === "manual" || intent.type === "cashless" && approvalPreview(body) !== intent.title) return "📋 Взять вручную";
  if (intent.type === "refund") return "🟢 Вернуть сумму из решения";
  return "🟢 Подтвердить действие";
}
