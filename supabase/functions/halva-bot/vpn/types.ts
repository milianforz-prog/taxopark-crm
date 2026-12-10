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
  panelUrl?: string;
  apiKey?: string;
  /** id inbound / profile в панели */
  inboundId?: string;
  /** префикс remark для клиентов */
  remarkPrefix?: string;
};
