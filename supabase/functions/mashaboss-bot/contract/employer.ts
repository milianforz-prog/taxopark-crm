/** Фиксированные реквизиты работодателя из шаблона трудового договора (ООО «АВТОСИЛА»). */
export const EMPLOYER = {
  name: 'ООО «АВТОСИЛА»',
  namePlain: 'Общество с ограниченной ответственностью "АВТОСИЛА"',
  director: "Басария Манучар Георгиевич",
  directorTitle: "Генеральный директор",
  inn: "7814855209",
  kpp: "781401001",
  ogrn: "1257800077260",
  legalAddress:
    "197375, г. Санкт-Петербург, ул Рябиновая, дом 17, корпус 3, литера А, помещение 2-Н ком. 2",
  bankAccount: "40702810810001957911",
  bankName: 'АО "ТБанк"',
  corrAccount: "30101810145250000974",
  bik: "044525974",
  email: "BASAVTO24@MAIL.RU",
  phone: "+7 921 387-77-78",
  position: "водитель такси",
  salary: 40000,
  salaryWords: "Сорок тысяч",
  workWeek: "пятидневная рабочая неделя продолжительностью 40 (сорок) часов с выходными днями в субботу и воскресенье",
  vacationDays: 28,
  termYears: 1,
} as const;

export type ContractFields = {
  full_name: string;
  citizenship: string;
  birth_date: string; // YYYY-MM-DD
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

export function fmtRuDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

export function todayMoscowISO(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(d);
}

export function plusYearsISO(iso: string, years: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  // конец срока как в шаблоне: день до годовщины (старт 23.11.2026 → конец 22.11.2027)
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export function defaultContractDates() {
  const start = todayMoscowISO();
  return { contract_start: start, contract_end: plusYearsISO(start, EMPLOYER.termYears) };
}
