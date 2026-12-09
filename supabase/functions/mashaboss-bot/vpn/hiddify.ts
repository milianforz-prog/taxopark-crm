import type { VpnCreateInput, VpnCredentials, VpnEnv, VpnIssuer } from "./types.ts";

/**
 * Клиент панели Hiddify (или совместимого API с VLESS-подписками).
 * Конкретные пути API зависят от версии панели — задаются через env, без хардкода секретов.
 *
 * Ожидаемые секреты/переменные (см. MASHABOSS_BOT.md):
 * - VPN_PANEL_URL      базовый URL панели, например https://vpn.example.com
 * - VPN_PANEL_API_KEY  API-ключ / proxy-path proxy
 * - VPN_INBOUND_ID     (опционально) id профиля/inbound
 * - MASHABOSS_VPN_REMARK_PREFIX  (опционально) префикс имени клиента
 */
export class HiddifyVpnIssuer implements VpnIssuer {
  readonly name = "hiddify";

  constructor(private readonly env: Required<Pick<VpnEnv, "panelUrl" | "apiKey">> & VpnEnv) {
    if (!env.panelUrl || !env.apiKey) {
      throw new Error("HiddifyVpnIssuer: нужны VPN_PANEL_URL и VPN_PANEL_API_KEY");
    }
  }

  private base(): string {
    return this.env.panelUrl!.replace(/\/+$/, "");
  }

  private headers(): HeadersInit {
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Hiddify-API-Key": this.env.apiKey!,
      Authorization: `Bearer ${this.env.apiKey}`,
    };
  }

  async createUser(input: VpnCreateInput): Promise<VpnCredentials> {
    const remark = `${this.env.remarkPrefix || "mb"}-${input.driverId.slice(0, 8)}`;
    const body: Record<string, unknown> = {
      name: remark,
      comment: `tg:${input.telegramId};driver:${input.driverId}`,
      enable: true,
    };
    if (this.env.inboundId) body.inbound_id = this.env.inboundId;

    // Типичный путь Hiddify Admin API (проксируется через API key в URL у части установок).
    const url = `${this.base()}/api/v2/admin/user/`;
    const res = await fetch(url, { method: "POST", headers: this.headers(), body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Hiddify createUser HTTP ${res.status}: ${text.slice(0, 400)}`);
    }
    const data = text ? JSON.parse(text) : {};
    const providerUserId = String(data.uuid || data.id || data.user_id || "");
    const accessUri = String(
      data.subscription_url || data.uri || data.link || data.vless_link || "",
    );
    if (!providerUserId || !accessUri) {
      throw new Error("Hiddify createUser: в ответе нет uuid/uri — проверьте версию панели и API");
    }
    return { providerUserId, accessUri, provider: this.name };
  }

  async disableUser(providerUserId: string): Promise<void> {
    const url = `${this.base()}/api/v2/admin/user/${encodeURIComponent(providerUserId)}/`;
    const res = await fetch(url, {
      method: "PATCH",
      headers: this.headers(),
      body: JSON.stringify({ enable: false }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Hiddify disableUser HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
  }

  async enableUser(providerUserId: string): Promise<void> {
    const url = `${this.base()}/api/v2/admin/user/${encodeURIComponent(providerUserId)}/`;
    const res = await fetch(url, {
      method: "PATCH",
      headers: this.headers(),
      body: JSON.stringify({ enable: true }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Hiddify enableUser HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
  }
}
