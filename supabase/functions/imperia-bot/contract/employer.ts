/** Реквизиты работодателя из шаблона договора ООО «БЕКЕТ». Данных работника в бланке нет. */
export const EMPLOYER = {
  shortName: 'ООО "БЕКЕТ"',
  fullName: 'Общество с ограниченной ответственностью "БЕКЕТ"',
  director: "Хайбулаева Забигулы Ибрагимовича",
  directorSign: "Хайбулаев Забигула Ибрагимович",
  directorTitle: "Генеральный директор",
  inn: "7806638190",
  kpp: "780601001",
  ogrn: "1267800078820",
  okved: "63.11",
  legalAddress:
    "195298, г. Санкт-Петербург, вн.тер.г. муниципальный округ Пороховые, ул. Хасанская",
  bankAccount: "40702810810002380202",
  bankName: 'АО "ТБанк"',
  corrAccount: "30101810145250000974",
  bik: "044525974",
  email: "beket7007@mail.ru",
  phone: "+79188453421",
  notifyPhone: "+7 (965) 087 64 75",
  place: "Москва",
  position: "водитель такси",
  profession: "Водители легковых автомобилей, такси и фургонов",
  salary: 40000,
  salaryWords: "Сорок тысяч",
  ndaYears: 5,
  vacationDays: 28,
  termYears: 1,
  bonusOrder: "Положении о премировании от 28.10.2026 № 1",
  mvdOffice:
    "ОТДЕЛ ПО ВОПРОСАМ МИГРАЦИИ ОМВД РОССИИ ПО РАЙОНУ ЯСЕНЕВО Г. МОСКВЫ",
} as const;

export type ContractFields = {
  full_name: string;
  citizenship: string;
  sex: string;
  birth_date: string;
  passport_number: string;
  passport_issued_at: string;
  passport_expires_at: string;
  passport_issuer: string;
  birth_place: string;
  inn: string;
  snils: string;
  address: string;
  contract_start: string;
  contract_end: string;
};

const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

export function fmtRuDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

export function fmtRuDateLong(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1] || ""} ${y} г.`;
}

export function todayMoscowISO(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(d);
}

export function plusYearsISO(iso: string, years: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export function defaultContractDates() {
  const start = todayMoscowISO();
  return { contract_start: start, contract_end: plusYearsISO(start, EMPLOYER.termYears) };
}

export function splitPassport(raw: string): { series: string; number: string } {
  const s = String(raw || "").trim();
  const m = s.match(/^([A-Za-zА-Яа-яЁё]{1,6})\s*([0-9].*)$/);
  if (!m) return { series: "—", number: s || "—" };
  return { series: m[1].toUpperCase(), number: m[2].replace(/\s+/g, "") };
}

export function workBasis(citizenship: string): { basis: string; patentAbsent: boolean } {
  const c = citizenship.toLowerCase();
  if (/киргиз|кыргыз/.test(c)) {
    return { basis: "Граждане Республики Кыргызстан", patentAbsent: true };
  }
  if (/казах/.test(c)) return { basis: "Граждане Республики Казахстан", patentAbsent: true };
  if (/армен|армян/.test(c)) return { basis: "Граждане Республики Армения", patentAbsent: true };
  if (/беларус|белорус/.test(c)) return { basis: "Граждане Республики Беларусь", patentAbsent: true };
  return { basis: `Иное основание (${citizenship || "не указано"})`, patentAbsent: false };
}
