/**
 * The run lifecycle's two thresholds, in a file with no imports so that
 * `apps/dashboard` can read the same numbers the sweeper acts on. The
 * dashboard's stuck-runs view flags a run by these, and a copy there would
 * drift the first time one changed.
 */

/**
 * How long a run may sit in `RUNNING` before it is presumed abandoned.
 *
 * The sweeper's cron must fire more often than this, or a crashed run waits
 * longer than it needs to - every 5 minutes gives three chances per window.
 *
 * Long enough that a slow-but-alive run is not stolen from underneath itself. A
 * run settles up to 100 purchases per batch (`CLAIM_LIMIT`) and loops, so
 * fifteen minutes is generous for a merchant with a normal backlog and still
 * short enough that a pod killed mid-run does not strand a day's money.
 */
export const STALE_AFTER_MINUTES = 15;

/**
 * How many times a run may be attempted before it is given up on.
 *
 * Without this a merchant whose settlement genuinely cannot complete - a
 * malformed policy, a purchase the claim keeps choking on - cycles between
 * RUNNING and PENDING forever, and every tick it is picked up is a tick some
 * other merchant was not.
 */
export const MAX_ATTEMPTS = 3;
