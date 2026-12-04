import type { VpnCreateInput, VpnCredentials, VpnEnv, VpnIssuer } from "./types.ts";

const DEFAULT_PROFILE_TITLE = "Интерсити VPN";
const DEFAULT_PACKAGE_DAYS = 30;
const DEFAULT_USAGE_LIMIT_GB = 0;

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
 * - VPN_PROFILE_TITLE     бренд = поле name в панели + #fragment (по умолчанию «Интерсити VPN»)
 * - VPN_REMARK_PREFIX     только в comment для админки (по умолчанию Intercity)
 * - VPN_PACKAGE_DAYS      срок пакета с выдачи/продления (по умолчанию 30)
 * - VPN_USAGE_LIMIT_GB    лимит GB (по умолчанию 0 = unlimited)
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

  private brandName(): string {
    return (this.env.profileTitle || DEFAULT_PROFILE_TITLE).trim() || DEFAULT_PROFILE_TITLE;
  }

  private packageDays(): number {
    return this.env.packageDays && this.env.packageDays > 0
      ? this.env.packageDays
      : DEFAULT_PACKAGE_DAYS;
  }

  private usageLimitGb(): number {
    return this.env.usageLimitGb != null && this.env.usageLimitGb >= 0
      ? this.env.usageLimitGb
      : DEFAULT_USAGE_LIMIT_GB;
  }

  /** YYYY-MM-DD в UTC — Hiddify start_date. */
  private todayDate(): string {
    return new Date().toISOString().slice(0, 10);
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

  private userUrl(providerUserId: string): string {
    return `${this.adminBase()}/api/v2/admin/user/${encodeURIComponent(providerUserId)}/`;
  }

  private async patchUser(
    providerUserId: string,
    body: Record<string, unknown>,
    op: string,
  ): Promise<void> {
    const res = await fetch(this.userUrl(providerUserId), {
      method: "PATCH",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Hiddify ${op} HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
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
    const title = this.brandName();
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
    // name = только бренд (INCY profile-title / fake usage label).
    // Tech-id — в comment для админки, не в UI водителя.
    const prefix = (this.env.remarkPrefix || "Intercity").trim() || "Intercity";
    const brand = this.brandName();
    const packageDays = this.packageDays();
    const usageLimitGb = this.usageLimitGb();
    const startDate = this.todayDate();

    const body: Record<string, unknown> = {
      name: brand,
      comment: `${prefix};tg:${input.telegramId};driver:${input.driverId}`,
      telegram_id: input.telegramId,
      enable: true,
      is_active: true,
      package_days: packageDays,
      usage_limit_GB: usageLimitGb,
      start_date: startDate,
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
    await this.patchUser(providerUserId, { enable: false }, "disableUser");
  }

  async enableUser(providerUserId: string): Promise<void> {
    await this.patchUser(providerUserId, { enable: true }, "enableUser");
  }

  async extendPackage(providerUserId: string, days?: number): Promise<void> {
    const packageDays = days && days > 0 ? days : this.packageDays();
    await this.patchUser(providerUserId, {
      package_days: packageDays,
      start_date: this.todayDate(),
      enable: true,
      is_active: true,
    }, "extendPackage");
  }

  async syncPresentation(providerUserId: string): Promise<void> {
    const body: Record<string, unknown> = {
      name: this.brandName(),
      usage_limit_GB: this.usageLimitGb(),
    };

    // Миграция старых ключей с package_days≈3650 («Осталось 3649 дней» в INCY).
    // Новых с ~30 не трогаем; срок после автосписания двигает extendPackage.
    try {
      const res = await fetch(this.userUrl(providerUserId), {
        method: "GET",
        headers: this.headers(),
      });
      if (res.ok) {
        const text = await res.text();
        const data = text ? JSON.parse(text) as Record<string, unknown> : {};
        const nested = (data.data || data.user) as Record<string, unknown> | undefined;
        const src = nested && typeof nested === "object" ? { ...data, ...nested } : data;
        const days = Number(src.package_days);
        if (Number.isFinite(days) && days > 60) {
          body.package_days = this.packageDays();
          body.start_date = this.todayDate();
        }
      }
    } catch {
      // GET опционален — name/usage всё равно PATCH ниже.
    }

    await this.patchUser(providerUserId, body, "syncPresentation");
  }
}
