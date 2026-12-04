import type { VpnCreateInput, VpnCredentials, VpnEnv, VpnIssuer } from "./types.ts";

/**
 * Клиент Admin API Hiddify Manager (API v2 / панель ~v14.x).
 *
 * Нужные env (секреты не логировать):
 * - VPN_PANEL_URL         origin или origin+admin path, напр. https://intersity.ru
 *                         или https://intersity.ru/<proxy_path_admin>
 * - VPN_PANEL_ADMIN_PATH  Proxy Path for Admins (если URL без path). Из admin-ссылки:
 *                         https://domain/<ADMIN_PATH>/<ADMIN_UUID>/admin/
 * - VPN_PANEL_API_KEY     UUID админа (сегмент admin-ссылки), НЕ «общий секретный ключ»
 *                         из Settings. Заголовок: Hiddify-API-Key
 * - VPN_PANEL_CLIENT_PATH Proxy Path for Clients — для subscription URI
 *                         https://domain/<CLIENT_PATH>/<user_uuid>/
 * - VPN_REMARK_PREFIX     префикс name в панели (по умолчанию Intercity)
 * - VPN_PROFILE_TITLE     бренд в #fragment URI (по умолчанию «Интерсити VPN»)
 * - VPN_PACKAGE_DAYS      (опц., по умолчанию 3650) — срок в панели; биллинг бота сам
 *                         гасит ключ через enable=false
 * - VPN_USAGE_LIMIT_GB    (опц., по умолчанию 1000)
 *
 * Запрос create: POST {base}/{adminPath}/api/v2/admin/user/
 * Ответ create обычно содержит uuid, но не subscription_url — URI собираем сами.
 */
export class HiddifyVpnIssuer implements VpnIssuer {
  readonly name = "hiddify";

  constructor(private readonly env: Required<Pick<VpnEnv, "panelUrl" | "apiKey">> & VpnEnv) {
    if (!env.panelUrl || !env.apiKey) {
      throw new Error("HiddifyVpnIssuer: нужны VPN_PANEL_URL и VPN_PANEL_API_KEY");
    }
  }

  /** Origin панели без trailing slash (схема+хост[+порт]). */
  private origin(): string {
    const raw = this.env.panelUrl!.replace(/\/+$/, "");
    try {
      const u = new URL(raw);
      return `${u.protocol}//${u.host}`;
    } catch {
      return raw;
    }
  }

  /**
   * База Admin API: origin + admin proxy path.
   * Если VPN_PANEL_URL уже содержит path — используем его (удобно класть admin path в URL).
   * Иначе добавляем VPN_PANEL_ADMIN_PATH.
   */
  private adminBase(): string {
    const raw = this.env.panelUrl!.replace(/\/+$/, "");
    let withPath = raw;
    try {
      const u = new URL(raw);
      const path = u.pathname.replace(/\/+$/, "");
      if (path && path !== "/") {
        withPath = `${u.protocol}//${u.host}${path}`;
      } else {
        const admin = (this.env.adminPath || "").replace(/^\/+|\/+$/g, "");
        if (!admin) {
          throw new Error(
            "Hiddify: нужен VPN_PANEL_ADMIN_PATH (Proxy Path for Admins) или path в VPN_PANEL_URL",
          );
        }
        withPath = `${u.protocol}//${u.host}/${admin}`;
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Hiddify:")) throw e;
      const admin = (this.env.adminPath || "").replace(/^\/+|\/+$/g, "");
      withPath = admin ? `${raw}/${admin}` : raw;
    }
    return withPath.replace(/\/+$/, "");
  }

  private headers(): HeadersInit {
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Hiddify-API-Key": this.env.apiKey!,
    };
  }

  /** Страница пользователя / subscription: /<client_path>/<uuid>/[#profile] */
  private buildAccessUri(userUuid: string): string {
    const fromEnv = (this.env.clientPath || "").replace(/^\/+|\/+$/g, "");
    if (!fromEnv) {
      throw new Error(
        "Hiddify: нет subscription URI в ответе и не задан VPN_PANEL_CLIENT_PATH",
      );
    }
    return this.withProfileFragment(`${this.origin()}/${fromEnv}/${userUuid}/`);
  }

  /** Имя профиля при импорте в INCY/Hiddify (#fragment; на сервер не уходит). */
  private withProfileFragment(uri: string): string {
    const title = (this.env.profileTitle || "Интерсити VPN").trim() || "Интерсити VPN";
    try {
      const u = new URL(uri);
      if (u.hash && u.hash.length > 1) return uri;
      u.hash = title;
      return u.toString();
    } catch {
      if (uri.includes("#")) return uri;
      return `${uri}#${encodeURIComponent(title)}`;
    }
  }

  private extractUuid(data: Record<string, unknown>): string {
    const raw = data.uuid ?? data.id ?? data.user_id;
    return raw != null ? String(raw) : "";
  }

  private extractAccessUri(data: Record<string, unknown>): string {
    const keys = [
      "subscription_url",
      "uri",
      "link",
      "vless_link",
      "user_url",
      "profile_url",
    ];
    for (const k of keys) {
      const v = data[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  }

  async createUser(input: VpnCreateInput): Promise<VpnCredentials> {
    // Короткий уникальный name для админки; брендинг подписки — VPN_PROFILE_TITLE + панель.
    const prefix = (this.env.remarkPrefix || "Intercity").trim() || "Intercity";
    const remark = `${prefix}-${input.driverId.slice(0, 8)}`;
    const packageDays = this.env.packageDays && this.env.packageDays > 0
      ? this.env.packageDays
      : 3650;
    const usageLimitGb = this.env.usageLimitGb != null && this.env.usageLimitGb >= 0
      ? this.env.usageLimitGb
      : 1000;

    const body: Record<string, unknown> = {
      name: remark,
      comment: `tg:${input.telegramId};driver:${input.driverId}`,
      telegram_id: input.telegramId,
      enable: true,
      is_active: true,
      package_days: packageDays,
      usage_limit_GB: usageLimitGb,
      mode: "no_reset",
    };
    if (this.env.inboundId) body.inbound_id = this.env.inboundId;

    const url = `${this.adminBase()}/api/v2/admin/user/`;
    const res = await fetch(url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      // Не логируем тело целиком в throw для вызывающего — коротко, без ключей.
      const hint = res.status === 404
        ? " (проверьте VPN_PANEL_ADMIN_PATH / path в VPN_PANEL_URL)"
        : res.status === 401 || res.status === 403
        ? " (VPN_PANEL_API_KEY должен быть UUID админа из admin-ссылки, не shared secret)"
        : "";
      throw new Error(`Hiddify createUser HTTP ${res.status}${hint}: ${text.slice(0, 240)}`);
    }

    let data: Record<string, unknown> = {};
    try {
      data = text ? JSON.parse(text) as Record<string, unknown> : {};
    } catch {
      throw new Error("Hiddify createUser: ответ не JSON");
    }

    // Некоторые версии кладут пользователя в data / user.
    const nested = (data.data || data.user) as Record<string, unknown> | undefined;
    const src = nested && typeof nested === "object" ? { ...data, ...nested } : data;

    const providerUserId = this.extractUuid(src);
    if (!providerUserId) {
      throw new Error("Hiddify createUser: в ответе нет uuid");
    }

    let accessUri = this.extractAccessUri(src);
    if (!accessUri) {
      accessUri = this.buildAccessUri(providerUserId);
    } else {
      accessUri = this.withProfileFragment(accessUri);
    }

    return { providerUserId, accessUri, provider: this.name };
  }

  async disableUser(providerUserId: string): Promise<void> {
    const url = `${this.adminBase()}/api/v2/admin/user/${encodeURIComponent(providerUserId)}/`;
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
    const url = `${this.adminBase()}/api/v2/admin/user/${encodeURIComponent(providerUserId)}/`;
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
