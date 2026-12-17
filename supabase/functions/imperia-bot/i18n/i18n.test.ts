import { assertEquals } from "jsr:@std/assert@1";
import {
  BTN_LANGUAGE,
  codes,
  dictionaries,
  localizeOutgoing,
  localizeReason,
  needsLanguageChoice,
  replyAliases,
  translator,
} from "./index.ts";
import { CAR_COLORS, FUEL_TYPES, TRANSMISSIONS } from "../car_create.ts";

const catalog = new Map(dictionaries.flatMap((part) => Object.entries(part)));

Deno.test("four languages stay extensible and Russian is the key", () => {
  assertEquals(codes, ["ru", "uz", "tg", "ky"]);
  assertEquals(translator("ru")("👤 Кабинет"), "👤 Кабинет");
  assertEquals(translator("uz")("👤 Кабинет").includes("Kabinet"), true);
  assertEquals(translator("tg")("👤 Кабинет").includes("Утоқ"), true);
  assertEquals(translator("ky")("👤 Кабинет").includes("Кабинет"), true);
  assertEquals(translator("uz")(BTN_LANGUAGE).includes("Tilni"), true);
});

Deno.test("placeholders survive translation", () => {
  for (const [key, row] of catalog) {
    const slots = (key.match(/\{\d+\}/g) || []).slice().sort();
    for (const text of row) {
      assertEquals((text.match(/\{\d+\}/g) || []).slice().sort(), slots, key);
    }
  }
});

Deno.test("every dictionary row has Uzbek, Tajik and Kyrgyz text", () => {
  for (const [key, row] of catalog) {
    assertEquals(row.length, 3, key);
    for (const text of row) assertEquals(text.trim().length > 0, true, key);
  }
});

Deno.test("dispatcher paragraphs translate and free text stays", () => {
  const prefix = "💬 Сообщение от диспетчера парка «Империя»:";
  const uz = localizeOutgoing("uz", prefix + "\n\nсвободный текст диспетчера");
  assertEquals(uz.includes("Imperia"), true);
  assertEquals(uz.includes("свободный текст диспетчера"), true);
  assertEquals(localizeOutgoing("ru", prefix), prefix);
  assertEquals(localizeOutgoing("ky", "свободный текст диспетчера"), "свободный текст диспетчера");
});

Deno.test("old and translated reply buttons still mean the Russian action", () => {
  const aliases = replyAliases(["👤 Кабинет", "🚪 Выйти", "📱 Поделиться номером", BTN_LANGUAGE]);
  assertEquals(aliases.get("👤 Кабинет"), "👤 Кабинет");
  assertEquals(aliases.get("👤 Kabinet"), "👤 Кабинет");
  assertEquals(aliases.get("🚪 Chiqish"), "🚪 Выйти");
  assertEquals(aliases.get("🌐 Тилди өзгөртүү"), BTN_LANGUAGE);
  assertEquals(aliases.get("📱 Raqamni ulashish"), "📱 Поделиться номером");
});

Deno.test("language is asked only before a new driver continues", () => {
  assertEquals(needsLanguageChoice(null, false, false), true);
  assertEquals(needsLanguageChoice("uz", false, false), false);
  assertEquals(needsLanguageChoice(null, true, false), false);
  assertEquals(needsLanguageChoice(null, false, true), false);
  assertEquals(needsLanguageChoice("ru", false, false), false);
});

Deno.test("colors, gearbox, fuel and 23:58 copy are in the catalog", () => {
  for (const color of CAR_COLORS) assertEquals(catalog.has(color), true, color);
  for (const row of TRANSMISSIONS) assertEquals(catalog.has(row.label), true, row.label);
  for (const row of FUEL_TYPES) assertEquals(catalog.has(row.label), true, row.label);
  const shift = [...catalog.keys()].find((key) => key.includes("23:58") && key.includes("пока смена включена"));
  assertEquals(typeof shift, "string");
  assertEquals(translator("uz")(shift!).includes("23:58"), true);
});

Deno.test("tax codes, license countries and unknown VPN reasons stay out of the driver catalog", () => {
  for (const code of ["ОСН", "УСН", "АУСН", "ОСНП", "УСНП", "KGZ", "RUS", "UZB", "KAZ", "TJK"]) {
    assertEquals(catalog.has(code), false, code);
  }
  assertEquals(localizeReason("uz", "какая-то новая причина от панели"), "dispetcherga yozing");
  assertEquals(localizeReason("uz", "списание не прошло"), "yechish o‘tmadi");
  assertEquals(
    localizeReason("tg", "недостаточно средств на балансе (100 ₽), нужно 249 ₽"),
    "ба диспетчер муроҷиат кунед",
  );
});
