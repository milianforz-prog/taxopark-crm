import { assertEquals } from "jsr:@std/assert@1";
import {
  BTN_LANGUAGE,
  codes,
  dictionaries,
  localizeOutgoing,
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
  assertEquals(translator("uz")("🚕 <b>Халва</b>").includes("Halva"), true);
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

Deno.test("known dispatcher phrases are translated on the way out", () => {
  const ack = "Приняли ваше сообщение. Диспетчер уже смотрит — ответим здесь в чате.";
  const uz = localizeOutgoing("uz", ack);
  assertEquals(uz.includes("Xabaringizni oldik"), true);
  assertEquals(localizeOutgoing("ru", ack), ack);
  const joined = [
    "Приняли. Диспетчер свяжется с вами.",
    "Запрос согласован: смена отключена. Условия работы: 3%.",
  ].join("\n\n");
  const tg = localizeOutgoing("tg", joined);
  assertEquals(tg.includes("Қабул кардем"), true);
  assertEquals(tg.includes("хомӯш шуд"), true);
  assertEquals(localizeOutgoing("ky", "свободный текст диспетчера"), "свободный текст диспетчера");
});

Deno.test("old and translated reply buttons still mean the Russian action", () => {
  const aliases = replyAliases(["👤 Кабинет", "🚪 Выйти", BTN_LANGUAGE]);
  assertEquals(aliases.get("👤 Кабинет"), "👤 Кабинет");
  assertEquals(aliases.get("👤 Kabinet"), "👤 Кабинет");
  assertEquals(aliases.get("🚪 Chiqish"), "🚪 Выйти");
  assertEquals(aliases.get("🌐 Тилди өзгөртүү"), BTN_LANGUAGE);
});

Deno.test("language is asked only before a new driver continues", () => {
  assertEquals(needsLanguageChoice(null, false, false), true);
  assertEquals(needsLanguageChoice("uz", false, false), false);
  assertEquals(needsLanguageChoice(null, true, false), false);
  assertEquals(needsLanguageChoice(null, false, true), false);
});

Deno.test("colors, gearbox, fuel and 23:30 copy are in the catalog", () => {
  for (const color of CAR_COLORS) assertEquals(catalog.has(color), true, color);
  for (const row of TRANSMISSIONS) assertEquals(catalog.has(row.label), true, row.label);
  for (const row of FUEL_TYPES) assertEquals(catalog.has(row.label), true, row.label);
  const shift = [...catalog.keys()].find((key) => key.includes("23:30"));
  assertEquals(typeof shift, "string");
  assertEquals(translator("uz")(shift!).includes("23:30"), true);
});

Deno.test("every driver-facing t() literal is a catalog key", async () => {
  const files = ["../index.ts", "../sms_otp.ts", "../staff.ts"];
  for (const file of files) {
    const text = await Deno.readTextFile(new URL(file, import.meta.url));
    const re = /\b(?:t|tr)\(\s*"((?:\\.|[^"\\])*)"/g;
    for (const match of text.matchAll(re)) {
      const key = JSON.parse(`"${match[1]}"`) as string;
      assertEquals(catalog.has(key), true, `${file}: ${key.slice(0, 80)}`);
    }
  }
});
