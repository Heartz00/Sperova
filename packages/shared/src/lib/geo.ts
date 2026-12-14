/**
 * Country + region dictionary used to decide remote-hiring eligibility.
 *
 * Deliberately a curated list, not all ~250 ISO countries: it covers every
 * country that shows up in practice in remote-job location strings plus
 * Sperova's three launch markets (US, Nigeria, India). A country missing
 * from here degrades safely -- a posting naming it can't be parsed as
 * restricted, so it falls back to "unknown" rather than wrongly excluding
 * anyone.
 *
 * supabase/migrations/20261211120000_remote_eligibility.sql seeds
 * public.countries from this same data so the database can resolve a
 * profile's free-text country to a code. Keep the two in sync.
 */

export type BaseRegion = "africa" | "europe" | "middle_east" | "north_america" | "latam" | "asia" | "oceania";

export interface Country {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  /** Lower-case alternative spellings/abbreviations matched as whole tokens. */
  aliases: string[];
  region: BaseRegion;
}

export const COUNTRIES: Country[] = [
  // Africa
  { code: "NG", name: "Nigeria", aliases: ["nga", "naija"], region: "africa" },
  { code: "GH", name: "Ghana", aliases: [], region: "africa" },
  { code: "KE", name: "Kenya", aliases: [], region: "africa" },
  { code: "ZA", name: "South Africa", aliases: ["rsa"], region: "africa" },
  { code: "EG", name: "Egypt", aliases: [], region: "africa" },
  { code: "MA", name: "Morocco", aliases: [], region: "africa" },
  { code: "TN", name: "Tunisia", aliases: [], region: "africa" },
  { code: "RW", name: "Rwanda", aliases: [], region: "africa" },
  { code: "UG", name: "Uganda", aliases: [], region: "africa" },
  { code: "TZ", name: "Tanzania", aliases: [], region: "africa" },
  { code: "ET", name: "Ethiopia", aliases: [], region: "africa" },
  { code: "SN", name: "Senegal", aliases: [], region: "africa" },
  { code: "CI", name: "Cote d'Ivoire", aliases: ["côte d'ivoire", "ivory coast"], region: "africa" },
  { code: "CM", name: "Cameroon", aliases: [], region: "africa" },
  { code: "ZM", name: "Zambia", aliases: [], region: "africa" },
  { code: "ZW", name: "Zimbabwe", aliases: [], region: "africa" },
  { code: "MU", name: "Mauritius", aliases: [], region: "africa" },
  // Europe
  { code: "GB", name: "United Kingdom", aliases: ["uk", "u.k.", "great britain", "britain", "england", "scotland", "wales"], region: "europe" },
  { code: "IE", name: "Ireland", aliases: [], region: "europe" },
  { code: "DE", name: "Germany", aliases: ["deutschland"], region: "europe" },
  { code: "FR", name: "France", aliases: [], region: "europe" },
  { code: "NL", name: "Netherlands", aliases: ["the netherlands", "holland"], region: "europe" },
  { code: "BE", name: "Belgium", aliases: [], region: "europe" },
  { code: "LU", name: "Luxembourg", aliases: [], region: "europe" },
  { code: "ES", name: "Spain", aliases: [], region: "europe" },
  { code: "PT", name: "Portugal", aliases: [], region: "europe" },
  { code: "IT", name: "Italy", aliases: [], region: "europe" },
  { code: "CH", name: "Switzerland", aliases: [], region: "europe" },
  { code: "AT", name: "Austria", aliases: [], region: "europe" },
  { code: "SE", name: "Sweden", aliases: [], region: "europe" },
  { code: "NO", name: "Norway", aliases: [], region: "europe" },
  { code: "DK", name: "Denmark", aliases: [], region: "europe" },
  { code: "FI", name: "Finland", aliases: [], region: "europe" },
  { code: "PL", name: "Poland", aliases: [], region: "europe" },
  { code: "CZ", name: "Czech Republic", aliases: ["czechia"], region: "europe" },
  { code: "RO", name: "Romania", aliases: [], region: "europe" },
  { code: "HU", name: "Hungary", aliases: [], region: "europe" },
  { code: "GR", name: "Greece", aliases: [], region: "europe" },
  { code: "BG", name: "Bulgaria", aliases: [], region: "europe" },
  { code: "HR", name: "Croatia", aliases: [], region: "europe" },
  { code: "RS", name: "Serbia", aliases: [], region: "europe" },
  { code: "UA", name: "Ukraine", aliases: [], region: "europe" },
  { code: "EE", name: "Estonia", aliases: [], region: "europe" },
  { code: "LT", name: "Lithuania", aliases: [], region: "europe" },
  { code: "LV", name: "Latvia", aliases: [], region: "europe" },
  { code: "TR", name: "Turkey", aliases: ["türkiye", "turkiye"], region: "europe" },
  // Middle East
  { code: "AE", name: "United Arab Emirates", aliases: ["uae", "dubai"], region: "middle_east" },
  { code: "SA", name: "Saudi Arabia", aliases: ["ksa"], region: "middle_east" },
  { code: "IL", name: "Israel", aliases: [], region: "middle_east" },
  { code: "QA", name: "Qatar", aliases: [], region: "middle_east" },
  // North America
  { code: "US", name: "United States", aliases: ["usa", "us", "u.s.", "u.s.a.", "united states of america"], region: "north_america" },
  { code: "CA", name: "Canada", aliases: [], region: "north_america" },
  // Latin America
  { code: "MX", name: "Mexico", aliases: ["méxico"], region: "latam" },
  { code: "BR", name: "Brazil", aliases: ["brasil"], region: "latam" },
  { code: "AR", name: "Argentina", aliases: [], region: "latam" },
  { code: "CO", name: "Colombia", aliases: [], region: "latam" },
  { code: "CL", name: "Chile", aliases: [], region: "latam" },
  { code: "PE", name: "Peru", aliases: [], region: "latam" },
  { code: "UY", name: "Uruguay", aliases: [], region: "latam" },
  { code: "CR", name: "Costa Rica", aliases: [], region: "latam" },
  // Asia
  { code: "IN", name: "India", aliases: ["ind", "bharat"], region: "asia" },
  { code: "PK", name: "Pakistan", aliases: [], region: "asia" },
  { code: "BD", name: "Bangladesh", aliases: [], region: "asia" },
  { code: "LK", name: "Sri Lanka", aliases: [], region: "asia" },
  { code: "PH", name: "Philippines", aliases: [], region: "asia" },
  { code: "ID", name: "Indonesia", aliases: [], region: "asia" },
  { code: "MY", name: "Malaysia", aliases: [], region: "asia" },
  { code: "SG", name: "Singapore", aliases: [], region: "asia" },
  { code: "TH", name: "Thailand", aliases: [], region: "asia" },
  { code: "VN", name: "Vietnam", aliases: ["viet nam"], region: "asia" },
  { code: "JP", name: "Japan", aliases: [], region: "asia" },
  { code: "KR", name: "South Korea", aliases: ["korea"], region: "asia" },
  { code: "CN", name: "China", aliases: [], region: "asia" },
  { code: "HK", name: "Hong Kong", aliases: [], region: "asia" },
  { code: "TW", name: "Taiwan", aliases: [], region: "asia" },
  // Oceania
  { code: "AU", name: "Australia", aliases: [], region: "oceania" },
  { code: "NZ", name: "New Zealand", aliases: [], region: "oceania" },
];

/** Region phrases -> the base regions they cover. Order matters: longer phrases first. */
export const REGION_PHRASES: { phrase: RegExp; regions: BaseRegion[]; label: string }[] = [
  { phrase: /\bsub[- ]saharan africa\b/i, regions: ["africa"], label: "Sub-Saharan Africa" },
  { phrase: /\bnorth(ern)? america\b/i, regions: ["north_america"], label: "North America" },
  { phrase: /\blatin america\b|\blatam\b|\bsouth america\b|\bcentral america\b/i, regions: ["latam"], label: "Latin America" },
  { phrase: /\bamericas\b|\bamers?\b/i, regions: ["north_america", "latam"], label: "the Americas" },
  { phrase: /\bemea\b/i, regions: ["europe", "middle_east", "africa"], label: "EMEA" },
  { phrase: /\bapac\b|\basia[- ]pacific\b/i, regions: ["asia", "oceania"], label: "APAC" },
  { phrase: /\bmiddle east\b|\bmena\b/i, regions: ["middle_east"], label: "Middle East" },
  { phrase: /\bafrica\b/i, regions: ["africa"], label: "Africa" },
  { phrase: /\beurope\b|\beuropean union\b|\beu\b|\beea\b/i, regions: ["europe"], label: "Europe" },
  { phrase: /\basia\b/i, regions: ["asia"], label: "Asia" },
  { phrase: /\boceania\b/i, regions: ["oceania"], label: "Oceania" },
];

const byCode = new Map(COUNTRIES.map((c) => [c.code, c]));

export function countryByCode(code: string): Country | undefined {
  return byCode.get(code.toUpperCase());
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// One matcher per country: name + aliases as whole tokens. "us" is matched
// case-sensitively as "US" only, so the English word "us" ("join us") never
// counts as the United States.
const countryMatchers: { country: Country; re: RegExp; reUpperUs?: RegExp }[] = COUNTRIES.map((country) => {
  const terms = [country.name.toLowerCase(), ...country.aliases].filter((t) => t !== "us");
  const re = new RegExp(`(^|[^a-z])(${terms.map(escapeRegex).join("|")})(?=$|[^a-z])`, "i");
  return { country, re, reUpperUs: country.code === "US" ? /(^|[^A-Za-z])US(?=$|[^A-Za-z])/ : undefined };
});

/** Every country named in a free-text string ("Remote - US or Canada" -> [US, CA]). */
// Place names that contain a country name but aren't that country. They are
// US states, which US_PLACES below maps back to the US.
const FALSE_COUNTRY_PHRASES = /\bnew mexico\b|\bnew south wales\b|\bnew england\b|\bnew jersey\b/gi;

// Most US/Canada/India postings name a city or state, not the country
// ("San Francisco, CA", "Remote - California", "Nashville, TN").
const US_STATES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
  "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine",
  "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada",
  "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma",
  "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah",
  "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia",
];
// After a comma or "Remote -" only ("Austin, TX", "Remote - OR"), and
// upper-case only, so "or" is never Oregon. IN (Indiana) is left out: it
// collides with India.
const US_STATE_CODE =
  /(?:,|\b[Rr]emote\s*[-–—,:]?|\bREMOTE\s*[-–—,:]?)\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/;

const CITY_HINTS: Record<string, string[]> = {
  US: [
    "san francisco", "sf bay area", "bay area", "silicon valley", "new york city", "nyc", "seattle", "austin", "boston",
    "chicago", "los angeles", "denver", "atlanta", "miami", "san diego", "san jose", "palo alto", "mountain view",
    "menlo park", "redwood city", "foster city", "el segundo", "portland", "nashville", "salt lake city", "dallas",
    "houston", "philadelphia", "pittsburgh", "detroit", "minneapolis", "phoenix", "raleigh", "orlando",
  ],
  CA: ["toronto", "vancouver", "montreal", "ottawa", "calgary", "edmonton", "waterloo", "mississauga", "ontario", "british columbia", "quebec", "alberta"],
  GB: ["london", "manchester", "edinburgh", "glasgow", "bristol", "cambridge", "oxford", "leeds", "birmingham", "newcastle"],
  IE: ["dublin", "cork"],
  IN: ["bangalore", "bengaluru", "hyderabad", "mumbai", "delhi", "new delhi", "pune", "chennai", "gurgaon", "gurugram", "noida", "kolkata", "ahmedabad"],
  NG: ["lagos", "abuja", "port harcourt", "ibadan", "kano", "enugu"],
  KE: ["nairobi"],
  GH: ["accra"],
  ZA: ["cape town", "johannesburg"],
  EG: ["cairo"],
  DE: ["berlin", "munich", "hamburg", "frankfurt", "cologne"],
  FR: ["paris", "lyon"],
  NL: ["amsterdam", "rotterdam"],
  ES: ["madrid", "barcelona"],
  PT: ["lisbon", "porto"],
  PL: ["warsaw", "krakow", "kraków", "wroclaw"],
  SE: ["stockholm"],
  CH: ["zurich", "zürich", "geneva"],
  AU: ["sydney", "melbourne", "brisbane", "perth"],
  JP: ["tokyo"],
  KR: ["seoul"],
  BR: ["sao paulo", "são paulo", "rio de janeiro"],
  MX: ["mexico city", "guadalajara"],
  AE: ["abu dhabi"],
};

function wordRegex(terms: string[]): RegExp {
  return new RegExp(`(^|[^\\p{L}])(${terms.map(escapeRegex).join("|")})(?=$|[^\\p{L}])`, "iu");
}

const usStatesRe = wordRegex(US_STATES);
const cityMatchers = Object.entries(CITY_HINTS).map(([code, cities]) => ({ code, re: wordRegex(cities) }));

export function findCountries(text: string): Country[] {
  const cleaned = text.replace(FALSE_COUNTRY_PHRASES, " ");
  const codes = new Set<string>();
  for (const { country, re, reUpperUs } of countryMatchers) {
    if (re.test(cleaned) || (reUpperUs && reUpperUs.test(cleaned))) codes.add(country.code);
  }
  if (usStatesRe.test(text) || US_STATE_CODE.test(text)) codes.add("US");
  for (const { code, re } of cityMatchers) if (re.test(text)) codes.add(code);
  return COUNTRIES.filter((c) => codes.has(c.code));
}

/** Every region named in a free-text string, with the base regions it covers. */
export function findRegions(text: string): { label: string; regions: BaseRegion[] }[] {
  // Strip country names that contain a region word so "South Africa" isn't read as all of Africa.
  const stripped = text.replace(/south africa/gi, " ");
  return REGION_PHRASES.filter((r) => r.phrase.test(stripped)).map(({ label, regions }) => ({ label, regions }));
}

/** Resolve a user's free-text country ("Lagos, Nigeria", "NG", "india") to a code, or null. */
export function resolveCountryCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (/^[A-Za-z]{2}$/.test(trimmed) && byCode.has(trimmed.toUpperCase())) return trimmed.toUpperCase();
  const found = findCountries(trimmed);
  return found.length === 1 ? found[0]!.code : null;
}

/**
 * Standard UTC offsets (hours) per country, for sources that restrict by
 * time zone (Himalayas' timezoneRestrictions). Multi-zone countries list
 * their main zones; DST is ignored, as the sources ignore it.
 */
export const UTC_OFFSETS: Record<string, number[]> = {
  NG: [1], GH: [0], KE: [3], ZA: [2], EG: [2], MA: [1], TN: [1], RW: [2], UG: [3], TZ: [3], ET: [3], SN: [0],
  CI: [0], CM: [1], ZM: [2], ZW: [2], MU: [4],
  GB: [0], IE: [0], PT: [0], DE: [1], FR: [1], NL: [1], BE: [1], LU: [1], ES: [1], IT: [1], CH: [1], AT: [1], SE: [1],
  NO: [1], DK: [1], PL: [1], CZ: [1], HU: [1], HR: [1], RS: [1], FI: [2], RO: [2], GR: [2], BG: [2], UA: [2], EE: [2],
  LT: [2], LV: [2], TR: [3],
  AE: [4], SA: [3], IL: [2], QA: [3],
  US: [-5, -6, -7, -8], CA: [-3.5, -4, -5, -6, -7, -8],
  MX: [-6, -7], BR: [-3], AR: [-3], CO: [-5], CL: [-4, -3], PE: [-5], UY: [-3], CR: [-6],
  IN: [5.5], PK: [5], BD: [6], LK: [5.5], PH: [8], ID: [7, 8, 9], MY: [8], SG: [8], TH: [7], VN: [7], JP: [9], KR: [9],
  CN: [8], HK: [8], TW: [8],
  AU: [8, 9.5, 10], NZ: [12],
};

/** Whether any of a country's standard offsets is in a source's allowed list. */
export function countryInTimezones(code: string, allowedOffsets: number[]): boolean {
  const offsets = UTC_OFFSETS[code];
  if (!offsets) return false;
  return offsets.some((o) => allowedOffsets.includes(o));
}
