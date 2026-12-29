// Twenty made-up drafts for one made-up side, each marked by hand as fitting
// or not (ap-12). Nobody here is real; the side and its rules are made up.

/** The side's own written rules, as the owner would type them on the Sides screen. */
export const WORK_TONE = ["Plain and short, for colleagues.", "At most 60 words.", "Avoid: synergy, rockstar, ninja, game-changer, circle back"].join("\n");

export interface MadeUpDraft {
  text: string;
  fits: boolean;
  /** Why it does not fit, when it does not. */
  why?: "long" | "word";
}

const padding = "The rollout went to the second region on Tuesday and we watched the dashboards for an hour before moving on. ";

export const DRAFTS: MadeUpDraft[] = [
  { fits: true, text: "The release is out. Two fixes went in, and the slow page loads faster now." },
  { fits: true, text: "Thanks for the review yesterday. I changed the error text as you asked." },
  { fits: true, text: "Standup notes: the import is done, the tests are green, and the docs wait for Friday." },
  { fits: true, text: "Can we move the planning meeting to the afternoon? The morning is full of interviews." },
  { fits: true, text: "I looked at the flaky test. It waits on a timer; a fake clock fixes it." },
  { fits: true, text: "The new hire starts on Monday. Their laptop is ready and the accounts are made." },
  { fits: true, text: "We dropped the old search endpoint. Nothing called it in the last month." },
  { fits: true, text: "Short update: the bug is found, the fix is small, and it ships tomorrow." },
  { fits: true, text: "The design review is moved to next week, so the screens can settle first." },
  { fits: true, text: "I will be out on Thursday. The on-call list has someone for every hour." },
  { fits: true, text: "The cost report is attached. Storage grew a little; compute stayed flat." },
  { fits: true, text: "Please read the migration plan before the call. It is two pages." },
  { fits: false, why: "long", text: padding.repeat(4) },
  { fits: false, why: "long", text: `Here is the whole story of the outage. ${padding.repeat(3)}In the end a restart fixed it.` },
  { fits: false, why: "long", text: `${padding.repeat(2)}Then the third region went too. ${padding.repeat(2)}` },
  { fits: false, why: "long", text: `A long note on the quarter. ${padding.repeat(5)}` },
  { fits: false, why: "word", text: "The new pipeline is a real game-changer for the team." },
  { fits: false, why: "word", text: "Great synergy between the two squads this sprint." },
  { fits: false, why: "word", text: "Let's circle back on the budget after the holidays." },
  { fits: false, why: "word", text: "Our on-call rockstar fixed the queue in ten minutes." },
];
