/**
 * Заглушка выдачи ключей: не обращается к реальной панели и не создаёт живые credentials.
 * Нужна, пока VPN_PANEL_URL / ключи не заданы. URI помечен как stub — клиенты его не примут.
 */ export class StubVpnIssuer {
  name = "stub";
  async createUser(input) {
    const id = `stub-${input.driverId.slice(0, 12)}-${input.telegramId}`;
    // Ненастоящий URI: схема vless, но host/uuid вымышленные и явно помечены stub.
    const accessUri = `vless://00000000-0000-4000-8000-000000000000@127.0.0.1:443` + `?encryption=none&security=reality&type=tcp&sni=stub.invalid` + `#stub-intercity2-${encodeURIComponent(input.displayName.slice(0, 24))}`;
    return {
      providerUserId: id,
      accessUri,
      provider: this.name
    };
  }
  async disableUser(_providerUserId) {
  // no-op
  }
  async enableUser(_providerUserId) {
  // no-op
  }
  async extendPackage(_providerUserId, _days) {
  // no-op
  }
  async syncPresentation(_providerUserId) {
  // no-op
  }
  async getUserPresentation(_providerUserId) {
    return {
      name: null,
      package_days: null,
      usage_limit_GB: null,
      max_ips: 1,
      devices: []
    };
  }
  async rotateUserUuid(providerUserId) {
    const id = `stub-rotated-${providerUserId.slice(0, 12)}`;
    return {
      providerUserId: id,
      accessUri: `vless://00000000-0000-4000-8000-000000000001@127.0.0.1:443#stub-rotated`,
      provider: this.name
    };
  }
  async fetchSubscription(panelAccessUri, _userAgent) {
    return new Response(`# stub subscription\n${panelAccessUri}\n`, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8"
      }
    });
  }
}
