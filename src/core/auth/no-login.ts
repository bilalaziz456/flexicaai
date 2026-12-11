/**
 * A team member saved WITHOUT a login yet (owner, 2026-12-12): a doctor imported from
 * a sheet that gave no username and password. The clinic admin sets one on Team.
 *
 * `users.password_hash` is NOT NULL and read in many places, so "no login" is this
 * marker in it rather than a NULL. It is not a bcrypt hash, so no password can ever
 * match it (`verifyPassword` refuses any hash that starts with "!"). Pure: the Team
 * pages and queries read it too.
 */
export const NO_LOGIN_HASH = "!no-login";

export const hasLogin = (passwordHash: string): boolean => passwordHash !== NO_LOGIN_HASH;
