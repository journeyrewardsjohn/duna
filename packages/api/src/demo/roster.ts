/**
 * The demo club's sample people: fixed, so every demo club is the same club
 * and a reset gives back exactly what was there. Ages run from 6 to the
 * sixties; juniors live in households with a guardian; skill is varied.
 */

export const demoPersonaKeys = [
  "parent-of-two-juniors",
  "adult-member",
  "teen-tournament-player",
  "court-renter",
  "league-player",
  "new-member",
] as const;

export type DemoPersonaKey = (typeof demoPersonaKeys)[number];

export const demoPersonaLabels: Readonly<Record<DemoPersonaKey, string>> = {
  "parent-of-two-juniors": "Parent of two juniors",
  "adult-member": "Adult member",
  "teen-tournament-player": "Teen tournament player",
  "court-renter": "Court renter",
  "league-player": "League player",
  "new-member": "New member",
};

export type DemoRole = "coach" | "front-desk" | "adult" | "teen" | "junior";

export interface DemoRosterPerson {
  readonly key: string;
  readonly given: string;
  readonly family: string;
  readonly age: number;
  readonly gender: "men" | "women";
  readonly role: DemoRole;
  /** Duna Rating display (1–8); juniors have none yet. */
  readonly rating?: number;
  readonly yearsPlaying: number;
  readonly experience: "pickup" | "local-tournaments" | "collegiate";
  /** Days since joining the club. */
  readonly joinedDaysAgo: number;
  /** Household name and the key of its guardian. */
  readonly household?: string;
  readonly guardianKey?: string;
  readonly persona?: DemoPersonaKey;
  /** Holds the adult or junior membership. */
  readonly membership?: "adult" | "junior";
}

type Row = readonly [
  key: string,
  given: string,
  family: string,
  age: number,
  gender: "m" | "w",
  rating: number | undefined,
  joinedDaysAgo: number,
  extra?: Partial<DemoRosterPerson>,
];

function person(role: DemoRole, row: Row): DemoRosterPerson {
  const [key, given, family, age, gender, rating, joinedDaysAgo, extra] = row;
  const yearsPlaying = Math.max(
    0,
    Math.min(age - 5, Math.round((rating ?? 1) * 2.2)),
  );
  return {
    key,
    given,
    family,
    age,
    gender: gender === "m" ? "men" : "women",
    role,
    rating,
    yearsPlaying,
    experience:
      (rating ?? 0) >= 6
        ? "collegiate"
        : role === "teen" || (rating ?? 0) >= 3.5
          ? "local-tournaments"
          : "pickup",
    joinedDaysAgo,
    ...extra,
  };
}

const staff: readonly DemoRosterPerson[] = [
  person("coach", ["coach-maya", "Maya", "Torres", 34, "w", 6.8, 900]),
  person("coach", ["coach-daniel", "Daniel", "Kim", 41, "m", 6.4, 640]),
  person("front-desk", ["desk-priya", "Priya", "Shah", 27, "w", 3.2, 300]),
];

const adults: readonly DemoRosterPerson[] = (
  [
    [
      "jordan",
      "Jordan",
      "Hayes",
      33,
      "m",
      4.6,
      420,
      { persona: "adult-member", membership: "adult" },
    ],
    [
      "marcus",
      "Marcus",
      "Webb",
      38,
      "m",
      4.1,
      210,
      { persona: "court-renter" },
    ],
    [
      "sam",
      "Sam",
      "Okoro",
      29,
      "m",
      5.2,
      380,
      { persona: "league-player", membership: "adult" },
    ],
    ["lily", "Lily", "Chen", 26, "w", 2.4, 2, { persona: "new-member" }],
    ["grace", "Grace", "Moreno", 31, "w", 5.6, 510, { membership: "adult" }],
    ["owen", "Owen", "Fischer", 45, "m", 3.8, 700, { membership: "adult" }],
    ["hana", "Hana", "Sato", 24, "w", 4.9, 160, { membership: "adult" }],
    ["luca", "Luca", "Romano", 36, "m", 5.9, 820, { membership: "adult" }],
    ["tessa", "Tessa", "Byrne", 52, "w", 3.1, 1100, { membership: "adult" }],
    ["nate", "Nate", "Greene", 22, "m", 6.1, 90, { membership: "adult" }],
    ["ivy", "Ivy", "Nakamura", 28, "w", 4.4, 260],
    ["felix", "Felix", "Brandt", 61, "m", 2.9, 1400, { membership: "adult" }],
    ["camila", "Camila", "Reyes", 35, "w", 5.0, 340, { membership: "adult" }],
    ["andre", "Andre", "Dubois", 43, "m", 4.3, 610],
    ["mei", "Mei", "Lin", 30, "w", 3.6, 75],
    ["theo", "Theo", "Walsh", 27, "m", 5.4, 230, { membership: "adult" }],
    ["noor", "Noor", "Haddad", 39, "w", 3.9, 480],
    ["ben", "Ben", "Carter", 57, "m", 3.3, 950, { membership: "adult" }],
    ["sofia-g", "Sofia", "Gallagher", 25, "w", 4.7, 120],
    ["kai", "Kai", "Mahoe", 32, "m", 6.5, 670, { membership: "adult" }],
    ["ruth", "Ruth", "Abrams", 64, "w", 2.6, 1600, { membership: "adult" }],
    ["diego", "Diego", "Navarro", 34, "m", 4.8, 300],
  ] satisfies Row[]
).map((row) => person("adult", row));

/** Guardians, their juniors (6–12) and teens (13–17). */
const families: readonly DemoRosterPerson[] = [
  person("adult", [
    "rosa",
    "Rosa",
    "Alvarez",
    42,
    "w",
    3.4,
    560,
    {
      household: "Alvarez",
      persona: "parent-of-two-juniors",
      membership: "adult",
    },
  ]),
  person("junior", [
    "mateo",
    "Mateo",
    "Alvarez",
    11,
    "m",
    undefined,
    560,
    { household: "Alvarez", guardianKey: "rosa", membership: "junior" },
  ]),
  person("junior", [
    "lucia",
    "Lucia",
    "Alvarez",
    8,
    "w",
    undefined,
    400,
    { household: "Alvarez", guardianKey: "rosa", membership: "junior" },
  ]),
  person("adult", [
    "chris",
    "Chris",
    "Bennett",
    46,
    "m",
    3.7,
    720,
    { household: "Bennett" },
  ]),
  person("teen", [
    "ella",
    "Ella",
    "Bennett",
    16,
    "w",
    4.9,
    720,
    {
      household: "Bennett",
      guardianKey: "chris",
      persona: "teen-tournament-player",
      membership: "junior",
    },
  ]),
  person("adult", [
    "ada",
    "Ada",
    "Okafor",
    39,
    "w",
    4.2,
    300,
    { household: "Okafor", membership: "adult" },
  ]),
  person("junior", [
    "tobi",
    "Tobi",
    "Okafor",
    10,
    "m",
    undefined,
    300,
    { household: "Okafor", guardianKey: "ada", membership: "junior" },
  ]),
  person("junior", [
    "zara",
    "Zara",
    "Okafor",
    6,
    "w",
    undefined,
    120,
    { household: "Okafor", guardianKey: "ada" },
  ]),
  person("adult", [
    "erik",
    "Erik",
    "Lindqvist",
    48,
    "m",
    4.0,
    880,
    { household: "Lindqvist" },
  ]),
  person("teen", [
    "leo",
    "Leo",
    "Lindqvist",
    15,
    "m",
    4.4,
    880,
    { household: "Lindqvist", guardianKey: "erik", membership: "junior" },
  ]),
  person("junior", [
    "nora",
    "Nora",
    "Lindqvist",
    12,
    "w",
    undefined,
    600,
    { household: "Lindqvist", guardianKey: "erik", membership: "junior" },
  ]),
  person("adult", [
    "anjali",
    "Anjali",
    "Patel",
    44,
    "w",
    3.0,
    200,
    { household: "Patel" },
  ]),
  person("teen", [
    "dev",
    "Dev",
    "Patel",
    13,
    "m",
    3.6,
    200,
    { household: "Patel", guardianKey: "anjali" },
  ]),
  person("adult", [
    "marta",
    "Marta",
    "Kowalski",
    41,
    "w",
    3.5,
    450,
    { household: "Kowalski" },
  ]),
  person("teen", [
    "jonah",
    "Jonah",
    "Kowalski",
    17,
    "m",
    5.3,
    450,
    { household: "Kowalski", guardianKey: "marta", membership: "junior" },
  ]),
  person("teen", [
    "maya-k",
    "Maya",
    "Kowalski",
    14,
    "w",
    4.1,
    450,
    { household: "Kowalski", guardianKey: "marta" },
  ]),
];

export const demoRoster: readonly DemoRosterPerson[] = [
  ...staff,
  ...adults,
  ...families,
];

export function rosterPerson(key: string): DemoRosterPerson {
  const found = demoRoster.find((entry) => entry.key === key);
  if (!found) throw new Error(`Unknown demo person ${key}`);
  return found;
}

/** Players by key, for tournaments, clinics and leagues. */
export const demoPlayers = demoRoster.filter(
  (entry) => entry.role === "adult" || entry.role === "teen",
);
