// Guest (not signed-in) shopping ends after this many minutes without activity; every request slides the deadline. It is the
// single setting for the web agent's guest cookie session and the API's guest shopping sessions (MCP and UCP): override it with
// GUEST_IDLE_MINUTES (1-1440).
export const DEFAULT_GUEST_IDLE_MINUTES = 30;

export function guestIdleMinutes(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.GUEST_IDLE_MINUTES?.trim();
  if (!raw) return DEFAULT_GUEST_IDLE_MINUTES;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 1440) throw new Error('GUEST_IDLE_MINUTES must be a whole number of minutes from 1 to 1440');
  return value;
}
export const guestIdleMs = (env: NodeJS.ProcessEnv = process.env) => guestIdleMinutes(env) * 60000;
