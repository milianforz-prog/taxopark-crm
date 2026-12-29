import { approvalIntent } from "./approval_actions.ts";
import { planRefund, refundAsk, refundMoney } from "./refund.ts";

const CLASS_LABEL = {
  econom: "Эконом",
  comfort: "Комфорт",
  comfort_plus: "Комфорт+",
  business: "Бизнес",
  premier: "Премьер",
  ultima: "Ультима",
  minivan: "Минивэн"
};
const CLASS_FROM_TEXT = [
  ["comfort_plus", /комфорт\s*\+|comfort\s*\+|к\s*\+/],
  ["minivan", /минивэн|минивен|minivan/],
  ["comfort", /комфорт|comfort|камфорт/],
  ["econom", /эконом|econom/],
  ["business", /бизнес|business/],
  ["premier", /премьер|premier/],
  ["ultima", /ультима|ultima/]
];
function norm(body) {
  return String(body || "").toLowerCase().replace(/ё/g, "е");
}
export function classChangeAsk(body) {
  const x = norm(body);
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
export function requestedClass(body) {
  const match=approvalIntent(body);
  if (match.type==="class") return match.cls;
  const x = norm(body);
  if (!classChangeAsk(body)) return "";
  for (const [cls, re] of CLASS_FROM_TEXT) if (re.test(x)) return cls;
  return "";
}
export function tariffChargeQuestion(body) {
  const x = norm(body);
  const aboutClass = /тариф|класс|комфорт|comfort|эконом|econom|бизнес|business|к\s*\+/.test(x);
  const aboutCharge = /смен|спис|снял|сним|снима|удерж|переплат/.test(x);
  return aboutClass && aboutCharge;
}
export function cashlessNegated(body) {
  const x = norm(body);
  return /(?:^|\s)(?:не|нельзя|не надо|не нужно|не хочу)\s+(?:прошу |нужно )?(?:включ|остав|дела|помен|смен|став).{0,32}(?:безнал|безналич|карт)|не\s+включайте\s+безнал|оставьте\s+наличн|оставь\s+наличн|оплату наличными оставь/.test(x);
}
export function cashlessAsk(body) {
  const x = norm(body);
  if (cashlessNegated(body)) return false;
  const cashless = /безнал|безналич|бзна|только\s+(с\s+)?карт|оплат[аыуе]\s+карт|карт[аой]+\s+оплат|card only|naqd emas/.test(x);
  const change = /помен|смен|сдела|задел|включ|отключ|убери|оставь|только|можно|постав|перевед|хочу|нужн/.test(x);
  return cashless && change;
}
export function shiftAlreadyOffAsk(body) {
  const x = norm(body);
  return /я\s+(сам\s+)?отключ|сам\s+отключ|уже\s+отключ|смену\s+отключил|отключил\s+смен/.test(x) && !/отключите|выключите|отключи\s+мне|прошу\s+отключ/.test(x);
}
// Narrow informational questions only. Mixed requests keep the normal review path.
export function isShiftPriceInquiry(body: string) {
  let s = norm(body).trim().replace(/\s+/g, " ").replace(/[.?!]+$/, "");
  s = s.replace(/^(?:здравствуйте|добрый день|подскажите)[,!. ]+/, "");
  s = s.replace(/^(?:я )?работаю (?:в|на) (?:комфорт(?:е)?(?:\s*\+)?|экономе?|бизнесе?)[,. ]+/, "");
  s = s.replace(/(?: и|,)? списывается ли (?:она )?без заказов$/, "");
  return /^(?:какая (?:у меня )?(?:сейчас )?цена (?:моей )?смены|сколько (?:у меня )?(?:сейчас )?стоит (?:моя )?смена)(?: (?:в|на) (?:комфорт(?:е)?(?:\s*\+)?|экономе?|бизнесе?))?$/.test(s);
}

// An additional tariff is a separate request. Do not prepare a class replacement.
export function isAdditionalTariff(body: string) {
  const x = norm(body);
  return /эконом|комфорт|бизнес|премьер|econom|comfort|business|premier/.test(x) &&
    /добав|подключ|включ/.test(x) &&
    /тоже|еще|дополнительно|второй|вдобавок|сохранить|оставить|вместе с|наряду с|добав/.test(x);
}

export function requestKind(body) {
  if (isAdditionalTariff(body)) return "additional_tariff";
  const intent=approvalIntent(body);
  if(intent.type==="off")return "shift_off";
  if(intent.type==="class")return "class";
  if(intent.type==="cashless")return "cashless";
  if(intent.type==="express")return "express";
  if (isShiftPriceInquiry(body)) return "info";
  const x = norm(body);
  if (shiftAlreadyOffAsk(body)) return "info";
  if (/отключ[а-я]*\s+(?:мне\s+)?смен|выключ[а-я]*\s+(?:мне\s+)?смен|смен[а-я]*\s+отключ|смен[а-я]*\s+выключ|өчүр|o'chir/.test(x)) return "shift_off";
  const mixedRefund = refundAsk(body);
  if (mixedRefund.wantsRefund && !mixedRefund.status) return "refund";
  if (approvalIntent(body).type === "cashless" || cashlessAsk(body)) return "cashless";
  if (/лимит/.test(x) && /постав|настро|исправ|увелич|поменя|заправ|таксиметр|таксометр/.test(x)) return "limit";
  if (/экспресс|express/.test(x) && /подключ|включ|кош|ulang|уланыз/.test(x)) return "express";
  if (requestedClass(body) && classChangeAsk(body)) return "class";
  if (/открой|открыть/.test(x) && /класс|тариф/.test(x) && classChangeAsk(body)) return "class";
  const ask = refundAsk(body);
  if (ask.status) return "refund_status";
  if (ask.wantsRefund || /почему списал/.test(x) || tariffChargeQuestion(body)) return "refund";
  if (/почему списал|списан|тариф|класс|бонус|пригла|yechildi|чегерил|кайтар|qaytar/.test(x)) return "info";
  return "chat";
}
export function needsStaff(kind) {
  if (kind === "additional_tariff") return true;
  return kind === "refund" || kind === "class" || kind === "shift_off" || kind === "cashless" || kind === "express" || kind === "limit";
}
export function buildDecision(input) {
  const kind = requestKind(input.body);
  const car = input.car || {};
  const carLine = [car.brand, car.model, car.year].filter(Boolean).join(", ") || "машина не указана";
  const cls = CLASS_LABEL[input.carClass] || input.carClass || "не указан";
  const base = {
    protocol: "decision-v2",
    version: 1,
    kind,
    driverLabel: input.driverLabel || "Водитель",
    carLine,
    carClass: input.carClass || "",
    classLabel: cls,
    shiftPrice: input.shiftPrice ?? null,
    correctPrice: input.correctPrice ?? null
  };
  if (kind === "additional_tariff") return {
    ...base, action: "manual", executable: false,
    reason: "Запрошен дополнительный тариф с сохранением текущего. Класс смены не определяет набор тарифов заказов. Список подключённых тарифов не получен, статус подключения и доступность неизвестны. Нужна проверка сотрудника. Замена класса не согласована."
  };
  if (kind === "refund" || kind === "refund_status") {
    const plan = planRefund(input.transactions || [], input.body, {
      correctPrice: input.correctPrice,
      shiftPrice: input.shiftPrice
    });
    const executable = !!plan.ok && !!plan.executable && kind === "refund" && approvalIntent(input.body).type==="refund" &&
      /верни(?:те)?|прошу вернуть|возмести(?:те)?|сделайте возврат|кайтарып бер|кайтарыңыз|qaytarib ber|qaytaring|баргардон/iu.test(input.body) &&
      !/не (?:хочу|прошу|верните|возвращайте)|не надо|отменяю|керек эмес|qaytarmang|[?]/iu.test(input.body) && !/не (?:надо |нужно )?(?:верн|возвращ|надо возвращ)/iu.test(input.body);
    return {
      ...base,
      action: executable ? "refund" : "manual",
      executable,
      amount: plan.amount ?? null,
      charged: plan.charged ?? null,
      correct: plan.correct ?? input.correctPrice ?? null,
      date: plan.date || "",
      reason: plan.reason || "",
      txId: plan.txId || "",
      refundKind: plan.kind || "",
      already: !!plan.already,
      statusOnly: !!plan.statusOnly
    };
  }
  if (kind === "class") {
    const target = requestedClass(input.body);
    return {
      ...base,
      action: target ? "class" : "manual",
      executable: !!target,
      targetClass: target,
      targetLabel: CLASS_LABEL[target as keyof typeof CLASS_LABEL] || target,
      amount: null,
      reason: target ? "Водитель просит класс «" + (CLASS_LABEL[target as keyof typeof CLASS_LABEL] || target) + "»." : "Класс в запросе неоднозначен."
    };
  }
  if (kind==="express" && approvalIntent(input.body).type!=="express")return {...base,action:"manual",executable:false,reason:"Уточните действие у водителя."};
  if (kind === "shift_off") return { ...base, action: "shift_off", executable: true, reason: "Водитель просит отключить текущую смену." };
  if (kind === "cashless") {
    if (approvalIntent(input.body).type === "cashless" || cashlessAsk(input.body)) {
      return { ...base, action: "cashless", mode: "card_only", executable: true, reason: "Отключить наличные заказы. Оставить только оплату картой." };
    }
    return { ...base, action: "cashless", executable: false, reason: "Уточните способ оплаты у водителя. Настройки не изменены." };
  }
  if (kind === "limit") return { ...base, action: "limit", executable: false, reason: "Водитель просит проверить или изменить лимит. Сам лимит не меняю." };
  if (kind === "express") return { ...base, action: "express", executable: true, reason: "Водитель просит подключить Экспресс на привязанной машине." };
  return { ...base, action: "none", executable: false, reason: "" };
}
export function decisionCard(plan) {
  const lines = [
    "🚕 " + (plan.driverLabel || "Водитель"),
    "🚘 " + (plan.carLine || "машина не указана"),
    "📋 Правильный класс — " + (plan.classLabel || "не указан")
  ];
  if (plan.action === "refund" || plan.kind === "refund" || plan.kind === "refund_status") {
    if (plan.charged != null) lines.push("💰 Списано — " + refundMoney(plan.charged) + " ₽");
    if (plan.correct != null) lines.push("✅ Должно быть — " + refundMoney(plan.correct) + " ₽");
    if (plan.amount != null && plan.executable) lines.push("💳 К возврату — " + refundMoney(plan.amount) + " ₽");
    if (plan.date) lines.push("📅 Дата списания — " + plan.date + " МСК");
    lines.push("📝 " + (plan.reason || "Нужна проверка сотрудника"));
  } else if (plan.action === "class") {
    lines.push("📝 Поставить класс «" + plan.targetLabel + "» и цену смены этого класса.");
    lines.push("Прошлые списания сами не пересчитываются.");
  } else if (plan.action === "shift_off") {
    lines.push("📝 Отключить текущую смену. Новые ежедневные списания по ней остановятся.");
  } else if (plan.action === "express") {
    lines.push("📝 Подключить Экспресс на этой машине. Класс и цена смены не меняются.");
  } else if (plan.action === "cashless" || plan.action === "limit") {
    lines.push("📝 " + plan.reason);
  } else if (plan.reason) {
    lines.push("📝 " + plan.reason);
  }
  if (!plan.executable) lines.push("Автоматически ничего не выполняю, пока сотрудник не выберет действие.");
  return lines.join("\n");
}
export function decisionButtons(plan) {
  if (plan.protocol !== "decision-v2") return null;
  if (plan.action === "refund" && plan.executable && plan.amount != null) {
    return { confirm: "🟢 Вернуть " + refundMoney(plan.amount) + " ₽", change: "🔵 Изменить сумму" };
  }
  if (plan.action === "cashless" && plan.mode === "card_only" && plan.executable === true) return { confirm: "🟢 Оставить только безнал", change: "" };
  if (plan.action === "class" && plan.executable) return { confirm: "🟢 Поставить " + plan.targetLabel, change: "" };
  if (plan.action === "shift_off" && plan.executable) return { confirm: "🟢 Отключить смену", change: "" };
  if (plan.action === "express" && plan.executable) return { confirm: "🟢 Подключить Экспресс", change: "" };
  return { confirm: "", change: "" };
}
export function isDecisionV2(approval) {
  return approval?.execution_result?.protocol === "decision-v2" && approval?.execution_result?.stage === "planned";
}
export function localReply(plan, lang) {
  const ru = plan.driverText || "";
  if (lang === "uz") return ru;
  return ru;
}
