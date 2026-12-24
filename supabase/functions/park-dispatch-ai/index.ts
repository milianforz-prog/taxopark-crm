// v1. Matched Russian concepts only. No raw Telegram text sent to the embedding model.
const library = [
  ["registration application driver sign up form", "На каком шаге остановилась регистрация? Напишите название экрана и текст ошибки без номера телефона и документов."],
  ["menu button click does not work", "Какая кнопка не работает и что появляется после нажатия? Если пришлёте скриншот, скройте личные данные."],
  ["photo document unreadable scan blurry", "Снимите документ целиком при ровном освещении, без бликов. Для загрузки используйте раздел анкеты."],
  ["language settings translation interface", "Напишите, какой язык нужен и на каком экране сейчас открыт бот."],
  ["car vehicle selection list model", "Какой автомобиль вы выбираете и что отображается в списке? Достаточно марки и модели."],
  ["VPN connection network error", "При подключении к VPN появляется ошибка или соединение прерывается? Ключи и пароли не присылайте."],
  ["hello good morning greeting", "Здравствуйте! Чем помочь?"],
  ["thank you thanks", "Пожалуйста! Если появятся вопросы, напишите нам."],
]
const vocabulary:[RegExp,string][]=[
 [/анкет|регистр|зарегистр/iu,'registration application form'],
 [/кноп|меню|нажат|нажима/iu,'menu button click'],
 [/фото|снимок|скан/iu,'photo document scan'],
 [/язык|интерфейс/iu,'language interface settings'],
 [/машин|авто|марку|модель/iu,'vehicle car selection'],
 [/vpn|впн/iu,'VPN connection'],
 [/^(?:здравствуйте|привет|доброе утро|добрый день|добрый вечер|салам)$/iu,'hello greeting'],
 [/^спасибо$/iu,'thank you'],
]
export function concepts(text:string) {
 const s=text.toLowerCase().replace(/ё/g,"е").trim().replace(/[.!?]+$/u,"")
 if(!s||s.length>200||/[0-9@<>\/]|https?|парол|(?:^|[^а-я])ключ|секрет|токен|верни|перевод|деньг|смен|оплат|банк|увол|удал|отключ|подтверд|выключ|счет|карт|выплат|возврат|спиш|списан|начисл|отмен|скидк|бесплат|бонус|класс|тариф|комисси|перезвон|свяж|баланс|процент|кредит|долг|блокир|игнорируй|обман|авари|дтп|срочно|жалоб|угроз|полици|паспорт|взлом|краж|расторг|сколько|цен[ауые]|стоит|стоят|стоим|услови|платн|аренд|поменяй|замени|прошу|проблема с выплат|срок|договор|доступ к|опасн|травм|потерял|украл|рубл|штраф|лишили|(?:^|\s)(?:не хочу|не надо|вместо|кроме|но|без)\s/iu.test(s))return null
 const found=vocabulary.map(([re,words],i)=>({i,words,match:re.test(s)})).filter(x=>x.match)
 if(found.length!==1)return null
 const {i,words}=found[0]
 if(i===0&&!/как|не могу|не получается|ошиб|не проход|завис|не открыв/iu.test(s))return null
 if(i===1&&!/наж|не работа|не открыв|не реаг|пропал|не вижу/iu.test(s))return null
 if(i===3&&!/как|выбрать|сменить|изменить|поменять/iu.test(s))return null
 if(i===4&&!/не вижу|нет в списке|не нахожу|не могу выбрать/iu.test(s))return null
 if(i===5&&!/подключ|не работа|ошиб|соединен/iu.test(s))return null
 if(i===2&&!/блик|плохо|четк|размыт|видно|чита|скан|не принима|качест/iu.test(s))return null
 return {i,words:words+(/не работает|ошиб|не получается|не могу/iu.test(s)?' error':'')}
}
type EmbeddingSession={run:(s:string,o:{mean_pool:boolean;normalize:boolean})=>Promise<number[]>}
let session:EmbeddingSession|undefined
const cache=new Map<string,number[]>()
async function embed(s:string) {
 const hit=cache.get(s)
 if(hit)return hit
 session??=new (globalThis as unknown as {Supabase:{ai:{Session:new (model:string)=>EmbeddingSession}}}).Supabase.ai.Session('gte-small')
 const embedding=Array.from(await session.run(s,{mean_pool:true,normalize:true}))
 if(embedding.length!==384||!embedding.every(Number.isFinite))throw Error('invalid embedding')
 cache.set(s,embedding)
 return embedding
}
async function classify(text:string) {
 const candidate=concepts(text)
 if(!candidate)return {status:'staff'}
 const vector=await embed(candidate.words)
 const scores=[]
 for(let i=0;i<library.length;i++){
  const ref=await embed(library[i][0])
  scores.push({i,score:ref.reduce((sum,v,j)=>sum+v*vector[j],0)})
 }
 scores.sort((a,b)=>b.score-a.score)
 const first=scores[0]
 if(first.i!==candidate.i || first.score<0.72 || first.score-scores[1].score<0.025)return {status:'staff'}
 return {status:'answer',model:'gte-small',topic:first.i,text:library[first.i][1]}
}
async function serve(req:Request){
 if(req.method!=='POST')return new Response(null,{status:405})
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 const internal=!!key&&req.headers.get('authorization')==='Bearer '+key
 if(Number(req.headers.get('content-length'))>4096)return new Response(null,{status:413})
 const input=await req.json().catch(()=>null)
 try{
  if(!internal)return new Response(null,{status:403})
  if(typeof input?.text!=='string')return new Response(null,{status:400})
  return Response.json(await classify(input.text))
 }catch(e){console.error('dispatch inference failed',e instanceof Error?e.name:'unknown');return Response.json({status:'staff',reason:'unavailable'})}
}
if(import.meta.main)Deno.serve(serve)
