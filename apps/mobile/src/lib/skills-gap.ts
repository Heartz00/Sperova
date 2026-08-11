export interface TaxonomySkill {
  id: string;
  canonicalName: string;
  aliases: string[];
}

export interface LearningResource {
  skillId: string;
  title: string;
  provider: string | null;
  url: string;
  minutes: number | null;
}

export interface SkillMatch {
  name: string;
}

export interface SkillGap {
  name: string;
  resource: LearningResource | null;
}

function namesFor(skill: TaxonomySkill): string[] {
  return [skill.canonicalName, ...skill.aliases];
}

function mentionsSkill(text: string, skill: TaxonomySkill): boolean {
  const haystack = text.toLowerCase();
  return namesFor(skill).some((name) => haystack.includes(name.toLowerCase()));
}

function profileHasSkill(profileSkills: string[], skill: TaxonomySkill): boolean {
  const names = namesFor(skill).map((n) => n.toLowerCase());
  return profileSkills.some((ps) => {
    const lower = ps.toLowerCase();
    return names.some((name) => lower.includes(name) || name.includes(lower));
  });
}

// Job Detail's "Your Fit" / "Your Gaps" (design spec C.3). The job_skills
// table (job -> required skill_id) exists in the schema but nothing in the
// ingestion pipeline populates it yet, so rather than block this feature on
// that pipeline work, we match the seeded skills taxonomy against the raw
// job description text directly. Real data (a seeded canonical skill list +
// real free learning resources), an honest heuristic, clearly documented --
// not a fabricated per-user score.
export function computeSkillsGap(
  jobDescription: string,
  profileSkills: string[],
  taxonomy: TaxonomySkill[],
  resources: LearningResource[],
): { matched: SkillMatch[]; gaps: SkillGap[] } {
  const mentioned = taxonomy.filter((s) => mentionsSkill(jobDescription, s));

  const matched: SkillMatch[] = [];
  const gaps: SkillGap[] = [];

  for (const skill of mentioned) {
    if (profileHasSkill(profileSkills, skill)) {
      matched.push({ name: skill.canonicalName });
    } else {
      const resource = resources.find((r) => r.skillId === skill.id) ?? null;
      gaps.push({ name: skill.canonicalName, resource });
    }
  }

  return { matched, gaps };
}
