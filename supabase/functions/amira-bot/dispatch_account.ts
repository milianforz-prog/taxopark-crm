// The current Fleet account is scoped to one park and one confirmed driver.
// Keep missing values distinct from a zero limit. Never infer a payout allowance.
function decimal(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : null;
}

type Account = { type?: string; currency?: string; balance?: unknown; balance_limit?: unknown };
type Profiles = { driver_profiles?: { driver_profile?: { id?: string }; accounts?: Account[] }[] };
type Park = { fleet_park_id: string };
type Reader = (park: Park, path: string, query: object, headers: object, signal: AbortSignal) => Promise<Profiles>;

export async function readDispatchAccount(p: Park, driverId: string, fleet: Reader) {
  if (!driverId || !p?.fleet_park_id) return null;
  try {
    const result = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: { park: { id: p.fleet_park_id, driver_profile: { id: [driverId] } } },
      fields: { driver_profile: ["id"], account: ["type", "balance", "balance_limit", "currency"],
        car: [], park: [], current_status: [] },
      limit: 1
    }, {}, AbortSignal.timeout(4500));
    const profiles = result?.driver_profiles;
    if (!Array.isArray(profiles) || profiles.length !== 1 || profiles[0]?.driver_profile?.id !== driverId) return null;
    const accounts = profiles[0].accounts;
    if (!Array.isArray(accounts)) return null;
    const match = accounts.filter(a => a?.type === "current" && a.currency === "RUB");
    if (match.length !== 1) return null;
    return { balance: decimal(match[0].balance), balanceLimit: decimal(match[0].balance_limit) };
  } catch {
    // Fleet failures must not block support or expose a raw API response.
    return null;
  }
}
