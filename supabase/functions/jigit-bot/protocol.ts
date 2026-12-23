export const parks = [
  "intercity2",
  "halva",
  "imperia",
  "amira",
  "finik",
  "jigit"
];
export const topics = [
  "greeting",
  "thanks",
  "clarify",
  "shift_rules",
  "app_help",
  "sms_safety"
];
export const table = "park_grok_exchange";
export const hex = (b)=>Array.from(b, (x)=>x.toString(16).padStart(2, "0")).join("");
export async function ticketHash(s) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
}
// Only approved support vocabulary can leave the park. Unknown input goes intact to local staff only.
const lexicon = new Set(("здравствуйте здравствуй здраствуйте здрасти привет добрый доброе доброго день утра утро вечер ночи времени суток всем доброго здравия салам салом ассалому асалому алейкум алайкум ассалам алейком здравствуйте есть тут кто кто-нибудь отзовитесь ау на связи спасибо понятно спасибо благодарю большое ок понял хорошо пока " + "мне можно пожалуйста пж подскажите подскажи скажите помогите помоги нужна помощь вопрос интересует как какой какая какие что где почему зачем при когда во сколько раз часов час часа дней дня день через позже раньше сегодня завтра вчера сейчас еще всё все да нет это тут дальше опять только ли по уже очень если а но до после от с со у за на без чтобы для в из не ни и я вы мой моя меня сам самому самостоятельно работает работаете работает работаеть могу смогу будет надо нужно делать разрешено доступно доступна выключить отключить вырубить завершить закрыть отключение выключение включения начала смена смену смены смене сменой моя активна работает работал ездил машина сломалась сломалась заказов заказ заказы беру брать ездить выходил каждый ежедневно оплата платная продолжается будет идет время точно времени по раньше " + "приложение боте бот меню кабинет личный кнопка кнопки нажимаю нажал нажать открывается открывается открываю реагирует пропала вижу найти выбрать сменить язык языка интерфейс интерфейса регистрация зарегистрироваться регистрации анкету анкета анкете загрузить фото размыто видно плохо бликует принимают ошибка пишет завис скан документа фотография машины машину марку модель авто автомобиль список списке вайфай подключить подключение интернет соединение впн vpn прерывается пишет прислать отправлять присылать код смс sms тебе сюда чтоб подключили " + "salom assalomu asalomu alaykum aleykum rahmat katta tashakkur yordam kerak menga bering savol bor ha yo'q men o'zim smena smenani necha soat soatdan keyin qachon qanday o'chirish mumkin o'chirsam bo'ladimi o'chira olaman oldin qilsam ishlamayapti tugma til ilova " + "ассалому асалому алайкум менга ёрдам керак савол бор беринг раҳмат рахмат катта ташаккур сменани ўзим неча соатдан кейин ўчира оламан ўчириш мумкин саломатсызбы саламатсызбы саламсызбы чоң жардам керек кандай мен канча сааттан кийин сменаны өчүрө алам " + "салом ман ба кумак кӯмак лозим аст чӣ чи тавр метавонам сменаро хомӯш кунам баъд аз чанд соат агар пагоҳ ҳам фармоиш нагираму фаъол монад имруз имрӯз кор накардам барои пул гирифтед боз мегиранд").trim().split(/\s+/));
export function safeQuestion(raw) {
  if (typeof raw !== "string" || raw.length > 320) return null;
  const s = raw.trim().toLowerCase().replace(/[’‘ʻʼ]/g, "'").replace(/\s+/gu, " ");
  if (!s || !/^[а-яёa-zўқғҳҷӣӯңүө' ,!?….-]+$/u.test(s) || /[a-zа-я]\.[a-zа-я]|--/u.test(s)) return null;
  const parts = s.split(/[ ,!?….-]+/u).filter(Boolean);
  if (!parts.length || parts.length > 40 || parts.some((word)=>!lexicon.has(word))) return null;
  return parts.join(" ") + (s.endsWith("?") ? "?" : "");
}
export function normalizedLanguage(x) {
  return x === "tg" || x === "uz" || x === "ky" ? x : "ru";
}
export function validated(topic, raw) {
  if (topic === "staff" && raw === "") return {
    topic,
    text: ""
  };
  if (typeof topic !== "string" || !topics.includes(topic) || typeof raw !== "string") return null;
  const text = raw.trim().normalize("NFKC");
  if (text.length < 3 || text.length > 350 || !/^[-\p{L}\p{M} 0-9,!?….'’ʻʼ«»():—–]+$/u.test(text)) return null;
  const numbers = text.match(/[0-9]+/g) || [];
  if (numbers.length && (topic !== "shift_rules" || numbers.length !== 1 || numbers[0] !== "144")) return null;
  if (/[a-zа-я]\.[a-zа-я]|https?|www|рубл|деньг|платеж|баланс|тариф|карт[уы]|паспор|документ|номер|телефон|парол|ссылк|секрет|выплат|перевод|верну|возврат|списал|отключил|выключил|подключил|включил|назначил|переда[лнм]|отправи[лм]|подтвержд|одобр|оператор свяж|сотрудник свяж|передайте код|зачисл|включена|отключена|изменил|готово|шлю|напишите код|присылайте код|send code|kodingizni|yuboring|pul qaytar|пул баргард|парол|киритинг|жөнөтүңүз|фиристед/iu.test(text)) return null;
  if (/карт|паспорт|ресурс|счёт|счет|запла|комисси|банков|подтверди|выполнен|одобри|карта|hisob|parol|passport|bank|ҳисоб/iu.test(text)) return null;
  if (topic !== "sms_safety" && /код|смс|sms|code|kod/iu.test(text)) return null;
  if (topic === "sms_safety" && !/никому не|никогда не|не сообщайте|не отправляйте|hech kimga|ҳеч кимга|ба касе|эч кимге/iu.test(text)) return null;
  if (topic === "shift_rules" && /суток|дней|дня|недел|месяц|сегодня|завтра|послезавтра|ваша смена|у вас активна/iu.test(text)) return null;
  return {
    topic,
    text
  };
}
