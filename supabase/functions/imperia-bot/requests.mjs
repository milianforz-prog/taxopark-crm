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
  const origins = {
    cabinet: "Кабинет → Сменить авто по номеру",
    shift: "Включение смены → Выбор авто",
    new: "Добавление нового авто",
  };
  const contactFor = d => ({
    name: [d.last_name, d.first_name, d.middle_name].filter(Boolean).join(" "),
    phone: d.phone,
  });
  const clean = v => text(String(v || "—").replace(/[\r\n\t]/g," ").trim().slice(0,160));
  function staffText(o, contact, state, note, notified, decided) {
    const notes = {
      same_plate:"В Fleet другой ID при том же госномере. Проверьте обе карточки автомобиля.",
      changed:"Данные автомобиля, водителя или смены изменились.",
      price:"Цена или класс изменились. Нужно новое подтверждение.",
      busy:"Fleet временно ограничил запросы.",
      denied:"Fleet не разрешил операцию. Проверьте права парка.",
      rejected:"Fleet отклонил запрос. Проверьте привязку в Диспетчерской.",
      unverified:"Fleet не подтвердил новую привязку. Сверьте автомобиль в Диспетчерской.",
      no_fleet:"Не удалось получить подтверждение Fleet.",
      crm:"Привязка видна в Fleet, сохранение в CRM не подтверждено.",
      documents:"Данные нового автомобиля изменились или недоступны.",
      already:"Машина уже была привязана в Fleet. Повторная привязка не потребовалась.",
    };
    const title = {
      pending:"⏳ Ожидает решения",
      applying:"⏳ Сотрудник одобрил · проверяем Fleet",
      done:"✅ Одобрено · замена выполнена",
      declined:"❌ Отклонено",
      cancelled:"↩️ Водитель отозвал заявку",
      expired:"⌛ Срок заявки истёк",
      stale:"⚠️ Замена не выполнена",
      review:"⚠️ Замена не подтверждена",
    }[state] || "⚠️ Проверьте статус в Fleet и CRM";
    const lines=[
      "<b>"+title+"</b>", "<b>"+clean(p.name)+"</b> · Telegram",
      "Водитель · <b>"+clean(contact?.name)+"</b>",
      "Телефон · "+clean(contact?.phone),
      "Источник · "+(Object.hasOwn(origins,o.origin)?origins[o.origin]:"Бот водителя"),
      "", summary(words.ru,o).replace("Сейчас ·",state==="done"?"Было ·":"На момент заявки ·").replace("После замены ·",state==="done"?"Сейчас ·":"Запрошено ·"),
      o.shift ? (state==="done" ? "Новая цена со следующего списания. Доплаты нет." : "Активная смена. Без доплаты за сегодня.") : "Нет активной смены на момент заявки.",
    ];
    if(state==="pending")lines.push("",o.car.id?"Привязать авто в Fleet после проверки?":"Создать и привязать авто в Fleet после проверки?");
    if(state==="done")lines.push("Привязка в Fleet и запись в CRM подтверждены.");
    if(state==="stale"||state==="review")lines.push("Решение сотрудника · одобрено. Выполнение не подтверждено.");
    if(Object.hasOwn(notes,note))lines.push(notes[note]);
    if(state==="review")lines.push("Не повторяйте привязку до сверки.");
    if(decided && !["cancelled","applying"].includes(state))lines.push("Решение · "+clean(decided)+" МСК");
    if(["done","declined","review","stale"].includes(state))lines.push(notified ? "Telegram принял ответ водителю." : "Отправка ответа водителю не подтверждена.");
    return lines.join("\n");
  }
  async function cardsRpc(op,id,actor,more={}) {
    const {data,error}=await sb.rpc("park_vehicle_cards",{q:{park:p.id,key:k,id,actor,op,...more}});
    if(error)throw Error("cards_rpc");
    return data;
  }
  async function redraw(id, actor, msg, extra={}, snapshot=null) {
    const saved=snapshot || await cardsRpc("render",id,actor,extra);
    const o=saved?.offer;
    if(!o || o.park!==p.id || o.nonce!==id || !saved.cards || saved.state==="applying")return false;
    const copies=new Map(Object.entries(saved.cards).map(([chat,m])=>[Number(chat),Number(m)]));
    if(msg && saved.actor_staff && !copies.has(actor))copies.set(actor,msg);
    const body=staffText(o,saved.contact,saved.state,saved.note,saved.notified,saved.decided);
    const results=await Promise.allSettled([...copies].map(async([chat,m])=>{
      check(Number.isSafeInteger(chat)&&chat>0&&chat!==o.telegram&&Number.isSafeInteger(m)&&m>0);
      const r=await edit(chat,m,body,[]);
      check(r?.ok || String(r?.description).includes("message is not modified"));
    }));
    if(results.some(r=>r.status==="rejected"))console.warn("vehicle_card_edit_failed",k);
    return true;
  }
  const pause = ms => api.wait ? api.wait(ms) : new Promise(resolve=>setTimeout(resolve,ms));
  function fleetNote(e, fallback) {
    const status = Number(/Fleet HTTP (\d+)/.exec(String(e?.message))?.[1]);
    return status===429?"busy":[401,403].includes(status)?"denied":
      [400,404,409,422].includes(status)?"rejected":status>=500||e?.name==="TimeoutError"?"no_fleet":fallback;
  }
  const call = async (path, body) => {
    // These are list requests only. Never retry a write to Fleet.
    for(let i=0;;i++){
      try{return await fleet(p,path,body,{},AbortSignal.timeout(4500));}
      catch(e){
        if(i>=2 || !/^Fleet HTTP (429|502|503|504)\b/.test(String(e?.message)))throw e;
        await pause((i+1)*800);
      }
    }
  };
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
  async function quote(d, tg, car, nonce, original = null) {
    const seen = await current(d.id);
    // A prior external change is safe to reconcile only for the exact target in the signed-off offer.
    const exact = Boolean(original && car.id && seen?.status==="working" && same(seen,car) && same(original.car,car));
    if(original && seen && seen.id!==car.id && fullPlateKey(seen.number)===fullPlateKey(car.number))throw Error("same_plate");
    const before = exact ? original.before : seen;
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
      offer.origin=draft?"new":String(cq.data||"").startsWith("AC|")?"cabinet":"shift";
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
      const body=staffText(o,contactFor(d),"pending");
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
      const cards=results.flatMap((r,i)=>{
        const m=r.status==="fulfilled"&&r.value?.ok ? r.value.result : null;
        return m && m.chat?.id===recipients[i] && Number.isSafeInteger(m.message_id) && m.message_id>0
          ? [{chat:recipients[i],msg:m.message_id}]:[];
      });
      if(cards.length){
        try {
          const info=await cardsRpc("remember",id,tg,{cards});
          if(info?.offer)await redraw(id,tg,null,{},info);
        }catch{ console.warn("vehicle_card_record_failed",k); }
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
  async function decide(cq,id,staff,approve) {
    const actor=cq.from.id, msg=cq.message.message_id;
    if(!staff||cq.message.chat.id!==actor)return answer(cq.id,"Нет доступа",true);
    let result;
    try{result=await rpc(approve?"claim":"decline",id,actor);}
    catch{return answer(cq.id,"Ошибка проверки заявки. Обновите статус.",true);}
    const o=result?.offer;
    if(!o || o.park!==p.id || o.nonce!==id || o.telegram===actor ||
       result.state!==(approve?"applying":"declined")){
      const updated=await redraw(id,actor,msg).catch(()=>false);
      return answer(cq.id,updated?"Решение уже принято. Статус обновлён.":"Заявка обрабатывается, условия изменились или идёт списание. Проверьте карточку. Повторного действия нет.",!updated).catch(()=>{});
    }
    await answer(cq.id,approve?"Проверяю привязку в Fleet":"Заявка отклонена").catch(()=>{});
    let note=null, touched=false;
    if(approve){
      let step="changed";
      try{
        const d=await verifyDriver(o.telegram,o.driver);
        const fresh=await quote(d,o.telegram,o.car.id?await lookup(o.car.id):o.car,id,o);
        if(fresh && (fresh.price!==o.price || fresh.cls!==o.cls))step="price";
        check(fresh && equalOffer(o,fresh));
        let target=o.car.id;
        if(!target){
          step="documents";
          const draft=await draftFor(o.telegram,id);
          check(same(o.car,{id:null,brand:draft.brand,model:draft.model,number:draft.plate,year:draft.year}) && draft.carClass===o.cls);
          const matches=await api.findCarsByPlate(p,o.car.number);
          check(!matches.some(c=>fullPlateKey(c.number)===fullPlateKey(o.car.number)));
          check((await rpc("check",id,actor))?.state==="checked");
          touched=true;
          target=(await api.createCarInFleet(p,draft)).vehicle_id;
        }
        check(validId(target)&&target!==o.beforeId);
        const expected={...o.car,id:target};
        check(same(await lookup(target),expected));
        const latest=await current(o.driver);
        const exact=latest?.status==="working"&&same(latest,expected);
        if(!exact && latest && fullPlateKey(latest.number)===fullPlateKey(expected.number))throw Error("same_plate");
        if(!exact)check((latest?.id??null)===o.beforeId);
        check((await rpc("check",id,actor))?.state==="checked");
        touched=true;
        step="unverified";
        if(!exact){
          try{await api.bindCarToDriver(p,o.driver,target);}
          catch(e){step=fleetNote(e,"unverified");}
        }
        // Confirmation requires a read, even when PUT returned 200. No second write on timeout.
        let verified=false;
        for(const delay of [0,800,1800]){
          if(delay)await pause(delay);
          let actual;
          try{actual=await current(o.driver);}
          catch(e){step=fleetNote(e,step);break;}
          if(actual?.status==="working"&&same(actual,expected)){verified=true;break;}
          if(actual && actual.id!==o.beforeId) {
            if(fullPlateKey(actual.number)===fullPlateKey(expected.number))step="same_plate";
            break;
          }
        }
        check(verified);
        step="crm";
        result=await rpc("finish",id,actor,{vehicle:target});
        check(result?.state==="done");
      }catch(e){
        note=e?.message==="same_plate"?"same_plate":fleetNote(e,step);
        const failure=touched?"review":"stale";
        try{result=await rpc(failure,id,actor);}catch{result=null;}
        if(result?.state!==failure)result={state:"unknown"};
      }
    }
    await clear(o.telegram,id).catch(()=>{});
    const sent=await notify(o,result.state,actor);
    try{
      if(await redraw(id,actor,msg,{note}))return;
    }catch{console.warn("vehicle_status_read_failed",k);}
    // If the status RPC is down, preserve the original staff card and remove its actionable buttons.
    const short=staffText(o,null,result.state,note,sent);
    const original=cq.message?.text;
    if(original && original.includes("Водитель · ") && original.includes("Телефон · ")){
      const heading=original.split("\n").filter(x=>/^(Водитель · |Телефон · )/.test(x)).slice(0,2);
      if(heading.length===2)return edit(actor,msg,short.replace("Водитель · <b>—</b>\nТелефон · —",text(heading.join("\n"))),[]);
    }
    return edit(actor,msg,short,[]);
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
    if(pending)await redraw(id,tg,null).catch(()=>console.warn("vehicle_cancel_refresh",k));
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
