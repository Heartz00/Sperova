import type { JobAdapter } from "@sperova/shared";
import { greenhouseAdapter } from "./greenhouse.js";
import { leverAdapter } from "./lever.js";
import { ashbyAdapter } from "./ashby.js";
import { workableAdapter } from "./workable.js";
import { remotiveAdapter } from "./remotive.js";
import { remoteokAdapter } from "./remoteok.js";
import { reliefwebAdapter } from "./reliefweb.js";
import { adzunaAdapter } from "./adzuna.js";
import { usajobsAdapter } from "./usajobs.js";

/**
 * JSearch isn't registered yet: the provided RapidAPI key returns "not
 * subscribed to this API" until subscribed on the JSearch page (spec section
 * 4.1 lists it as a source, but it needs that one-time dashboard step first).
 * ReliefWeb IS registered, but needs an appname approved at
 * https://apidoc.reliefweb.int/parameters#appname before it'll return data
 * (see docs/DECISIONS.md) -- until then it just reports an error each run,
 * which the pipeline tolerates without affecting the other sources.
 */
export const adapters: JobAdapter[] = [
  greenhouseAdapter,
  leverAdapter,
  ashbyAdapter,
  workableAdapter,
  remotiveAdapter,
  remoteokAdapter,
  reliefwebAdapter,
  adzunaAdapter,
  usajobsAdapter,
];
