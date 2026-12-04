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
   * Префикс имени пользователя в Hiddify (поле name).
   * Виден в админке и иногда в карточке подписки, если в панели нет Brand title.
   * По умолчанию: Intercity
   */
  remarkPrefix?: string;
  /**
   * Бренд подписки для клиентов (INCY / Hiddify): фрагмент #… в URI импорта
   * и текст в сообщении бота. По умолчанию: Интерсити VPN.
   * Итоговый profile-title в INCY после обновления задаёт панель Hiddify
   * (User Page Title / Brand) — см. docs.
   */
  profileTitle?: string;
  /** срок пакета в панели (дни); биллинг бота управляет enable */
  packageDays?: number;
  /** лимит трафика GB в панели */
  usageLimitGb?: number;
};
