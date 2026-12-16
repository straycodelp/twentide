// The private IPv4 addresses a phone on the LAN can reach, likeliest first.
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

const VIRTUAL = /vethernet|virtualbox|vmware|hyper-v|wsl|docker|vbox|loopback|tailscale|zerotier|utun|bridge|^veth|^br-|^virbr/i;
const LIKELY = /wi-?fi|wlan|wireless|ethernet|^en|^eth|^wl/i;

export function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function lanAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): string[] {
  const found: { address: string, rank: number }[] = [];
  for (const [name, infos] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const info of infos ?? []) {
      if (info.family !== 'IPv4' || info.internal || !isPrivateIpv4(info.address)) continue;
      found.push({ address: info.address, rank: LIKELY.test(name) ? 0 : 1 });
    }
  }
  return found.toSorted((x, y) => x.rank - y.rank).map((f) => f.address);
}
