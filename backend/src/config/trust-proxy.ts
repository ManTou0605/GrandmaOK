import { isIP } from 'node:net';

/** 網段最小的前綴長度，避免以極大的網段達到「信任所有來源」的效果。 */
const MIN_PREFIX = { 4: 8, 6: 32 } as const;

/**
 * 解析 TRUST_PROXY：以逗號分隔的 IP 或 CIDR。空白代表不信任任何代理。
 * 任何一項不合法就回傳 undefined，不會只採用合法的部分。
 *
 * true、數字（跳躍次數）、loopback 等 Express 別名都不接受，因為無法確認信任的對象。
 */
export function parseTrustProxy(value: string): string[] | undefined {
  if (value.trim() === '') {
    return [];
  }
  const entries = value.split(',').map((entry) => entry.trim());
  return entries.every(isTrustedSource) ? entries : undefined;
}

function isTrustedSource(entry: string): boolean {
  const [address, prefix, ...rest] = entry.split('/');
  const family = isIP(address);
  if (rest.length > 0 || (family !== 4 && family !== 6)) {
    return false;
  }
  if (family === 6 && !isAllowedIpv6(address, prefix)) {
    return false;
  }
  if (prefix === undefined) {
    return true;
  }
  return (
    /^[1-9]\d{0,2}$/.test(prefix) &&
    Number(prefix) >= MIN_PREFIX[family] &&
    Number(prefix) <= (family === 4 ? 32 : 128)
  );
}

/**
 * 除了本機的 ::1，不接受第一組為 0 的 IPv6。這個範圍包含 IPv4 對應位址
 * （::ffff:0:0/96），可能在不明顯的情況下信任所有 IPv4。IPv4 請直接以 IPv4 格式填寫。
 */
function isAllowedIpv6(address: string, prefix: string | undefined): boolean {
  // 含有區域識別（例如 fe80::1%eth0）時無法解析，視為不合法
  const url = `http://[${address}]`;
  if (!URL.canParse(url)) {
    return false;
  }
  const canonical = new URL(url).hostname;
  if (canonical === '[::1]') {
    return prefix === undefined || prefix === '128';
  }
  return !canonical.startsWith('[::') && !canonical.startsWith('[0:');
}
