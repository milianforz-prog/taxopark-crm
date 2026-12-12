/** Интерфейс выдачи VPN-ключей (Hiddify / VLESS). Реализации: stub или панель по env. */

export type VpnCreateInput = {
  driverId: string;
  telegramId: number;
  displayName: string;
};

export type VpnCredentials = {
  /** id пользователя/клиента в панели */
  providerUserId: string;
  /** URI для Happ / v2rayNG / Hiddify (vless://… или subscription URL) */
  accessUri: string;
  /** имя провайдера в логах/БД */
  provider: string;
};

export interface VpnIssuer {
  readonly name: string;
  createUser(input: VpnCreateInput): Promise<VpnCredentials>;
  disableUser(providerUserId: string): Promise<void>;
  enableUser(providerUserId: string): Promise<void>;
  /**
   * Продлить пакет в панели на N дней с сегодняшнего дня
   * (после успешного автосписания бота ~раз в месяц).
   */
  extendPackage(providerUserId: string, days?: number): Promise<void>;
  /**
   * Force-repair presentation в INCY: brand name, 30 дней с сегодня,
   * usage_limit_GB=1000, max_ips/ip_limit=1.
   */
  syncPresentation(providerUserId: string): Promise<void>;
  /** Проверка полей пользователя в панели после repair. */
  getUserPresentation?(providerUserId: string): Promise<Record<string, unknown>>;
  /**
   * Сменить UUID пользователя в панели (инвалидирует старые конфиги/ссылки).
   * Возвращает новый uuid и новый panel subscription URI.
   */
  rotateUserUuid?(providerUserId: string): Promise<VpnCredentials>;
  /** Скачать тело подписки с панели (для vpn_sub proxy). */
  fetchSubscription?(panelAccessUri: string, userAgent?: string): Promise<Response>;
}

export type VpnEnv = {
  /** stub | hiddify */
  provider: string;
  /** Origin или origin+admin path панели */
  panelUrl?: string;
  /**
   * API key = UUID админа из admin-ссылки Hiddify
   * (https://domain/<admin_path>/<ADMIN_UUID>/admin/), не «общий секретный ключ».
   */
  apiKey?: string;
  /** Proxy Path for Admins, если panelUrl без path */
  adminPath?: string;
  /** Proxy Path for Clients — для сборки https://domain/<client>/<uuid>/ */
  clientPath?: string;
  /** id inbound / profile в панели (редко нужен в Hiddify v2) */
  inboundId?: string;
  /**
   * Префикс для comment в Hiddify (админка), не для name в INCY.
   * По умолчанию: Intercity
   */
  remarkPrefix?: string;
  /**
   * Бренд подписки для клиентов (INCY / Hiddify): поле name пользователя,
   * #fragment URI и текст в сообщении бота. По умолчанию: Интерсити VPN.
   */
  profileTitle?: string;
  /**
   * Срок пакета в панели (дни) с момента выдачи / продления.
   * По умолчанию 30 — как автосписание бота. После успешного charge бот
   * снова выставляет package_days + start_date.
   */
  packageDays?: number;
  /**
   * Лимит трафика GB в панели. По умолчанию 1000.
   * Не ставить 0 — Hiddify трактует 0 как «нет трафика», VPN не работает.
   * Строку usage в INCY гасит панель: Settings → Show Usage in Sublink = OFF.
   */
  usageLimitGb?: number;
  /**
   * Одновременные IP / устройства на ключ (Hiddify `max_ips`, алиас `ip_limit`).
   * По умолчанию 1. В Hiddify Manager v14 Admin API поле обычно игнорируется,
   * а runtime-проверка закомментирована — см. docs/intercity2-vpn-plan.md.
   */
  maxIps?: number;
};
