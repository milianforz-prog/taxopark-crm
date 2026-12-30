// Staff UI. Drafting a proposal is read-only in Fleet. Only a fresh, stored
// revision, claimed once in the park's table, may enter the writer.
import { buildDecision, decisionCard, decisionButtons, isAdditionalTariff } from "./decision.ts";
import { isPriceCheck } from "./approval_actions.ts";
import { getApproval, staffApprovalsPage } from "./approvals.ts";
import { detectReplyLanguage, hideBalanceLimitTalk } from "./dispatcher.ts";

const esc=s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const btn=(text,callback_data)=>({text,callback_data});
const stamp=()=>crypto.randomUUID().replaceAll("-","").slice(0,9);
const cleanPhone=v=>String(v||"").replace(/\D/g,"").slice(-10);
const labels={econom:"Эконом",minivan:"Минивэн",comfort:"Комфорт",comfort_plus:"Комфорт+",business:"Бизнес",premier:"Премьер",ultima:"Ультима"};
const verb={class:"class",shift_off:"off",cashless:"cashless",express:"express",refund:"refund"};
const stale="Условия изменились. Откройте решение ещё раз. Операция не запускалась.";

function revOnly(q,old){
  if(!old) return q.is("execution_result",null);
  if(old.rev)return q.eq("execution_result->>rev",old.rev).eq("execution_result->>stage",old.stage);
  if(!old.stage)throw Error("legacy");
  return q.is("execution_result->>rev",null).eq("execution_result->>stage",old.stage);
}
export function signature(p){
 return JSON.stringify([p.action,p.mode,p.targetClass,p.newPrice,p.amount,p.txId,p.refundKind,p.charged,p.correct,p.carClass,p.correctPrice,p.shiftPrice,p.vehicle,p.shift,p.request,p.driver,p.park,p.link,p.choice,p.executable,p.active,p.cashless,p.express]);
}
export function confirmedIntent(plan){
 if(!plan?.executable||!Object.hasOwn(verb,plan.action)||!plan.driver||!plan.park) return {type:"manual"};
 if(plan.action==="class"&&(!Object.hasOwn(labels,plan.targetClass)||!(plan.newPrice>0)))return {type:"manual"};
 return {type:verb[plan.action],cls:plan.targetClass};
}
export function approvalEngine(ctx){
 const {sb,prefix,send,edit,answer,setDialog,clearDialog,loadFacts,price,execute,readLanguage,review,park,percent,afterConfirm}=ctx;
 const imp=prefix==="imperia";
 const table=()=>sb.from(prefix+"_staff_approvals");
 const msgTable=()=>sb.from(prefix+"_messages");
 const active=async(staff,tg)=>{
   if(!staff?.id)return false;
   const r=await sb.from(prefix+"_staff").select("id").eq("id",staff.id).eq("active",true).eq("telegram_id",tg).maybeSingle();
   return !r.error&&r.data?.id===staff.id;
 };
 async function message(row){
   const {data:m,error}=await msgTable().select("*").eq("id",row.message_id).eq("direction","in").single();
   if(error||!m||m.thread_key!==row.thread_key||m.driver_id!==row.driver_id||Number(m.driver_telegram_id)!==row.driver_telegram_id)throw Error("message");
   return m;
 }
 async function identity(row,p){
   const [l,d]=await Promise.all([
     sb.from(prefix+"_telegram").select("driver_id,phone,linked_at").eq("telegram_id",row.driver_telegram_id).single(),
     sb.from("drivers").select("id,first_name,last_name,phone,car_class,work_status").eq("park_id",p.id).eq("id",row.driver_id).single()
   ]);
   const phone=cleanPhone(d.data?.phone);
   if(l.error||d.error||!row.driver_id||d.data?.work_status!=="working"||l.data?.driver_id!==row.driver_id||
     phone.length!==10||cleanPhone(l.data?.phone)!==phone||!(Date.parse(l.data?.linked_at)<=Date.parse(row.created_at)))return null;
   return {d:d.data,linked:l.data.linked_at};
 }
 async function preview(row,m,p,choice=""){
   const manual=(reason)=>({protocol:"decision-v2",kind:"manual",action:"manual",reason,executable:false});
   if(!row.driver_id)return manual("Профиль водителя не привязан. Уточните данные через кабинет.");
   const person=await identity(row,p);
   if(!person)return manual("Привязка или статус изменились. Сверьте профиль.");
   const f=await loadFacts(row.driver_telegram_id,m.body,true,true);
   if(!f.driverId||f.driverId!==row.driver_id||f.park?.id!==p.id||f.carClass!==(person.d.car_class||""))return manual("Сверьте привязку к парку.");
   const input={body:m.body,transactions:f.transactions,carClass:f.carClass,correctPrice:f.correctPrice,shiftPrice:f.shiftPrice,car:f.car,driverLabel:"Водитель"};
   let plan=buildDecision(input);
   if(choice){
     if(!Object.hasOwn(labels,choice)||!canChoose(row,m,plan))throw Error("choice");
     plan={...plan,action:"class",kind:"class",executable:true,targetClass:choice,targetLabel:labels[choice],reason:"Класс выбрал сотрудник."};
   }
   const shift=await sb.from("shifts").select("id,price,source,started_at").eq("driver_id",row.driver_id).eq("park_id",p.id).eq("status","active").maybeSingle();
   if(shift.error||!!shift.data!==f.shiftActive||shift.data&&Number(shift.data.price)!==f.shiftPrice)return manual("Не удалось однозначно определить активную смену.");
   const s=shift.data;
   const bound={...plan,choice,request:m.id,driver:row.driver_id,park:p.id,link:person.linked,vehicle:f.car?.id||"",shift:s?.id||"",active:!!s,
     express:!!f.expressOn,cashless:!!f.cashless,carLine:f.carLine||"нет данных",driverLabel:[person.d.last_name,person.d.first_name].filter(Boolean).join(" ")||"Водитель"};
   const stop=reason=>({...bound,executable:false,action:"manual",reason});
   if(!plan.executable)return stop(plan.reason||"Выберите ответ или уточните запрос у водителя.");
   if(s&&(s.source!=="bot"||!(Date.parse(s.started_at)<=Date.parse(m.created_at))))return stop("Сейчас действует другая смена. Требуется новое обращение.");
   if(plan.action==="shift_off"&&!s)return stop("Активной смены нет.");
   if(["class","express"].includes(plan.action)&&!f.car?.id)return stop("Нет подтверждения автомобиля Fleet.");
   if(plan.action==="class"){
     bound.newPrice=Number(await price(plan.targetClass));
     if(!Object.hasOwn(labels,plan.targetClass)||!Number.isFinite(bound.newPrice)||bound.newPrice<=0)return stop("Цена класса не определена.");
     if(f.carClass===plan.targetClass&&(!s||Number(s.price)===bound.newPrice))return stop("Класс и цена уже соответствуют запросу.");
   }
   if(plan.action==="express"&&f.expressOn)return stop("Экспресс уже включён.");
   if(plan.action==="cashless"&&(!["i2","hv"].includes(prefix)||plan.mode!=="card_only"||f.cashless))return stop("Проверьте текущий способ оплаты и условия парка.");
   if(plan.action==="refund"&&(Date.parse(m.created_at)<Date.now()-48*3600000||!plan.txId||!Number.isFinite(plan.amount)||plan.amount<=0||!f.transactionsOk||!row.execution_result?.newRequest))return stop("Нужна новая проверенная заявка с точным списанием. Деньги не менялись.");
   if(!Object.hasOwn(verb,plan.action))return stop("Действие требует сотрудника.");
   return bound;
 }
 function canChoose(row,m,plan){
   return !!row.driver_id&&row.kinds.includes("pricing")&&!isAdditionalTariff(m.body)&&
     !["refund","refund_status","limit","shift_off","cashless","express","additional_tariff"].includes(plan?.kind)&&
     /тариф|класс|комфорт|эконом|comfort|тариф|бизнес|премьер|ультима|минивэн|минивен|minivan/iu.test(m.body)&&
     !/подключ|добав|убер|отключ|заказ|кошуп|улан|qaytar|кайтар|возвр|верн|спис|снял|налич/iu.test(m.body);
 }
 async function persist(row,result,fields={}){
   const q=table().update({...fields,execution_result:result}).eq("id",row.id).eq("status","pending");
   const r=await revOnly(q,row.execution_result).select("id").maybeSingle();
   if(r.error)throw Error("save");
   return !!r.data;
 }
 async function card(chat,mid,row,extra=""){
   const r=row.execution_result||{},plan=r.plan||{},open=row.status==="pending",working=r.stage==="running",locked=r.stage==="review";
   const state=working?"⏳ Выполняется, не повторяйте":locked?"⚠️ Сверить вручную, не повторять":open?"⏳ Ожидает решения":row.status==="rejected"?"Отклонено":r.stage==="manual_done"?"✅ Завершено сотрудником":r.stage==="done"?"✅ Выполнено":"Решение записано";
   const lines=[state,row.created_at?new Date(row.created_at).toLocaleString("ru-RU",{timeZone:"Europe/Moscow"})+" МСК":"","Парк · "+ctx.label,extra];
   const kb=[];
   const user=row.driver_id?(await sb.from("drivers").select("last_name,first_name,phone").eq("id",row.driver_id).eq("park_id",(await park()).id).maybeSingle()).data:null;
   lines.push(user?[user.last_name,user.first_name,user.phone].filter(Boolean).join(" "):"Проверьте привязку водителя",String(row.body_preview||"").slice(0,500));
   if(open&&!working&&!locked&&r.rev){
     const key=row.id+"|"+r.rev;
     if(plan.executable){
       const b=decisionButtons(plan);
       const label=b?.confirm;
       lines.push(decisionCard(plan),plan.newPrice?"Цена после подтверждения · "+plan.newPrice+" ₽":"",plan.action==="shift_off"?"Условия без смены · "+percent+"%":"");
       if(label)kb.push([btn(label,"SAPC|"+key)]);
       if(plan.action==="refund")kb.push([btn("Изменить сумму · сверить","SAPN|"+key)]);
     }else lines.push(plan.reason||"Требуется уточнение.");
     if(r.canCheck)kb.push([btn("🔎 Проверить списания и ответить","SAPQ|"+key)]);
     if(r.canChoose)kb.push([btn("Выбрать класс смены","SAPK|"+key)]);
     kb.push([btn("Ответить и закрыть","SAPW|"+key),btn("Отклонить","SAPR|"+key)]);
   }
   if(r.summary)lines.push(r.summary);
   if(r.delivery)lines.push(r.delivery==="sent"?"Telegram принял ответ водителю":r.delivery==="unconfirmed"?"Отправка не подтверждена":"Ответ по решению не отправлен");
   if(open&&!working){
     if(locked&&r.rev)kb.push([btn("Ответить после проверки","SAPW|"+row.id+"|"+r.rev)]);
     if(!locked)kb.push([btn("Обновить решение","SAPI|"+row.id)]);
     if(r.rev)kb.push([btn("Завершил вручную · закрыть","SAPM|"+row.id+"|"+r.rev)]);
   }
   if(row.driver_id)kb.push([btn("Водитель","SDI|"+row.driver_id)]);
   if(!imp)kb.push([btn("Переписка","SMI|"+row.message_id)]);
   kb.push([btn("← К согласованиям","SAP|0")]);
   const text=esc(lines.filter(Boolean).join("\n\n").slice(0,3400));
   const res=mid?await edit(chat,mid,text,kb).catch(()=>null):null;
   if(!res?.ok&&!/not modified/i.test(res?.description||""))await send(chat,text,{inline_keyboard:kb});
 }
 async function refresh(chat,mid,row,choice=""){
   if(row.status!=="pending"||row.execution_result?.stage==="running")return card(chat,mid,row);
   const p=await park(),m=await message(row),r=row.execution_result;
   if(r?.stage==="review"){
     if(!r.rev&&await persist(row,{...r,rev:stamp()}))row=await getApproval(sb,row.id);
     return card(chat,mid,row);
   }
   const plan=await preview(row,m,p,choice);
   if(r?.stage==="planned"&&r.rev&&r.plan&&signature(plan)===signature(r.plan)&&r.plan.reason===plan.reason&&Date.now()-r.at<240000)return card(chat,mid,row);
   const fresh={protocol:"decision-v3",stage:"planned",rev:stamp(),at:Date.now(),newRequest:!!r?.newRequest,plan,
     canChoose:canChoose(row,m,plan),canCheck:!!row.driver_id&&(isPriceCheck(m.body)||["refund","refund_status"].includes(plan.kind))};
   const ok=await persist(row,fresh);
   return card(chat,mid,await getApproval(sb,row.id),ok?"":"Решение изменено другим сотрудником.");
 }
 async function prepareOnCreate(row){
   if(!row||row.status!=="pending")return row;
   try{
     const p=await park(),m=await message(row);
     const plan=await preview(row,m,p);
     const fresh={protocol:"decision-v3",stage:"planned",rev:stamp(),at:Date.now(),newRequest:!!row.execution_result?.newRequest,plan,
       canChoose:canChoose(row,m,plan),canCheck:!!row.driver_id&&(isPriceCheck(m.body)||["refund","refund_status"].includes(plan.kind))};
     if(await persist(row,fresh))return await getApproval(sb,row.id);
   }catch{}
   return row;
 }

 async function apply(chat,mid,staff,row,op,reply=""){
   const old=row.execution_result;
   if(row.status!=="pending"||!old?.rev||!(old.stage==="planned"||old.stage==="review"&&["SAPM","SAPW"].includes(op)))return card(chat,mid,row);
   const p=await park(), m=await message(row), target=row.driver_telegram_id;
   const who={decided_by_staff_id:staff.id,decided_by_telegram_id:chat,decided_at:new Date().toISOString()};
   if(op==="SAPM"){
     await persist(row,{...old,stage:"manual_done",rev:stamp(),summary:"Сотрудник закрыл вручную. "+(old.summary||"")},{...who,status:"confirmed",decision_note:"closed manually"});
     return card(chat,mid,await getApproval(sb,row.id));
   }
   const plan=old.plan||{};
   if(op==="SAPQ"&&!old.canCheck||op==="SAPC"&&(!plan.executable||old.protocol!=="decision-v3"||confirmedIntent(plan).type==="manual"))return card(chat,mid,row);
   if(!["SAPQ","SAPC","SAPW","SAPR"].includes(op))return;
   if(op==="SAPC"&&(!(Date.now()-old.at<1800000)||plan.request!==m.id||plan.park!==p.id||plan.driver!==row.driver_id)){
     await send(chat,stale);return refresh(chat,mid,row);
   }
   if(!await identity(row,p))return card(chat,mid,row,"Привязка не подтверждена. Не отправляйте личные данные.");
   if(op==="SAPC"){
     const fresh=await preview(row,m,p,plan.choice);
     if(!fresh.executable||signature(fresh)!==signature(plan)){
       await send(chat,stale);return refresh(chat,mid,row);
     }
     const newer=await msgTable().select("id").eq("direction","in").eq("driver_telegram_id",target).gt("created_at",m.created_at).limit(1);
     if(newer.error||newer.data?.length)return card(chat,mid,row,"Есть более новое сообщение или история недоступна. Сверьте переписку, старое действие заблокировано.");
   }
   if(!await active(staff,chat))return;
   const started={...old,stage:"running",rev:stamp(),action:op==="SAPC"?plan.action:op==="SAPQ"?"price_check":op==="SAPR"?"reject":"staff_reply",op};
   if(!await persist(row,started,{...who,decision_note:"staff decision "+started.action}))return card(chat,mid,await getApproval(sb,row.id));
   const running={...row,execution_result:started};
   let result={complete:false,summary:"Результат не подтверждён. Проверьте вручную, не повторяйте.",reply:""};
   let delivery="none",outbound=null,lang="ru",mayHaveRun=false;
   try{
     lang=detectReplyLanguage(m.body,await readLanguage(sb,target).catch(()=>"ru"));
     if(!await identity(row,p))throw Error("profile");
     if(op==="SAPC"){
       mayHaveRun=true;
       result=await execute(p,row.driver_id,target,m.body,m.created_at,plan);
     }else if(op==="SAPQ"){
       result=await review(p,row.driver_id,target,m.id,m.created_at,m.body);
       result.complete=!!result.reply&&result.summary.startsWith("Fleet за последние")&&!["refund","refund_status"].includes(plan.kind);
     }else{
       result={complete:true,reply:op==="SAPR"?local(lang,"Сотрудник отклонил запрос. Условия и баланс не менялись.","Кызматкер өтүнүчтү четке какты. Шарттар жана баланс өзгөргөн жок.","Xodim so‘rovni rad etdi. Shartlar va balans o‘zgarmadi.","Корманд дархостро рад кард. Шартҳо ва бақия тағйир наёфтанд."):reply,summary:op==="SAPR"?"Запрос отклонён.":"Сотрудник ответил вручную."};
     }
   }catch{}
   if(!result.reply)result.reply=local(lang,"Пока не удалось подтвердить результат. Сотрудник проверит его в этом чате. Повторять запрос не нужно.","Жыйынтык ырастала элек. Кызматкер текшерет. Кайра жөнөтүүнүн кереги жок.","Natija hali tasdiqlanmadi. Xodim tekshiradi. So‘rovni qayta yubormang.","Натиҷа ҳоло тасдиқ нашуд. Корманд месанҷад. Дархостро такрор накунед.");
   const text=op==="SAPC"&&result.complete?localizedResult(plan,result,lang):result.reply;
   try{
     if(text&&await identity(row,p)){
       const draft=await msgTable().insert({thread_key:m.thread_key,direction:"out",body:text,driver_telegram_id:target,driver_id:m.driver_id,application_id:m.application_id??null,staff_id:staff.id,staff_telegram_id:chat,reply_to_id:m.id}).select("id").single();
       if(!draft.data?.id||draft.error)throw Error("history");
       outbound=draft.data.id;
       delivery="unconfirmed";
       const sent=await send(target,esc(text));
       const mid2=Number(sent?.result?.message_id);
       if(sent?.ok&&Number(sent.result?.chat?.id)===target&&Number.isSafeInteger(mid2)&&mid2>0){
         delivery="sent";
         const logged=await msgTable().update({driver_tg_message_id:mid2}).eq("id",outbound).select("id").single();
         if(logged.error)result.summary+=" Проверьте сохранение ответа.";
         if(result.complete){
           if(!imp)await msgTable().update({answered_at:new Date().toISOString(),answered_by:"staff:"+staff.id}).eq("id",m.id).is("answered_at",null);
           else await sb.from("imperia_dispatch_inbox").update({status:"sent"}).eq("id",m.id).eq("status","pending");
         }
       }
     }
   }catch{}
   const done=result.complete&&delivery==="sent";
   const saved={...started,stage:done?(op==="SAPW"?"manual_done":"done"):"review",rev:stamp(),summary:result.summary,
     outbound,reply:text,delivery,complete:!!result.complete,refund_tx:result.refund_tx||null,
     applied:mayHaveRun&&!!result.complete,previous:old.stage==="review"?{action:old.action,summary:old.summary,delivery:old.delivery,applied:old.applied,refund_tx:old.refund_tx}:undefined};
   if(!await persist(running,saved,{status:done?(op==="SAPR"?"rejected":"confirmed"):"pending"}))return send(chat,"Статус не сохранён. Не повторяйте операцию. Проверьте историю.");
   if(op==="SAPC"&&done&&typeof afterConfirm==="function"){
     try{await afterConfirm({...row,status:"confirmed"},m.body,staff);}catch{}
   }
   return card(chat,mid,await getApproval(sb,row.id));
 }
 async function callback(cq,staff){
   const chat=cq.message.chat.id,mid=cq.message.message_id;
   if(chat!==cq.from.id||!await active(staff,chat))return answer(cq.id,"Нет доступа сотрудника этого парка",true);
   const [op,id,rev,choice]=String(cq.data).split("|");
   await answer(cq.id).catch(()=>{});
   if(op==="SAP"){
     const [text,kb]=await staffApprovalsPage(sb,Math.max(0,Number(id)||0));
     return edit(chat,mid,text,kb);
   }
   if(!/^[a-f0-9-]{36}$/.test(id||""))return send(chat,"Откройте список согласований заново.");
   const row=await getApproval(sb,id);
   if(!row)return send(chat,"Запрос не найден в этом парке.");
   const r=row.execution_result;
   if(op==="SAPI")return refresh(chat,mid,row);
   if(row.status!=="pending"||!rev||r?.rev!==rev||r.stage==="running")return card(chat,mid,row,"Карточка изменилась. Сверьте актуальный статус.");
   if(op==="SAPK"&&r.stage==="planned"&&r.canChoose){
     if(choice)return refresh(chat,mid,row,choice);
     const kb=Object.entries(labels).map(([v,label])=>[btn(label,"SAPK|"+id+"|"+rev+"|"+v)]);
     kb.push([btn("Отмена","SAPI|"+id)]);
     return edit(chat,mid,"Выберите класс для расчёта. Изменение только после отдельного подтверждения.",kb);
   }
   if(op==="SAPN"&&r.stage==="planned"&&r.plan?.action==="refund"||op==="SAPW"){
     await setDialog(chat,"approval_answer",{id,rev,op,mid});
     return send(chat,op==="SAPW"?"Введите ответ водителю. После отправки карточка закроется. Отмена /cancel.":"Укажите сумму в рублях. Бот перепроверит её в Fleet. Перевод только по новой кнопке. Отмена /cancel.");
   }
   return apply(chat,mid,staff,row,op);
 }
 async function typed(chat,staff,payload,raw){
   await clearDialog(chat);
   if(!await active(staff,chat))return;
   const row=await getApproval(sb,payload.id);
   if(!row||row.status!=="pending"||row.execution_result?.rev!==payload.rev)return send(chat,"Согласование изменилось. Ничего не отправлено.");
   if(payload.op==="SAPN"){
     const val=String(raw).trim();
     if(!/^\d{1,5}(?:[.,]\d{1,2})?$/.test(val))return send(chat,"Нужна точная сумма в рублях. Изменений нет.");
     const plan=await preview(row,await message(row),await park());
     if(plan.action!=="refund"||!plan.executable||plan.txId!==row.execution_result.plan.txId||Number(val.replace(",","."))!==plan.amount)return send(chat,"Сумма или списание не совпадает с расчётом Fleet. Перевод не выполнялся.");
     return refresh(chat,payload.mid,row);
   }
   const text=hideBalanceLimitTalk(raw).trim();
   if(payload.op!=="SAPW"||!text||text.length>2200)return send(chat,"Ответ не отправлен. Проверьте текст.");
   return apply(chat,payload.mid,staff,row,"SAPW",text);
 }
 return {callback,typed,preview,prepareOnCreate};
}
function local(l,ru,ky,uz,tg){return ({ky,uz,tg})[l]||ru}
function localizedResult(p,r,l){
 if(l==="ru")return r.reply;
 const label=p.targetLabel,price=p.newPrice;
 if(p.action==="class")return local(l,r.reply,"Класс «"+label+"» болуп өзгөрдү. Сменанын баасы "+price+" ₽. Мурунку төлөмдөр өзгөргөн жок.","«"+label+"» toifasi o‘rnatildi. Smena narxi "+price+" ₽. Oldingi to‘lovlar o‘zgarmadi.","Синфи «"+label+"» гузошта шуд. Нархи баст "+price+" ₽. Пардохтҳои пешина тағйир наёфтанд.");
 if(p.action==="shift_off")return local(l,r.reply,"Смена өчүрүлдү. Бул смена үчүн кийинки төлөм токтотулду.","Smena o‘chirildi. Bu smena uchun keyingi to‘lov bekor qilindi.","Баст қатъ шуд. Пардохти навбатӣ бекор шуд.");
 if(p.action==="express")return local(l,r.reply,"Экспресс кошулду. Смена баасы өзгөргөн жок.","Ekspress yoqildi. Smena narxi o‘zgarmadi.","Экспресс фаъол аст. Нархи баст тағйир наёфт.");
 if(p.action==="cashless")return local(l,r.reply,"Эми карта менен төлөнгөн буйрутмалар гана келет.","Endi faqat karta bilan to‘lanadigan buyurtmalar keladi.","Акнун танҳо фармоишҳо бо пардохти кортӣ меоянд.");
 if(p.action==="refund")return local(l,r.reply,"Баланска "+p.amount+" ₽ кайтарылганы ырасталды.","Balansga "+p.amount+" ₽ qaytarilgani tasdiqlandi.","Баргардонидани "+p.amount+" ₽ ба бақия тасдиқ шуд.");
 return r.reply;
}

