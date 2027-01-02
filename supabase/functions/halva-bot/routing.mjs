// Read-only answers and routing. A model never supplies commands or parameters.
import { requestKind, needsStaff, cashlessAsk, cashlessNegated, classChangeAsk, isShiftPriceInquiry } from "./decision.ts";
import { approvalIntent, isPriceCheck } from "./approval_actions.ts";
import { driverReply, detectReplyLanguage, answerMatchesLanguage } from "./dispatcher.ts";
import { refundAsk } from "./refund.ts";
const labels={econom:"Эконом",comfort:"Комфорт",comfort_plus:"Комфорт+",business:"Бизнес",premier:"Премьер",ultima:"Ультима",minivan:"Минивэн"};
const hasAction=/поменя|перевед|измен|исправ|устано|постав|верн|возвр|подключ|добав|включ|отключ|сними|удали|убери|открой|открыть|кайтар|өчүр|кошуп|qaytar|o.chir|ulang/iu;
const chargeAsk=/спис|снял|сним|удерж|лишн|верн|возвр|кайтар|qaytar|yechildi|чегерил/iu;
const classAsk=/(?:открой|открыть|включи|поменя|смени|постав|перевед|исправ).{0,40}(?:класс|тариф|комфорт|эконом|минивэн|категори)|(?:класс|тариф).{0,24}(?:минивэн|минивен|комфорт|эконом|открой|открыть|поменя)/iu;
export function cashlessOnlyAsk(body){
 const x=String(body||"").toLowerCase().replace(/ё/g,"е");
 if(/включ.{0,24}налич|наличн.{0,24}включ|оплату наличными включ/.test(x)&&!/безнал|карт/.test(x))return false;
 if(cashlessNegated(body)||!cashlessAsk(body))return false;
 const ask=refundAsk(body);
 if(ask.wantsRefund||ask.status||chargeAsk.test(x)||classChangeAsk(body)||classAsk.test(x))return false;
 if(/(?:отключ|выключ).{0,24}смен|смен.{0,24}(?:отключ|выключ)/.test(x))return false;
 return true;
}
export function missingFactTalk(text){
 return /не видно|не указан|неизвестн|в текущих данных|данных этого обращения нет|не виден|в данных нет|статус.{0,20}не/i.test(String(text||""));
}
export function infoQuestion(body){
 const x=String(body||"").toLowerCase().replace(/ё/g,"е");
 if(isShiftPriceInquiry(body))return true;
 if(hasAction.test(x)&&!/какой|какая|сколько|почему|что сейчас|уже/.test(x))return false;
 return /какой|какая|сколько|почему|что сейчас|смен|тариф|класс|цен|баланс|спис|безнал|налич/.test(x);
}
export function queueKinds(body,original){
 const k=requestKind(body),x=String(body||"");
 if(original.includes("contact"))return original;
 if(/не (?:надо|нужно|хочу)|не (?:меня|отключ|включ|возвращ|снимай)|отменяю/i.test(x))return [];
 if(isShiftPriceInquiry(body))return [];
 if(/(?:поменя|смен|измен|замен).{0,28}(?:телефон|номер телефона)|(?:телефон|номер телефона).{0,20}(?:поменя|смен|измен|замен)|новый номер телефона/i.test(x)&&!/карт/.test(x))return ["pricing"];
 if(k==="info"&&!chargeAsk.test(x)&&!classAsk.test(x)&&!cashlessOnlyAsk(x)&&approvalIntent(x).type==="manual")return [];
 if(k==="shift_off")return ["shift_off"];
 if(k==="cashless"||cashlessOnlyAsk(x))return ["pricing"];
 if(k==="class"||classChangeAsk(x)||classAsk.test(x))return ["pricing"];
 if(needsStaff(k)||approvalIntent(x).type!=="manual"||refundAsk(x).wantsRefund&&!refundAsk(x).status)return ["pricing"];
 if(chargeAsk.test(x))return ["pricing"];
 if(hasAction.test(x)&&(/комфор|эконом|класс|категори|тариф|смен|безнал|экспресс|спис|баланс|долг|лимит|карт|налич|минивэн|smena|акча|возврат|вернит|кайтар|qaytar/i.test(x)||original.length))return ["pricing"];
 if(/дважды|повторн|два раза|лишн|ошибоч|неверн|неправильн|эки жолу|ikki marta/iu.test(x)&&isPriceCheck(x))return ["pricing"];
 return [];
}
export function crmFactReply(body,f,plan,lang){
 const x=String(body||"").toLowerCase().replace(/ё/g,"е");
 const pick=(ru,ky,uz,tg)=>({ky,uz,tg})[lang]||ru;
 const cls=labels[f.carClass]||f.carClass||"";
 const cost=Number(f.shiftActive?f.shiftPrice:f.correctPrice);
 const lead=cls?pick("Сейчас в парке класс «"+cls+"». ","Азыр паркта «"+cls+"» классы. ","Hozir parkda «"+cls+"» toifasi. ","Ҳоло дар парк синфи «"+cls+"». "):"";
 const price=cost>0?pick("Цена смены "+cost+" ₽ в сутки. ","Смена баасы күнүнө "+cost+" ₽. ","Smena narxi kuniga "+cost+" ₽. ","Нархи баст "+cost+" ₽ дар як рӯз. "):"";
 const shift=f.shiftActive===true?pick("Смена активна. ","Смена активдүү. ","Smena faol. ","Баст фаъол аст. "):f.shiftActive===false?pick("Сейчас активной смены нет. ","Азыр активдүү смена жок. ","Hozir faol smena yo‘q. ","Басти фаъол нест. "):"";
 const last=(f.charges||[])[(f.charges||[]).length-1]||"";
 const chargeLine=last?pick("Последнее списание: "+last+". ","Акыркы төлөм: "+last+". ","Oxirgi to‘lov: "+last+". ","Пардохти охирин: "+last+". "):"";
 if(/баланс|остаток|balans/.test(x)&&Number.isFinite(f.balance))return pick("По последним данным на балансе ","Акыркы маалымат боюнча баланс ","Oxirgi ma’lumot bo‘yicha balans ","Бақияи охирин ")+f.balance+" ₽.";
 if(chargeAsk.test(x)&&(chargeLine||lead||price))return [lead,price,shift,chargeLine,pick("Возврат делает сотрудник после проверки.","Кайтарууну кызматкер текшерет.","Qaytarishni xodim tekshiradi.","Корманд месанҷад.")].filter(Boolean).join(" ");
 if((/класс|тариф|комфорт|эконом|минивэн|цен|смен/.test(x)||infoQuestion(body))&&(lead||price||shift)){
   const already=plan?.kind==="class"&&plan?.targetClass&&f.carClass===plan.targetClass?pick("Этот класс уже стоит. ","Бул класс мурунтан эле турат. ","Bu toifa allaqachon turibdi. ","Ин синф аллакай гузошта шудааст. "):"";
   const wait=hasAction.test(x)&&plan?.kind&&plan.kind!=="info"?pick("Изменение делает сотрудник после подтверждения.","Өзгөртүүнү кызматкер ырастайт.","O‘zgarishni xodim tasdiqlaydi.","Тағйирро корманд тасдиқ мекунад."):"";
   return [lead,price,shift,already,wait].filter(Boolean).join(" ");
 }
 if(cashlessOnlyAsk(body)&&f.cashless)return pick("Сейчас уже включены только безналичные заказы.","Азыр безнакталай буйрутмалар гана күйүк.","Hozir faqat naqdsiz buyurtmalar yoqilgan.","Ҳоло танҳо фармоишҳои ғайринақдӣ фаъоланд.");
 return "";
}
export function localSupport(body,f,plan,lang,history){
 const known=crmFactReply(body,f,plan,lang);
 if(known)return known;
 const x=String(body||"").toLowerCase(),pick=(ru,ky,uz,tg)=>({ky,uz,tg})[lang]||ru;
 const cls=labels[f.carClass]||"";
 const cost=Number(f.shiftActive?f.shiftPrice:f.correctPrice);
 const lead=cost>0&&cls?pick("Класс «"+cls+"», смена "+cost+" ₽ в сутки. ","«"+cls+"» классы, смена күнүнө "+cost+" ₽. ","«"+cls+"» toifasi, kunlik smena "+cost+" ₽. ","Синфи «"+cls+"», нархи баст "+cost+" ₽ дар як рӯз. "):"";
 if(/вывод|вывес|акча чыгар|pul yech|пул еч/.test(x))return pick("В Яндекс Про откройте «Баланс» и проверьте способ выплаты. Если вывод не проходит, напишите текст ошибки без личных данных и кодов.","Яндекс Продон «Балансты» ачып, төлөм ыкмасын текшериңиз. Жеке маалыматсыз катанын текстин жазыңыз.","Yandex Pro’da balansni oching va to‘lov usulini tekshiring. Shaxsiy ma’lumot va kodsiz xato matnini yozing.","Дар Яндекс Про бақия ва роҳи пардохтро санҷед. Хатогиро бе маълумоти шахсӣ нависед.");
 if(plan.kind==="additional_tariff")return pick("Понял, нужен ещё один тариф для заказов с сохранением текущего. Класс смены от этого не меняется. Сотрудник проверит доступность по машине.","Кошумча тарифти кызматкер текшерет. Сменанын классы өзгөргөн жок.","Qo‘shimcha tarifni xodim tekshiradi. Smena toifasi o‘zgarmadi.","Корманд тарифи иловагиро месанҷад. Синфи баст тағйир наёфт.");
 if(plan.kind==="refund"||plan.kind==="refund_status"||isPriceCheck(body)&&/спис|снял|минус|удерж|акча|yech|чегер|кайтар/.test(x)){
   const last=(f.transactions||[]).filter(t=>Number(t.amount)<0&&/смена/i.test(t.description||"")&&Date.parse(t.event_at)>0).sort((a,b)=>Date.parse(b.event_at)-Date.parse(a.event_at))[0];
   const amount=last?Math.abs(Number(last.amount))+" ₽":null;
   const dt=last?new Date(Date.parse(last.event_at)+10800000).toISOString().slice(5,16).replace(/(\d\d)-(\d\d)T/,"$2.$1 "):"";
   const fact=amount?pick("Последнее списание за смену — "+amount+" ("+dt+" МСК). ","Акыркы смена төлөмү "+amount+" ("+dt+" МСК). ","Oxirgi smena to‘lovi "+amount+" ("+dt+" MSK). ","Пардохти охирини баст "+amount+" ("+dt+" МСК). "):"";
   if(plan.executable&&plan.action==="refund")return lead+pick("К проверке сотрудника подготовлен возврат "+plan.amount+" ₽. Зачисление возможно после подтверждения.","Кызматкер "+plan.amount+" ₽ кайтарууну ырасташы керек.","Xodim "+plan.amount+" ₽ qaytarishni tasdiqlashi kerak.","Корманд бояд баргардонидани "+plan.amount+" ₽-ро тасдиқ кунад.");
   return lead+fact+pick("Уточните дату и время спорного списания, если это другая операция. Возврат требует проверки сотрудника.","Башка төлөм болсо, күнүн жана убактысын жазыңыз. Кайтарууну кызматкер текшерет.","Boshqa to‘lov bo‘lsa, sanasi va vaqtini yozing. Qaytarishni xodim tekshiradi.","Агар пардохти дигар бошад, сана ва вақтро нависед. Корманд месанҷад.");
 }
 if(plan.kind==="shift_off")return (f.shiftActive?lead:"")+pick(f.shiftActive?"Снять смену до истечения 144 часов может сотрудник. Пока смена активна, ежедневная оплата продолжается.":"Сейчас активной смены нет.",f.shiftActive?"144 саатка чейин кызматкер гана өчүрө алат. Смена активдүү болсо, күн сайын төлөм алынат.":"Азыр активдүү смена жок.",f.shiftActive?"144 soatgacha faqat xodim o‘chira oladi. Smena faol bo‘lsa, kunlik to‘lov davom etadi.":"Hozir faol smena yo‘q.",f.shiftActive?"То 144 соат танҳо корманд метавонад бастро қатъ кунад. Пардохт ҳар рӯз идома дорад.":"Басти фаъол нест.");
 if(["express","cashless","class","limit"].includes(plan.kind)){
   return lead+pick("Для изменения нужно подтверждение сотрудника. Пока действуют текущие условия.","Өзгөртүүнү кызматкер ырасташы керек. Азыркы шарттар күчүндө.","O‘zgarishni xodim tasdiqlashi kerak. Hozirgi shartlar amal qiladi.","Тағйирро корманд бояд тасдиқ кунад. Шартҳои ҷорӣ амал мекунанд.");
 }
 if(/баланс|остаток|balans/.test(x)&&Number.isFinite(f.balance))return pick("По последним данным на балансе ","Акыркы маалымат боюнча баланс ","Oxirgi ma’lumot bo‘yicha balans ","Бақияи охирин ")+f.balance+" ₽.";
 if(/бонус|пригла|реферал/.test(x)&&lang==="ru"&&f.bonusLine?.startsWith("Приглашено"))return f.bonusLine+" Если начисления не хватает, уточните дату приглашения.";
 if(lead&&/смен|тариф|комфорт|класс|цен|smena|narxi/.test(x)&&!hasAction.test(x))return lead+pick(f.shiftActive?"Смена активна. Оплата списывается ежедневно, даже без заказов.":"Сейчас активной смены нет.",f.shiftActive?"Смена активдүү. Заказ жок болсо да төлөм күн сайын алынат.":"Активдүү смена жок.",f.shiftActive?"Smena faol. Buyurtmasiz ham kunlik to‘lov yechiladi.":"Faol smena yo‘q.",f.shiftActive?"Баст фаъол аст. Ҳатто бе фармоиш пардохт ҳар рӯз гирифта мешавад.":"Басти фаъол нест.");
 if(/^(привет|спасибо|здравствуйте|салам|саламатсызбы|рахмат|спс|салом|salom|rahmat)[. !]*$/i.test(x))return driverReply(plan,f,lang,body,history);
 return "";
}
export function safeModelAnswer(raw,lang,body,plan){
 const s=String(raw||"").trim();
 if(!s||!answerMatchesLanguage(s,lang,body))return "";
 if(/(?:возврат (?:провед[её]н|оформлен)|деньги (?:уже )?(?:зачислены|вернулись)|смен[ау] (?:уже )?(?:отключил|выключил|отключена|завершена)|класс (?:измен[её]н|установлен)|тариф (?:измен[её]н|подключ[её]н)|кайтарылды|qaytarildi|o.chirildi)/iu.test(s))return "";
 if(/^(обращение передано сотруднику|сообщение у сотрудника|сотрудник ответит|билдирүүңүз кызматкерде|xabaringiz xodimda).{0,55}$/iu.test(s))return "";
 return s;
}
