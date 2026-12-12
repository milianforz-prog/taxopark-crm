import type { VpnCreateInput, VpnCredentials, VpnEnv, VpnIssuer } from "./types.ts";

const DEFAULT_PROFILE_TITLE = "Интерсити VPN";
const DEFAULT_PACKAGE_DAYS = 30;
/** Hiddify treats usage_limit_GB=0 as «нет трафика» — VPN не работает. Высокий лимит ≈ без квоты. */
const DEFAULT_USAGE_LIMIT_GB = 1000;
/**
 * Целевой лимит одновременных IP/устройств на ключ (=1 устройство).
 * Поле в БД панели: `max_ips`. В Hiddify Manager v14 Admin API v2 поле
 * **не в схеме** (PATCH/POST молча игнорируют) и проверка в `is_active`
 * закомментирована — жёсткой блокировки второго устройства нет.
 * Шлём на create/repair на случай будущих/кастомных панелей + для verify.
 */
const DEFAULT_MAX_IPS = 1;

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
 * - VPN_USAGE_LIMIT_GB    лимит GB (по умолчанию 1000; 0 недопустимо — Hiddify режет трафик)
 * - VPN_MAX_IPS           одновременные IP на ключ (по умолчанию 1). См. комментарий выше.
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
    // 0 = «no traffic» в Hiddify, не «unlimited». Только положительные значения.
    return this.env.usageLimitGb != null && this.env.usageLimitGb > 0
      ? this.env.usageLimitGb
      : DEFAULT_USAGE_LIMIT_GB;
  }

  private maxIps(): number {
    return this.env.maxIps != null && this.env.maxIps > 0
      ? Math.floor(this.env.maxIps)
      : DEFAULT_MAX_IPS;
  }

  /**
   * Поля лимита устройств для create/repair.
   * `max_ips` — колонка User в Hiddify; `ip_limit` — алиас на случай других схем.
   * Unknown fields Admin API v2 отбрасывает (не ошибка).
   */
  private deviceLimitFields(): Record<string, number> {
    const n = this.maxIps();
    return { max_ips: n, ip_limit: n };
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

  /**
   * Hiddify profile-title ≈ branding (User Page Title / domain) + « » + user.name.
   * Ставим name = бренд. Если в INCY title двоится — в панели очистить
   * Customizing User Page → User Page Title (оставить пустым).
   * Tech-id — только в comment.
   */
  private panelUserName(): string {
    return this.brandName();
  }

  async createUser(input: VpnCreateInput): Promise<VpnCredentials> {
    const prefix = (this.env.remarkPrefix || "Intercity").trim() || "Intercity";
    const packageDays = this.packageDays();
    const usageLimitGb = this.usageLimitGb();
    const startDate = this.todayDate();

    const body: Record<string, unknown> = {
      name: this.panelUserName(),
      comment: `${prefix};tg:${input.telegramId};driver:${input.driverId}`,
      telegram_id: input.telegramId,
      enable: true,
      package_days: packageDays,
      usage_limit_GB: usageLimitGb,
      start_date: startDate,
      mode: "no_reset",
      ...this.deviceLimitFields(),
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
    }, "extendPackage");
  }

  /**
   * Force-repair presentation for an existing panel user (idempotent).
   * Always sets brand name, 30-day package from today, usage_limit=1000 GB,
   * max_ips/ip_limit=1 (если панель примет поле).
   * Does not rely on GET (some panel versions omit package_days in GET).
   */
  async syncPresentation(providerUserId: string): Promise<void> {
    await this.patchUser(providerUserId, {
      name: this.panelUserName(),
      usage_limit_GB: this.usageLimitGb(),
      package_days: this.packageDays(),
      start_date: this.todayDate(),
      enable: true,
      ...this.deviceLimitFields(),
    }, "syncPresentation");
  }

  /** Admin GET user — для verify после repair (без секретов в ответе наружу кроме name/days). */
  async getUserPresentation(providerUserId: string): Promise<Record<string, unknown>> {
    const res = await fetch(this.userUrl(providerUserId), {
      method: "GET",
      headers: this.headers(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Hiddify getUser HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = text ? JSON.parse(text) as Record<string, unknown> : {};
    const nested = (data.data || data.user) as Record<string, unknown> | undefined;
    const src = nested && typeof nested === "object" ? { ...data, ...nested } : data;
    return {
      name: src.name ?? null,
      package_days: src.package_days ?? null,
      usage_limit_GB: src.usage_limit_GB ?? src.usage_limit_gb ?? null,
      start_date: src.start_date ?? null,
      enable: src.enable ?? null,
      is_active: src.is_active ?? null,
      max_ips: src.max_ips ?? src.ip_limit ?? null,
      // v14 обычно [] / отсутствует — всё равно пробрасываем для ip-guard.
      devices: src.devices ?? src.ips ?? src.connected_devices ?? [],
      last_online: src.last_online ?? null,
      current_usage_GB: src.current_usage_GB ?? null,
    };
  }

  /**
   * Сменить UUID + отключить. Старые share-links / конфиги с прежним UUID перестают работать.
   * Новый UUID пишем в БД бота; ключ остаётся disabled до перевыдачи.
   */
  async rotateUserUuid(providerUserId: string): Promise<VpnCredentials> {
    const newUuid = crypto.randomUUID();
    await this.patchUser(providerUserId, {
      uuid: newUuid,
      enable: false,
    }, "rotateUserUuid");
    return {
      providerUserId: newUuid,
      accessUri: this.buildAccessUri(newUuid),
      provider: this.name,
    };
  }

  /**
   * Проксирует GET подписки с панели (client path).
   * User-Agent пробрасываем — Hiddify/INCY выбирают формат по UA.
   */
  async fetchSubscription(panelAccessUri: string, userAgent?: string): Promise<Response> {
    let url = panelAccessUri;
    try {
      const u = new URL(panelAccessUri);
      u.hash = "";
      url = u.toString();
    } catch { /* keep raw */ }
    const headers: Record<string, string> = {
      Accept: "*/*",
    };
    if (userAgent) headers["User-Agent"] = userAgent;
    // Без admin key: client subscription URL публичный по uuid path.
    return await fetch(url, { method: "GET", headers, redirect: "follow" });
  }
}
