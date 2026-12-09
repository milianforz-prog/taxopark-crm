import { HiddifyVpnIssuer } from "./hiddify.ts";
import { StubVpnIssuer } from "./stub.ts";
import type { VpnEnv, VpnIssuer } from "./types.ts";

export type { VpnCreateInput, VpnCredentials, VpnEnv, VpnIssuer } from "./types.ts";

/** Читает конфиг VPN из Deno.env (секреты не логировать). */
export function loadVpnEnv(): VpnEnv {
  return {
    provider: (Deno.env.get("VPN_PROVIDER") || "stub").toLowerCase(),
    panelUrl: Deno.env.get("VPN_PANEL_URL") || undefined,
    apiKey: Deno.env.get("VPN_PANEL_API_KEY") || undefined,
    inboundId: Deno.env.get("VPN_INBOUND_ID") || undefined,
    remarkPrefix: Deno.env.get("MASHABOSS_VPN_REMARK_PREFIX") || "mashaboss",
  };
}

/**
 * Фабрика: при отсутствии панели или VPN_PROVIDER=stub — заглушка.
 * Живые ключи не выдумываем: без URL/API key всегда stub.
 */
export function createVpnIssuer(env: VpnEnv = loadVpnEnv()): VpnIssuer {
  const hasPanel = Boolean(env.panelUrl && env.apiKey);
  if (env.provider === "hiddify" && hasPanel) {
    return new HiddifyVpnIssuer({
      ...env,
      panelUrl: env.panelUrl!,
      apiKey: env.apiKey!,
    });
  }
  if (env.provider !== "stub" && !hasPanel) {
    console.warn(`VPN: provider=${env.provider}, но нет VPN_PANEL_URL/API_KEY — используем stub`);
  }
  return new StubVpnIssuer();
}
