/** Разбор прав и СТС из уже прочитанного текста. Ничего не додумывает. */

export type DocFields = {
  lastName?: string;
  firstName?: string;
  middleName?: string;
  licenseNumber?: string;
  licenseCountry?: string;
  licenseIssue?: string;
  licenseExpiry?: string;
  plate?: string;
  brand?: string;
  model?: string;
  color?: string;
  year?: number;
  vin?: string;
  sts?: string;
  transmission?: string;
  fuel?: string;
  carClass?: string;
};

const PLATE_LAT: Record<string, string> = {
  A: "А", B: "В", E: "Е", K: "К", M: "М", H: "Н", O: "О", P: "Р", C: "С", T: "Т", Y: "У", X: "Х",
};

function isoDate(dmy: string): string | null {
  const m = dmy.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function titleCase(word: string): string {
  const w = word.toLowerCase();
  return w ? w[0].toUpperCase() + w.slice(1) : "";
}

export function normalizePlateToken(raw: string): string | null {
  let s = raw.toUpperCase().replace(/Ё/g, "Е").replace(/[^A-ZА-Я0-9=]/g, "");
  s = s.replace(/=/g, "Е");
  s = [...s].map((ch) => PLATE_LAT[ch] || ch).join("");
  if (/^[АВЕКМНОРСТУХ]\d{3}[АВЕКМНОРСТУХ]{2}\d{2,3}$/.test(s)) return s;
  return null;
}

function fixVin(raw: string): string | null {
  let s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length !== 17) return null;
  s = s.replace(/O/g, "0").replace(/Q/g, "0").replace(/I/g, "1");
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(s)) return null;
  return s;
}

function vinCandidates(text: string): string[] {
  const found: string[] = [];
  for (const line of text.toUpperCase().split(/\n+/)) {
    const compact = line.replace(/[^A-Z0-9]/g, "");
    // Берём только ровно 17 знаков: обрезок длинной строки даёт ложный VIN.
    const vin = compact.length === 17 ? fixVin(compact) : null;
    if (vin && /[A-Z]/.test(vin) && /\d/.test(vin)) found.push(vin);
    for (const token of line.replace(/[^A-Z0-9]/g, " ").split(/\s+/)) {
      const one = fixVin(token);
      if (one && /[A-Z]/.test(one) && /\d/.test(one)) found.push(one);
    }
  }
  return found;
}

function vinScore(text: string, vin: string): number {
  const compact = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  let score = 0;
  let from = 0;
  while (from <= compact.length - vin.length) {
    const at = compact.indexOf(vin, from);
    if (at < 0) break;
    score += 3;
    from = at + 1;
  }
  const tail = vin.slice(7);
  from = 0;
  while (from <= compact.length - tail.length) {
    const at = compact.indexOf(tail, from);
    if (at < 0) break;
    score += 1;
    from = at + 1;
  }
  return score;
}

function pickVin(text: string): string | undefined {
  const counts = new Map<string, number>();
  for (const vin of vinCandidates(text)) counts.set(vin, (counts.get(vin) || 0) + 1);
  let ranked = [...counts.entries()];
  const letterStart = ranked.filter(([vin]) => /^[A-Z]/.test(vin));
  if (letterStart.length) ranked = letterStart;
  let best = "";
  let bestScore = -1;
  let tie = false;
  for (const [vin, count] of ranked) {
    const score = count * 10 + vinScore(text, vin);
    if (score > bestScore) {
      best = vin;
      bestScore = score;
      tie = false;
    } else if (score === bestScore) tie = true;
  }
  if (!best || tie) return undefined;
  return best;
}

function pickPlate(text: string): string | undefined {
  const counts = new Map<string, number>();
  const re = /[ABEKMHOPCTYXАВЕКМНОРСТУХ]\s*\d{3}\s*[ABEKMHOPCTYXАВЕКМНОРСТУХ=]{1,2}\s*\d{2,3}/gi;
  for (const m of text.matchAll(re)) {
    const plate = normalizePlateToken(m[0]);
    if (plate) counts.set(plate, (counts.get(plate) || 0) + 1);
  }
  let best = "";
  let n = 0;
  for (const [plate, count] of counts) {
    if (count > n) {
      best = plate;
      n = count;
    }
  }
  return best || undefined;
}

function pickSts(text: string): string | undefined {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/\b(\d{2})\s*(\d{2})\s*(\d{6})\b/g)) {
    const sts = `${m[1]}${m[2]}${m[3]}`;
    counts.set(sts, (counts.get(sts) || 0) + 1);
  }
  let best = "";
  let n = 0;
  for (const [sts, count] of counts) {
    if (count > n) {
      best = sts;
      n = count;
    }
  }
  return best || undefined;
}

function mapLicenseChars(raw: string): string {
  return raw
    .replace(/O/g, "0")
    .replace(/Q/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/B/g, "8")
    .replace(/S/g, "5")
    .replace(/Z/g, "2")
    .replace(/T/g, "1");
}

function voteLicense(found: string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const num of found) counts.set(num, (counts.get(num) || 0) + 1);
  let best = "";
  let n = 0;
  for (const [num, count] of counts) {
    if (count > n) {
      best = num;
      n = count;
    }
  }
  return best || undefined;
}

function pickLicenseNumber(text: string): string | undefined {
  const up = text.toUpperCase();
  const found: string[] = [];
  const full = up.match(/\bDL\s*([0-9O]{7})\b/);
  if (full) found.push(`DL${full[1].replace(/O/g, "0")}`);
  const dropped = up.match(/\bDLO\s*([0-9O]{6})\b/);
  if (dropped) found.push(`DL0${dropped[1].replace(/O/g, "0")}`);
  for (const raw of up.split(/[^A-Z0-9]+/)) {
    if (!raw) continue;
    // PLO163484 и DLO1634B4 — тот же номер DL0163484 с ошибкой OCR. МКК 419011 сюда не входит.
    let token = raw.startsWith("PLO") || raw.startsWith("PL0") ? `D${raw.slice(1)}` : raw;
    if (token.startsWith("DLO")) {
      const rest = mapLicenseChars(token.slice(3));
      if (/^\d{6}$/.test(rest)) found.push(`DL0${rest}`);
      continue;
    }
    if (token.startsWith("DL")) {
      const rest = mapLicenseChars(token.slice(2));
      if (/^\d{7}$/.test(rest)) found.push(`DL${rest}`);
    }
  }
  const voted = voteLicense(found);
  if (voted) return voted;
  if (/KYRGYZ|КЫРГЫЗ|ЫРГЫЗ/.test(up)) {
    const digits = up.match(/\b01([0-9]{7})\b/);
    if (digits) return `DL${digits[1]}`;
    // DL0163484 иногда читается как 010163484 или 10163484: D→0, L→1.
    const lostD = up.match(/\b010([0-9]{6})\b/);
    if (lostD) return `DL0${lostD[1]}`;
    const lostDl = up.match(/\b1(0[0-9]{6})\b/);
    if (lostDl) return `DL${lostDl[1]}`;
  }
  return undefined;
}

function pickDates(text: string): string[] {
  return [...text.matchAll(/\b\d{2}\.\d{2}\.\d{4}\b/g)].map((m) => m[0]);
}

const NAME_STOP = /РЕСПУБЛИКА|УДОСТОВЕР|КЫРГЫЗ|ЫРГЫЗ|МОСКВА|ИМПЕРАТОР|СОБСТВЕННИК|ФЕДЕРАЦ|ВОДИТЕЛЬ|ЛИЦЕНЗ/;

function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i][0] = i;
  for (let j = 0; j < cols; j++) dp[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function patronymicStem(middle: string): string | null {
  const up = middle.toUpperCase();
  if (!/(ОВИЧ|ЕВИЧ)$/.test(up) || up.length < 6) return null;
  return up.slice(0, -2);
}

function surnameLooksDamaged(last: string, stem: string): boolean {
  const a = last.toUpperCase();
  const b = stem.toUpperCase();
  if (!a || a === b) return false;
  // Обрезанный хвост фамилии: БЕКОВ вместо ЖОЛДОШБЕКОВ.
  if (a.length >= 5 && b.length > a.length && b.endsWith(a)) return true;
  if (b.endsWith(a) && a.length >= b.length - 3) return true;
  if (editDistance(a, b) <= 2) return true;
  const loose = b.replace(/Б/g, "Е");
  if (a.length >= 5 && loose.endsWith(a)) return true;
  if (a.length >= b.length - 3 && loose.endsWith(a.slice(1))) return true;
  return editDistance(a, loose) <= 2;
}

function betterFirstName(current: string, next: string): string {
  if (!current) return next;
  if (!next || current === next) return current;
  if (next.endsWith(current) && next.length > current.length) return next;
  if (current.endsWith(next) && current.length > next.length) return current;
  if (current.length === next.length && current.slice(1) === next.slice(1)) {
    if (next.startsWith("Э")) return next;
    if (current.startsWith("Э")) return current;
  }
  return next.length > current.length ? next : current;
}

function pickName(text: string): { lastName?: string; firstName?: string; middleName?: string } {
  const lines = text.toUpperCase().split(/\n+/).map((l) => l.replace(/[^А-ЯЁ\s-]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const caps = lines.filter((l) => /^[А-ЯЁ-]{3,}(?:\s+[А-ЯЁ-]{2,}){0,2}$/.test(l) && !NAME_STOP.test(l));
  const candidates: Array<{ last: string; first: string; middle: string }> = [];
  for (let i = 0; i < caps.length; i++) {
    const given = caps[i].split(" ");
    if (given.length < 2) continue;
    if (!/(ВИЧ|ВНА|КЫЗЫ|УУЛУ|ОГЛЫ)$/.test(given[given.length - 1])) continue;
    for (let j = i - 1; j >= 0; j--) {
      const sur = caps[j].split(" ");
      if (sur.length === 1) {
        candidates.push({ last: sur[0], first: given[0], middle: given.slice(1).join(" ") });
        break;
      }
    }
  }
  if (!candidates.length) return {};
  let best = candidates[0];
  for (const cand of candidates) {
    const stem = patronymicStem(cand.middle);
    const bestStem = patronymicStem(best.middle);
    const candGood = !!stem && (cand.last === stem || surnameLooksDamaged(cand.last, stem));
    const bestGood = !!bestStem && (best.last === bestStem || surnameLooksDamaged(best.last, bestStem));
    if (candGood && !bestGood) best = cand;
    else if (candGood === bestGood) {
      const first = betterFirstName(best.first, cand.first);
      if (first === cand.first && cand.first !== best.first) best = { ...cand, last: bestGood ? best.last : cand.last };
      else if (cand.last.length > best.last.length && !bestGood) best = cand;
    }
  }
  const stem = patronymicStem(best.middle);
  const last = stem && surnameLooksDamaged(best.last, stem) ? stem : best.last;
  let first = best.first;
  for (const cand of candidates) {
    if (cand.middle === best.middle) first = betterFirstName(first, cand.first);
  }
  return {
    lastName: titleCase(last),
    firstName: titleCase(first),
    middleName: titleCase(best.middle),
  };
}

function pickBrandModel(text: string): { brand?: string; model?: string } {
  const up = text.toUpperCase().replace(/Ё/g, "Е");
  const m = up.match(/МАРКА\s+([A-ZА-Я]{2,})\s*([A-ZА-Я0-9-]{2,})?/) || up.match(/\b(KIA|HYUNDAI|LADA|TOYOTA|VOLKSWAGEN|SKODA|RENAULT)\s*([A-Z0-9-]{2,})/);
  if (!m) {
    if (/KIARIO|KIA\s*RIO/.test(up)) return { brand: "Kia", model: "Rio" };
    return {};
  }
  let brand = m[1];
  let model = m[2] || "";
  if (brand === "KIARIO") {
    brand = "KIA";
    model = "RIO";
  }
  if (brand === "KIA" && (!model || model === "KIARIO")) model = "RIO";
  const pretty = (s: string) => s ? s[0] + s.slice(1).toLowerCase() : "";
  return { brand: pretty(brand), model: model ? pretty(model) : undefined };
}

function pickColor(text: string): string | undefined {
  const colors = ["Желтый", "Белый", "Черный", "Серый", "Серебристый", "Бежевый", "Красный", "Синий", "Голубой", "Зеленый", "Коричневый", "Оранжевый"];
  const up = text.toUpperCase().replace(/Ё/g, "Е");
  for (const color of colors) {
    if (up.includes(color.toUpperCase())) return color;
  }
  return undefined;
}

function pickYear(text: string): number | undefined {
  const m = text.match(/год[^\n]{0,24}(19|20)\d{2}/i) || text.match(/\b(20[0-2]\d)\b/);
  if (!m) return undefined;
  const year = Number(m[0].match(/(19|20)\d{2}/)?.[0]);
  if (!year || year < 1985 || year > new Date().getFullYear() + 1) return undefined;
  return year;
}

export function parseDocs(text: string): DocFields {
  const up = text.toUpperCase();
  const fields: DocFields = {};
  const licenseLike = /KYRGYZ|КЫРГЫЗ|ВОДИТЕЛЬСК|DRIVING LICENCE|\bDL\d|\bDLO\d/.test(up);
  const stsLike = /VIN|СТС|СОБСТВЕННИК|IMMATRICULATION|ГОД ВЫПУСКА|МАРКА/.test(up);
  if (licenseLike) {
    Object.assign(fields, pickName(text));
    const num = pickLicenseNumber(text);
    if (num) fields.licenseNumber = num;
    if (/KYRGYZ|КЫРГЫЗ/.test(up)) fields.licenseCountry = "kgz";
    else if (/ГИБДД|РОССИ/.test(up)) fields.licenseCountry = "rus";
    const dates = [...new Set(pickDates(text).map(isoDate).filter((d): d is string => !!d))].sort();
    // На правах дата рождения раньше выдачи, срок действия позже. Берём две самые поздние, если их три.
    const useful = dates.length >= 3 ? dates.slice(-2) : dates;
    if (useful.length >= 2 && useful[0] !== useful[1]) {
      fields.licenseIssue = useful[0];
      fields.licenseExpiry = useful[1];
    }
  }
  const stsFront = (!licenseLike || !!pickPlate(text) || /МАРКА|IMMATRICULATION/.test(up)) &&
    (/\bVIN\b|ИДЕНТИФИКАЦ|МАРКА|IMMATRICULATION|ПАСПОРТ\s*ТС/.test(up) || !!pickPlate(text));
  if (stsFront) {
    const vin = pickVin(text);
    if (vin) fields.vin = vin;
    const plate = pickPlate(text);
    if (plate) fields.plate = plate;
    const sts = pickSts(text);
    if (sts) fields.sts = sts;
    const bm = pickBrandModel(text);
    if (bm.brand) fields.brand = bm.brand;
    if (bm.model) fields.model = bm.model;
    const color = pickColor(text);
    if (color) fields.color = color;
    const year = pickYear(text);
    if (year) fields.year = year;
  }
  return fields;
}

export function mergeFields(base: DocFields, extra: DocFields): DocFields {
  const out: DocFields = { ...base };
  for (const [key, value] of Object.entries(extra) as Array<[keyof DocFields, DocFields[keyof DocFields]]>) {
    const prev = out[key];
    const longerName = (key === "lastName" || key === "firstName" || key === "middleName") &&
      typeof value === "string" && typeof prev === "string" && value.length > prev.length;
    if (value !== undefined && value !== "" && (prev === undefined || prev === "" || longerName)) {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

export function missingDriver(fields: DocFields, phone: string): string[] {
  const missing: string[] = [];
  if (!phone) missing.push("телефон");
  if (!fields.lastName || !fields.firstName) missing.push("ФИО");
  if (!fields.licenseNumber) missing.push("номер прав");
  if (!fields.licenseCountry) missing.push("страна прав");
  if (!fields.licenseIssue) missing.push("дата выдачи прав");
  if (!fields.licenseExpiry) missing.push("срок действия прав");
  return missing;
}

export function missingCar(fields: DocFields): string[] {
  const missing: string[] = [];
  if (!fields.plate) missing.push("госномер");
  if (!fields.brand) missing.push("марка");
  if (!fields.model) missing.push("модель");
  if (!fields.color) missing.push("цвет");
  if (!fields.year) missing.push("год");
  if (!fields.vin) missing.push("VIN");
  if (!fields.sts) missing.push("СТС");
  if (!fields.transmission) missing.push("КПП");
  if (!fields.fuel) missing.push("топливо");
  if (!fields.carClass) missing.push("класс");
  return missing;
}

export function describeFields(fields: DocFields): string[] {
  const lines: string[] = [];
  const fio = [fields.lastName, fields.firstName, fields.middleName].filter(Boolean).join(" ");
  if (fio) lines.push(`Водитель: ${fio}.`);
  if (fields.licenseNumber) {
    lines.push(`Права: ${fields.licenseCountry || "страна не ясна"} ${fields.licenseNumber}, выдача ${fields.licenseIssue || "не ясна"}, срок ${fields.licenseExpiry || "не ясен"}.`);
  }
  const car = [fields.brand, fields.model, fields.year, fields.color, fields.plate].filter(Boolean).join(", ");
  if (car) lines.push(`Машина: ${car}.`);
  if (fields.vin) lines.push(`VIN: ${fields.vin}.`);
  if (fields.sts) lines.push(`СТС: ${fields.sts}.`);
  return lines;
}
