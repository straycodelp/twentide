// A session is told by its browser and system, which its user agent holds among much else.

// The first found wins: Edge also says Chrome, and both say Safari.
const BROWSERS = [['Edg/', 'Edge'], ['OPR/', 'Opera'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['CriOS/', 'Chrome'], ['Safari/', 'Safari']] as const;
const SYSTEMS = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Windows', 'Windows'], ['Mac OS X', 'macOS'], ['Linux', 'Linux']] as const;

const find = (agent: string, among: readonly (readonly [string, string])[]): string | undefined => among.find(([mark]) => agent.includes(mark))?.[1];

export function deviceName(agent: string): string {
  return [find(agent, BROWSERS), find(agent, SYSTEMS)].filter(Boolean).join(' · ') || agent;
}
