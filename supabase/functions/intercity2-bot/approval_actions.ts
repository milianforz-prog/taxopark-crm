import { isRefundRequest } from "./refund.ts";
// Match complete instructions only. A tariff mentioned in a complaint is not a request to change it.
const labels = {
  econom: "Эконом",
  comfort: "Комфорт",
  comfort_plus: "Комфорт+",
  business: "Бизнес",
  premier: "Премьер",
  ultima: "Ультима"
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
  ultima: "ultima"
};
export function approvalIntent(body) {
  const x = body.toLowerCase().replace(/ё/g, "е").replace(/[«»",]/g, " ").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "").trim().replace(/^(?:здравствуйте |добрый день |добрый вечер |привет )/, "").replace(/^пожалуйста /, "").replace(/ (?:пожалуйста|спасибо)$/, "").trim().replace(/ *\+/g, "+");
  if (/^(?:(?:отключи|выключи|заверши|закончи|сними)(?:те)? (?:мне )?(?:пожалуйста )?смену|(?:отключить|выключить|завершить|снять) смену|смену (?:выключи|отключи|заверши)(?:те)?)$/.test(x)) return {
    type: "off",
    title: "Отключить текущую смену по решению сотрудника"
  };
  if (/^(?:(?:отключи|выключи|убери)(?:те)? (?:мне )?(?:наличные(?: заказы)?|наличку|оплату наличными|заказы за наличные)|(?:оставь|оставьте|включи|включите|сделай|сделайте|хочу) (?:мне )?(?:заказы )?только (?:безнал|по безналу|карту|оплату картой|безналичные заказы)|заказы только по безналу)$/.test(x)) return {
    type: "cashless",
    title: "Отключить оплату наличными"
  };
  const onto = x.match(/(?:поменя\w*|смени\w*|исправ\w*|постав\w*|перевед\w*|измени\w*).{0,40}на\s+(комфорт\+|comfort\+|комфорт|comfort|эконом|econom|бизнес|business)$/);
  const target = onto?.[1] ?? x.match(/^(?:прошу )?(?:поставь|поставьте|поменяй|поменяйте|измените|измени|исправь|исправьте|смените|смени|установи|установите|переведи|переведите|сделай|сделайте|поменять|изменить|исправить) (?:пожалуйста )?(?:мне |меня )?(?:(?:класс(?: авто| машины| автомобиля)?|тариф) )?(?:на )?(?:класс |тариф )?(.+)$/)?.[1] ?? x.match(/^(?:(?:моя )?(?:машина|авто|автомобиль) (?:проходит|подходит) (?:только )?(?:на |под )?)(.+?) (?:исправьте|исправь|поменяйте|поменяй)(?: класс| тариф)?$/)?.[1];
  if (/экспресс|express/.test(x) && /подключ|включ/.test(x)) return {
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
  const x = body.toLowerCase().replace(/ё/g, "е");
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
