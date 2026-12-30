// Made-up material for the journey from first run to a proven skill (journey.spec.ts).
// Nobody's twin: an invented workshop, an invented skill, an invented public profile.

/** The document the owner adds. Its lines are what the stand-in reader quotes. */
export const NOTES_NAME = "bike-workshop-notes.txt";
export const NOTES = [
  "Bike workshop notes, spring",
  "I build wheels for the community bike workshop every Saturday.",
  "Wheel building is the part of the work I like best: lacing, truing and tensioning.",
  "The workshop opened in a borrowed garage and now has two stands.",
  "Last week I trued twelve wheels for the youth ride and none came back.",
].join("\n");

export const SKILL = "Wheel building";
export const PROJECT = "Community bike workshop";

/** What the stand-in reader suggests for NOTES: every passage word for word from its lines. */
export const READER_SUGGESTIONS = [
  { do: "fact", kind: "skill", name: SKILL, passage: "Wheel building is the part of the work I like best: lacing, truing and tensioning." },
  { do: "fact", kind: "project", name: PROJECT, passage: "I build wheels for the community bike workshop every Saturday." },
  { do: "evidence", kind: "skill", name: SKILL, stance: "affirms", passage: "Last week I trued twelve wheels for the youth ride and none came back." },
] as const;

/** Where each suggestion was read, as the source panel marks it. */
export const LINE_OF: Readonly<Record<string, number>> = {
  [READER_SUGGESTIONS[0].passage]: 3,
  [READER_SUGGESTIONS[1].passage]: 2,
  [READER_SUGGESTIONS[2].passage]: 5,
};

/** The stand-in reader's model, as the owner types it in Settings. */
export const READER_MODEL = "made-up-reader:1b";

/** A made-up public profile export that never names the skill. */
export const EXPORT_NAME = "Basic_LinkedInDataExport.zip";
export const EXPORT_FILES: Readonly<Record<string, string>> = {
  "Positions.csv": ["Company Name,Title,Description,Location,Started On,Finished On", "Riverside Cycle Co-op,Volunteer mechanic,Fixed brakes and gears.,Riverton,Mar 2021,"].join("\n"),
  "Skills.csv": ["Name", "Brake repair"].join("\n"),
};
