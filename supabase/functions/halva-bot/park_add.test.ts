import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createDriverInPark, type CreateDriverInput } from "./park_add.ts";

const base: CreateDriverInput = {
  telegramId: 123,
  phone: "+70000000000",
  fullName: "Тест Пример",
  licenseCountry: "rus",
  licenseNumber: "0000000000",
  licenseIssue: "2024-01-01",
  licenseExpiry: "2034-01-01",
  employmentType: "individual_entrepreneur",
  taxSystem: "USNP",
  idDocAddress: "Тестовый адрес",
  valueAddedTax: false,
  inn: "502736960367",
  email: "driver@example.com",
};

async function checkRequest(
  overrides: Partial<CreateDriverInput>,
  expected: "0" | "omit" | "reject-vat" | "reject-inn" | "reject-email",
) {
  const originalFetch = globalThis.fetch;
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = (url, init) => {
    if (String(url).includes("/driver-work-rules?")) {
      return Promise.resolve(
        Response.json({ rules: [{ id: "three", name: "3" }] }),
      );
    }
    if (String(url).endsWith("/v1/parks/contractors/profile")) {
      bodies.push(JSON.parse(String(init?.body)).contractor.person);
      throw new Error("captured profile");
    }
    throw new Error("unexpected request");
  };
  const rejectText = expected === "reject-vat"
    ? "уточнить ставку"
    : expected === "reject-inn"
    ? "нужен ИНН"
    : expected === "reject-email"
    ? "нужен email"
    : "captured profile";
  try {
    await assertRejects(
      () =>
        createDriverInPark(
          {} as Parameters<typeof createDriverInPark>[0],
          {
            id: "test",
            fleet_park_id: "test",
            name: "test",
            client_id: "",
            api_key: "",
          },
          { ...base, ...overrides },
        ),
      Error,
      rejectText,
    );
    const captured = expected === "0" || expected === "omit";
    assertEquals(bodies.length, captured ? 1 : 0);
    if (expected === "omit") {
      assertEquals("value_added_tax" in bodies[0], false);
    }
    if (expected === "0") {
      assertEquals(bodies[0].value_added_tax, "0");
      assertEquals(bodies[0].tax_identification_number, "502736960367");
      assertEquals(
        (bodies[0].contact_info as Record<string, unknown>).email,
        "driver@example.com",
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test("Fleet: ИП УСН и УСНП без НДС — строка 0", async () => {
  await checkRequest({}, "0");
  await checkRequest({ taxSystem: "USN" }, "0");
});

Deno.test("Fleet: не угадывать ставку при ответе «да»", async () => {
  await checkRequest({ valueAddedTax: true }, "reject-vat");
});

Deno.test("Fleet: ИП без ИНН или email не уходит в Fleet", async () => {
  await checkRequest({ inn: undefined }, "reject-inn");
  await checkRequest({ email: undefined }, "reject-email");
});

Deno.test("Fleet: не добавлять НДС без ответа или вне ИП УСН/УСНП", async () => {
  await checkRequest({ valueAddedTax: undefined }, "omit");
  await checkRequest({ taxSystem: "OSN" }, "omit");
});
