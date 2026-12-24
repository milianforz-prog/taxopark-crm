import {
  checkedPrice,
  fromCatalog,
  indexCatalog,
  token,
  vehicleKey,
} from "./vehicle.ts";
import catalog from "./data/spb_classifier.ts";
const models = indexCatalog(catalog.models);
const words = {
  ru: [
    "Смена автомобиля",
    "Сейчас",
    "После замены",
    "Цена смены",
    "Привязку подтвердит сотрудник парка. Доплаты за сегодня нет.",
    "Отправить сотруднику",
    "Отмена",
    "Заявка отправлена сотруднику. Авто пока не изменено.",
    "Сотрудник подтвердил замену. Авто проверено в Яндекс Про.",
    "Заявка отклонена. Авто не меняли.",
    "Данные изменились или недоступны. Проверьте авто и подайте заявку заново.",
    "Результат нужно проверить с сотрудником. Повторно заявку не отправляйте.",
    "Эта машина уже привязана.",
    "Отозвать заявку",
    "Заявка отменена.",
    "Кабинет",
    "Заявка уже есть или данные изменились. Проверьте статус у сотрудника.",
    "Не удалось передать заявку. Обратитесь к диспетчеру.",
    "Если смена включена, новая цена действует со следующего списания.",
    "Введите полный госномер. Замену подтвердит сотрудник парка.",
  ],
  ky: [
    "Унааны алмаштыруу",
    "Азыр",
    "Алмашкандан кийин",
    "Сменанын баасы",
    "Парк кызматкери ырастайт. Бүгүн кошумча төлөм жок.",
    "Кызматкерге жөнөтүү",
    "Жокко чыгаруу",
    "Өтүнмө кызматкерге жөнөтүлдү. Унаа азырынча өзгөргөн жок.",
    "Кызматкер ырастап, унаа Яндекс Продон текшерилди.",
    "Өтүнмө четке кагылды. Унаа өзгөргөн жок.",
    "Маалыматты кайра текшерип, жаңы өтүнмө бериңиз.",
    "Кызматкер менен тактаңыз. Өтүнмөнү кайталабаңыз.",
    "Бул унаа мурунтан байланышкан.",
    "Өтүнмөнү кайтарып алуу",
    "Өтүнмө жокко чыгарылды.",
    "Кабинет",
    "Өтүнмө бар же маалымат өзгөрдү. Кызматкерден тактаңыз.",
    "Өтүнмө жөнөтүлгөн жок. Диспетчерге кайрылыңыз.",
    "Смена активдүү болсо, жаңы баа кийинки төлөмдөн баштап колдонулат.",
    "Мамлекеттик номерди толук киргизиңиз. Кызматкер ырастайт.",
  ],
  uz: [
    "Avtomobilni almashtirish",
    "Hozir",
    "Almashtirilgandan keyin",
    "Smena narxi",
    "Park xodimi tasdiqlaydi. Bugun qo‘shimcha to‘lov yo‘q.",
    "Xodimga yuborish",
    "Bekor qilish",
    "Ariza xodimga yuborildi. Mashina hali o‘zgarmadi.",
    "Xodim tasdiqladi. Mashina Yandex Pro’da tekshirildi.",
    "Ariza rad etildi. Mashina o‘zgarmadi.",
    "Ma’lumotlarni tekshirib, qayta ariza yuboring.",
    "Natijani xodim bilan tekshiring. Arizani takrorlamang.",
    "Bu mashina allaqachon ulangan.",
    "Arizani qaytarib olish",
    "Ariza bekor qilindi.",
    "Kabinet",
    "Ariza mavjud yoki ma’lumot o‘zgardi. Xodimdan aniqlang.",
    "Ariza yetkazilmadi. Dispetcherga murojaat qiling.",
    "Smena faol bo‘lsa, yangi narx keyingi yechimdan amal qiladi.",
    "Davlat raqamini to‘liq kiriting. Xodim tasdiqlaydi.",
  ],
  tg: [
    "Иваз кардани мошин",
    "Ҳоло",
    "Баъд аз иваз",
    "Нархи навбат",
    "Корманди парк тасдиқ мекунад. Имрӯз пардохти иловагӣ нест.",
    "Ба корманд фиристодан",
    "Бекор кардан",
    "Дархост фиристода шуд. Мошин ҳоло иваз нашудааст.",
    "Корманд тасдиқ кард. Мошин дар Яндекс Про санҷида шуд.",
    "Дархост рад шуд. Мошин иваз нашуд.",
    "Маълумотро санҷед ва аз нав дархост фиристед.",
    "Натиҷаро бо корманд санҷед. Дархостро такрор накунед.",
    "Ин мошин аллакай пайваст аст.",
    "Бозхонди дархост",
    "Дархост бекор шуд.",
    "Ҳуҷраи шахсӣ",
    "Дархост ҳаст ё маълумот тағйир ёфт. Аз корманд пурсед.",
    "Дархост нарасид. Ба диспетчер муроҷиат кунед.",
    "Агар навбат фаъол бошад, нархи нав аз пардохти навбатӣ амал мекунад.",
    "Рақами давлатии пурраро нависед. Корманд тасдиқ мекунад.",
  ],
};
const lang = (code) => Object.hasOwn(words,code)?words[code]:words.ru;
export const platePrompt = (code) => lang(code)[19];
const check = (ok) => {
  if (!ok) throw Error("vehicle_check");
};
const text = (v) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(
    />/g,
    "&gt;",
  );
const label = (c) =>
  c
    ? [c.brand, c.model, c.year, c.number].filter(Boolean).map(text).join(" ")
    : "—";
const button = (caption, data) => ({ text: caption, callback_data: data });
const back = (L) => [[button("⬅️ " + L[15], "R")]];
const validId = (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(s);
const card = (c) => ({
  id: c.id ?? null,
  brand: c.brand,
  model: c.model,
  year: Number(c.year),
  number: c.number,
});
const same = (a, b) =>
  a?.id === b?.id && vehicleKey(a) === vehicleKey(b) &&
  Number(a?.year) === Number(b?.year) &&
  fullPlateKey(a?.number) === fullPlateKey(b?.number);

export function vehicleRequests(api) {
  const {
    k,
    sb,
    p,
    fleet,
    prices,
    send,
    edit,
    answer,
    setDialog,
    getDialog,
    linkedDriver,
    listStaffTelegramIds,
    readLanguage,
    labels,
  } = api;
  const rpc = async (op, id, actor, more = {}) => {
    const { data, error } = await sb.rpc("park_vehicle_step", {
      q: { op, id, park: p.id, key: k, actor, ...more },
    });
    if (error) throw Error("vehicle_step");
    return data;
  };
  const call = async (path, body) =>
    await fleet(p, path, body, {}, AbortSignal.timeout(7000));
  async function current(driver) {
    check(validId(driver));
    const res = await call("/v1/parks/driver-profiles/list", {
      query: {
        park: { id: p.fleet_park_id, driver_profile: { id: [driver] } },
      },
      fields: {
        driver_profile: ["id", "work_status"],
        car: ["id", "brand", "model", "number", "year", "category", "status"],
        account: [],
        park: ["id"],
        current_status: [],
      },
      limit: 1,
    });
    const x = res.driver_profiles?.[0];
    check(
      res.driver_profiles?.length === 1 && x.driver_profile?.id === driver &&
        x.driver_profile.work_status === "working" &&
        (!x.park?.id || x.park.id === p.fleet_park_id),
    );
    check(!x.car || validId(x.car.id));
    return x.car ?? null;
  }
  async function lookup(id) {
    check(validId(id));
    const { cars } = await call("/v1/parks/cars/list", {
      query: { park: { id: p.fleet_park_id, car: { id: [id] } } },
      fields: {
        car: ["id", "brand", "model", "year", "category", "number", "status"],
      },
      limit: 1,
    });
    check(
      cars?.length === 1 && cars[0].id === id && cars[0].status === "working",
    );
    return cars[0];
  }
  const verifyDriver = async (tg, driver) => {
    const linked = await linkedDriver(tg);
    check(
      linked?.driver?.id === driver && linked.driver.park_id === p.id &&
        linked.driver.work_status === "working",
    );
    return linked.driver;
  };
  async function quote(d, tg, car, nonce) {
    const before = await current(d.id);
    if (car.id && before?.id === car.id) return null;
    check(vehicleKey(car) && token(car.number).length >= 5);
    const cls = fromCatalog(k, car, models, new Date().getUTCFullYear());
    check(cls);
    const price = checkedPrice(k, cls, { [cls]: await prices(cls) });
    check(price);
    const { data: s, error } = await sb.from("shifts").select(
      "id,source,price,charge_count",
    ).eq("park_id", p.id).eq("driver_id", d.id).eq("status", "active")
      .maybeSingle();
    check(!error && (!s || s.source === "bot"));
    return {
      nonce,
      driver: d.id,
      telegram: tg,
      park: p.id,
      beforeId: before?.id ?? null,
      before: before ? card(before) : null,
      car: card(car),
      cls,
      price,
      oldVehicle: d.car_class_vehicle_id ?? null,
      oldClass: d.car_class ?? null,
      oldSource: d.car_class_source ?? null,
      shift: s?.id ?? null,
      oldPrice: s ? Number(s.price) : null,
      count: s?.charge_count ?? null,
    };
  }
  const summary = (L, o) =>
    [
      "🚗 <b>" + L[0] + "</b>",
      L[1] + " · " + label(o.before) +
      (o.oldClass ? " · " + text(labels[o.oldClass]) : ""),
      L[2] + " · " + label(o.car) + " · " + text(labels[o.cls]),
      L[3] + " · " + (o.oldPrice ? o.oldPrice + " ₽ → " : "") + "<b>" +
      o.price + " ₽</b>",
    ].join("\n");
  async function draftFor(tg, id) {
    const d = await getDialog(tg);
    check(
      d?.step === "vehicle_approval" && d.payload?.offer?.nonce === id &&
        d.payload.draft,
    );
    return d.payload.draft;
  }
  async function clear(tg, id) {
    await sb.from(k + "_dialog").delete().eq("telegram_id", tg).eq(
      "step",
      "vehicle_approval",
    ).eq("payload->offer->>nonce", id);
  }
  /** @param {object & {brand:string,model:string,plate:string,year:number,color:string,vin:string,registrationCertificate:string,transmission:string,fuelType:string,carClass:string} | null} [draft] */
  async function preview(cq, d, id, draft = null) {
    const tg = cq.from.id,
      msg = cq.message.message_id,
      L = lang(await readLanguage(sb, tg));
    if (cq.message.chat.id !== tg) return;
    try {
      const fresh = await verifyDriver(tg, d.id);
      const car = draft
        ? {
          id: null,
          brand: draft.brand,
          model: draft.model,
          number: draft.plate,
          year: draft.year,
        }
        : await lookup(id);
      const offer = await quote(fresh, tg, car, crypto.randomUUID());
      if (!offer) return edit(tg, msg, L[12], back(L));
      if (draft) draft.carClass = offer.cls;
      await setDialog(tg, "vehicle_approval", { offer, draft, at: Date.now() });
      return edit(tg, msg, summary(L, offer) + "\n\n" + L[4] + " " + L[18], [
        [button("📨 " + L[5], "VCS|" + offer.nonce)],
        [button("❌ " + L[6], "VCX|" + offer.nonce)],
      ]);
    } catch {
      return edit(tg, msg, L[10], back(L));
    }
  }
  async function submit(cq, id) {
    const tg = cq.from.id,
      msg = cq.message.message_id,
      L = lang(await readLanguage(sb, tg));
    const show = (a, kb = back(L)) => edit(tg, msg, L[a], kb);
    if (cq.message.chat.id !== tg) return answer(cq.id, "", true);
    await answer(cq.id);
    const dialog = await getDialog(tg);
    const o = dialog?.payload?.offer;
    if (
      dialog?.step !== "vehicle_approval" || o?.nonce !== id ||
      o?.telegram !== tg || o.park !== p.id ||
      !(Date.now() - dialog.payload.at < 900000)
    ) return show(10);
    let pending = false;
    try {
      const d = await verifyDriver(tg, o.driver);
      const target = o.car.id ? await lookup(o.car.id) : o.car;
      const refreshed = await quote(d, tg, target, id);
      if (!refreshed || !equalOffer(o, refreshed)) return show(10);
      const recipients = [
        ...new Set((await listStaffTelegramIds(sb)).map(Number)),
      ].filter((n) => Number.isSafeInteger(n) && n > 0 && n !== tg);
      if (!recipients.length) return show(17);
      if ((await rpc("submit", id, tg, { offer: o }))?.state !== "pending") {
        return show(16);
      }
      pending = true;
      const name = [d.last_name, d.first_name, d.middle_name].filter(Boolean)
        .join(" ");
      const body = "<b>" + text(p.name) + "</b> · " + text(name || "Водитель") +
        "\n" + summary(words.ru, o) + "\n\n" +
        (o.car.id
          ? "Привязать авто в Fleet"
          : "Создать авто в Fleet и привязать") +
        " после проверки. " + words.ru[18] + " Без списания сейчас.";
      const markup = {
        inline_keyboard: [[
          button("✅ Подтвердить", "VCA|" + id),
          button("❌ Отклонить", "VCR|" + id),
        ]],
      };
      const results = await Promise.allSettled(
        recipients.map((n) => send(n, body, markup)),
      );
      if (
        !results.some((r) => r.status === "fulfilled" && r.value?.ok === true)
      ) {
        await rpc("undelivered", id, tg);
        return show(17);
      }
      if (o.car.id) await clear(tg, id);
      return show(7, [[button(L[13], "VCZ|" + id)], ...back(L)]);
    } catch {
      return show(pending ? 16 : 10);
    }
  }
  function equalOffer(a, b) {
    return [
      "driver",
      "telegram",
      "park",
      "beforeId",
      "cls",
      "price",
      "oldVehicle",
      "oldClass",
      "oldSource",
      "shift",
      "oldPrice",
      "count",
    ].every((prop) => a[prop] === b[prop]) && same(a.car, b.car);
  }
  async function notify(o, state, actor) {
    try {
      await verifyDriver(o.telegram, o.driver);
      const L = lang(await readLanguage(sb, o.telegram));
      const msg = state === "done"
        ? L[8] + "\n" + summary(L, o) + "\n" + L[18]
        : L[{ declined: 9, review: 11, stale: 10 }[state]];
      if (!msg) return false;
      const result = await send(o.telegram, msg, { inline_keyboard: back(L) });
      if (result?.ok !== true) return false;
      await rpc("notified", o.nonce, actor);
      return true;
    } catch {
      return false;
    }
  }
  async function decide(cq, id, staff, approve) {
    const actor = cq.from.id;
    if (!staff || cq.message.chat.id !== actor) {
      return answer(cq.id, "Нет доступа", true);
    }
    let result;
    try {
      result = await rpc(approve ? "claim" : "decline", id, actor);
    } catch {
      return answer(cq.id, "Ошибка проверки заявки. Обновите статус.", true);
    }
    const o = result?.offer;
    if (
      !o || o.park !== p.id || o.nonce !== id || o.telegram === actor ||
      result.state !== (approve ? "applying" : "declined")
    ) {
      return answer(
        cq.id,
        "Заявка уже обработана, условия изменились или сейчас идёт списание. Проверьте карточку.",
        true,
      );
    }
    await answer(cq.id).catch(() => {});
    let touched = false;
    if (approve) {
      try {
        const d = await verifyDriver(o.telegram, o.driver);
        const fresh = await quote(
          d,
          o.telegram,
          o.car.id ? await lookup(o.car.id) : o.car,
          id,
        );
        check(fresh && equalOffer(o, fresh));
        let target = o.car.id;
        if (!target) {
          const draft = await draftFor(o.telegram, id);
          check(
            same(o.car, {
              id: null,
              brand: draft.brand,
              model: draft.model,
              number: draft.plate,
              year: draft.year,
            }) && draft.carClass === o.cls,
          );
          const matches = await api.findCarsByPlate(p, o.car.number);
          check(
            !matches.some((c) =>
              fullPlateKey(c.number) === fullPlateKey(o.car.number)
            ),
          );
          check((await rpc("check", id, actor))?.state === "checked");
          touched = true;
          target = (await api.createCarInFleet(p, draft)).vehicle_id;
        }
        check(validId(target) && target !== o.beforeId);
        check(same(await lookup(target), { ...o.car, id: target }));
        check(((await current(o.driver))?.id ?? null) === o.beforeId);
        check((await rpc("check", id, actor))?.state === "checked");
        touched = true;
        try {
          await api.bindCarToDriver(p, o.driver, target);
        } catch { /* Only the read-back can establish the outcome. */ }
        const actual = await current(o.driver);
        check(
          actual?.status === "working" &&
            same(actual, { ...o.car, id: target }),
        );
        result = await rpc("finish", id, actor, { vehicle: target });
        check(result?.state === "done");
      } catch {
        const state = touched ? "review" : "stale";
        try {
          result = await rpc(state, id, actor);
        } catch {
          result = null;
        }
        if (result?.state !== state) result = { state: "unknown" };
      }
    }
    const state = result.state;
    await clear(o.telegram, id).catch(() => {});
    const sent = await notify(o, state, actor);
    const status = {
      done: "✅ Привязка проверена в Fleet и сохранена. Доплат нет.",
      declined: "Отклонено. Машина не менялась.",
      stale: "Условия изменились или Fleet недоступен. Замена не выполнена.",
      review: "⚠️ Проверьте Fleet и CRM вручную. Не повторяйте привязку.",
      unknown: "⚠️ Неизвестный результат. Сверьте Fleet и CRM.",
    };
    return edit(
      actor,
      cq.message.message_id,
      summary(words.ru, o) + "\n\n" + status[state] +
        (sent
          ? "\nВодитель уведомлён."
          : "\nДоставка водителю не подтверждена."),
      [],
    );
  }
  async function cancel(cq, id, pending) {
    const tg = cq.from.id, L = lang(await readLanguage(sb, tg));
    if (cq.message.chat.id !== tg) return answer(cq.id);
    if (
      pending
        ? (await rpc("cancelled", id, tg))?.state !== "cancelled"
        : (await getDialog(tg))?.payload?.offer?.nonce !== id
    ) {
      return answer(cq.id, L[16], true);
    }
    await clear(tg, id);
    await answer(cq.id);
    return edit(tg, cq.message.message_id, L[14], back(L));
  }
  return { preview, submit, decide, cancel, current };
}
export const fullPlateKey = (raw) =>
  token(raw).replace(
    /[авекмнорстух]/g,
    (x) => "abekmhopctyx"["авекмнорстух".indexOf(x)],
  );
export function displayedTariff(k, d, car) {
  const oldKey = vehicleKey({ brand: d?.car_brand, model: d?.car_model });
  const selected = d?.car_class;
  const calculated = fromCatalog(k, car, models, new Date().getUTCFullYear());
  const sameID = d?.car_class_vehicle_id
    ? d.car_class_vehicle_id === car.id
    : (Boolean(fullPlateKey(d?.car_number)) &&
      fullPlateKey(d?.car_number) === fullPlateKey(car.number) &&
      (!oldKey || oldKey === vehicleKey(car)));
  if (
    sameID && selected && ["catalog", "manual"].includes(d?.car_class_source) &&
    checkedPrice(k, selected, { [selected]: 1 })
  ) return selected;
  return calculated;
}
