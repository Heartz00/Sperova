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
import { jsearchAdapter } from "./jsearch.js";
import { himalayasAdapter } from "./himalayas.js";
import { jobicyAdapter } from "./jobicy.js";

/**
 * ReliefWeb needs an appname approved at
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
  jsearchAdapter,
  himalayasAdapter,
  jobicyAdapter,
];
