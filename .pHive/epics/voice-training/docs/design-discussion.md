# Design discussion: Sosia learns how you sound

Second draft, 2026-12-29. From [requirement.md](requirement.md) (the owner's decisions, closed), [research-brief.md](research-brief.md) and the [card design](../../../design/voice-cards/brief.md), revised against [grill-record.md](grill-record.md). Marks such as [H1] show where a finding is answered. "My guess" marks a number nobody has measured.

**Words** [V1, V2, V3, V4]. Story vt-01 puts these in CONTEXT before any store is made.
- A **voice** is one trained add-on; it replaces "personal model". The 0 to 1 number in `src/check.ts` becomes "voice score".
- A **recipe** is which writing a voice learns from: years, kinds, sources. A **pick** is an answer that prefers one version. "Choices" keeps its old meaning, `choices.db`.
- A **lesson** is anything the next training learns from: a **fix** (the owner's words) or a pick. The window counts them apart: "3 fixes and 40 picks".
- A **test piece** is kept from training (`held_back` in `writing.db`). "Held" stays the word for private.
- There are two downloads: the **writing kit** to use a voice, and the **training kit** to make one.

## 1. What Are We Doing?

We turn a script that worked once into a part of Sosia for every owner. The owner picks which "you" Sosia should sound like, their own computer trains it, they judge it by throwing cards, and then use it in chat, in drafts and from other programs. It is for somebody who has never opened a terminal.

Done looks like this. Home says "Five cards about how you sound". The owner throws five between two calls and closes the window; tomorrow it goes on where it stopped. Under "How you sound" they choose "my school years, mail and poems", see how much that is, read the size and the time, and press Train. They stop it for a call and go on later. New cards come from the new voice, with a count of which one they prefer. They press "Use this voice", and drafts sound like them with the facts unchanged. If they do none of this, Sosia works as before.

Not in here: a model that answers questions by itself, publishing a voice, or training on other people's words.

## 2. What I Found

**What we can stand on.** `src/writing.ts` stores kind, date, source and state, so a recipe can be counted today. `training/voice.py` prepares, trains and writes drafts. `src/model/claude-here.ts` shows how to run a child process that dies with Sosia. `src/model/config.ts` already speaks the format `llama-server` answers in.

**What is missing.** A job that outlives a request, a screen for the writing, a step that rewrites a draft, a place for the card style, and a permission for programs to ask for writing.

**Traps in the present code.** `ownerSays()` also moves `held` pieces, so a friendly "yes, all my mail" would release mail held as "may hold a secret". `writing.db` has no upgrade path. A backup stores each file as one blob of at most 1 GB, so a base model inside `SOSIA_HOME` breaks it; a voice (66 to 132 MB, computed) fits. The trial's `train` cannot resume. The training text holds marks such as `[name]`, and names of other people stay in it. `checkDraftClaims` asks whether a sentence has a link, not whether it matches its draft, so it is the wrong check for a rewrite [H2].

**What the trial adds.** The first round was best; later ones learned pieces by heart. The longest run of words copied from a taught piece was 7, in 4 to 6 of 20 drafts, all ordinary phrases. Papers do far worse than mail: only about one part in five gives a usable pair.

**What the outside says** [H8]. In one study, 4 texts written or corrected by the person did as much as 500 picks. That was one person, 20 comparisons and another training method, so it is a hint that own words are strong, not proof about fixes. So a card that teaches must not ask the owner to retype something they already wrote.

## 3. My Proposed Approach

### The choices

**Trainer: torch + peft on AMD first, mlx-lm on Apple second, then NVIDIA, then processor only.** AMD is proven. Apple's tool is MIT and needs no torch to train. All sit behind one contract: pairs in, progress lines, a point to resume from, an add-on out. QVAC Fabric could later replace most of the 10 GB, but its makers call it unfinished.

**Training is a child of Sosia's server**, because ap-08 wants nothing left running. It stops with the window and goes on from its last saved point.

**Serving: `llama-server`.** MIT, 18 to 33 MB, on every kind of machine, a voice per request. Ollama dropped add-ons from its docs; the trial's stack would need the training kit to write one sentence.

**One add-on per voice,** so one can be removed alone. A recipe may mix years and kinds. Speech, letters to a partner and assisted posts need their own tick and are suggested as separate voices.

**The first deck is invented** [C1, U1, H4]. The untrained model makes up everyday messages the owner never wrote, as plain drafts. Two voices write each one: "early years" and "all years". No piece is looked up, no test piece is used, there is no original to retype, there is no end to them, and every card teaches. The twenty refused drafts are never shown again.

**Test cards are rare** [H5, U3, U7]. They come only from kept-back pieces, at most one card in five, and only when a new voice waits to be judged. If the owner presses "Fix it" on one, the window first says "This one only measures, it will not teach". They may go on or leave it; either way the card leaves the count, because the secret is out.

**"Better" is a running count** [U4]. It takes every first answer that puts the same two voices side by side, before either has learned from it, and shows test cards on a line of their own. Beside it stands "too early to say", "leaning" or "fairly sure". The owner may stop at any time and may overrule it. Neither counts as no difference; Later and fixes count for nobody. No number of cards is required. Looking often makes luck look like proof, so "fairly sure" needs a stricter margin than a single look would. A tie keeps the voice in use.

**The bar changes openly** [C3]. ARCHITECTURE compares with a large model shown samples. That would send the owner's writing to an online model for many owners, and it never happened in the trial. The first voice is compared with the same small model shown samples, later ones with the voice in use. ARCHITECTURE is changed to say so.

**Two checks on every rewrite, both against the plain draft** [H1, H2, U5]. *Facts:* names, numbers, number words, dates, addresses, negations and questions must be the same on both sides, and no `[name]` marks. *Copying:* a run of 8 or more words from a taught piece that is not in the plain draft is refused. A paragraph that fails keeps its plain words and is marked. No rule sees "might" become "will", or a copied phrase of 7 words; the plain text is always one press away, and the screen never says "checked" without saying what was checked.

**One new store, `voice.db`,** beside the twin: mode 0600, id `SOSV` (free), a format number, an upgrade path and `secure_delete` from day one. It holds cards, answers, pairs, lessons, recipes, voices, runs and the card style. Nothing here touches `twin.db`. Models and kits live outside `SOSIA_HOME`, on a disk the owner picks.

**Where the owner's words may be** [H9]. In `writing.db` and `voice.db`. Python gets its pairs through a pipe, not a file. Saved points hold numbers, not text, in a 0700 folder that backups skip; it is cleared at the end, and at the next start after a crash. `llama-server` keeps no log and reads its key from a file, never an argument. The deck file is deleted once read. The trial's loose pairs, drafts and pages are deleted as soon as the first deck is made. Backups stay unencrypted, as they are for the whole twin; only the file that travels to another computer is encrypted.

### Slice 1a: The hand of cards (first, alone)

*The owner can:* open "How you sound", see a hand of two, throw, put off, undo, change an answer, write a fix, close and come back [U2].

*Changes:* `src/voice/store.ts`, `src/voice/cards.ts`, routes, one screen and one deck part. The motion rules change with it, not only the entries: "no exit animations" gets the exception `card-throw`, and "swipe" leaves the `leave` list [C2]. The deck comes in by `sosia voice cards add <file>`.

*Saved:* a new row per answer, before anything moves; the place in the deck; words being typed; which voices wrote a card, kept on the server until the round ends. No card here comes from a piece of writing, so deleting a chat has nothing to reach yet [U9]. When a voice is removed, its cards and their fixes go too.

*Release* [P2]: the last story merges, makes a release, takes a backup of the owner's twin, updates the copy they really open, runs the command (it prints counts only), and looks at the screen there. Until this is done, 1a is not done. For owners without cards the menu entry is hidden; this is honest, since slice 3 is the first that gives everybody cards.

*Could go wrong:* a lost answer, which has cost us the owner's patience once. *Proof:* the server is killed right after an answer and the answer is there.

### Slice 1b: The other ways

*The owner can:* choose the style in Settings (hand, both on one card, one card yes or no, "Mix it up"), start from Home, and read what a round taught.

A round is always five cards [U6]. In the one-card style both versions of a message come in the same round where they fit, so five cards give two pairs and one single answer. A single answer is saved as it is, says something about habits, and never becomes a pair. The style changes only between rounds, and a half-answered message is not brought back in another style. Test cards do not appear in the one-card style, since half a comparison measures nothing.

*Proof:* each style by mouse, keys, touch size and less motion; the same picks give the same rows.

### Slice 2: Which "you"

*The owner can:* name a recipe, and see at once how many pieces and words it has, how many wait for their word, and whether that is enough. *Changes:* selection in `src/writing.ts`; the owner's word per piece and per range of years; a yes that no longer moves `held`; an upgrade path; speech from the owner's own turns (held recordings never). The owner's side of chats with other assistants needs a reader per export: [data not provided: export formats].

*Saved:* the recipe, not a copy, so new writing joins at the next training. *Could go wrong:* too little. I would refuse under 50 usable pieces and warn under 300 (my guess). *Proof:* a planted secret, a held recording and another speaker are never counted.

### Slice 3: Train in the window (AMD on Linux)

*The owner can:* see sizes and free space, say yes, train, stop, go on, and remove a voice.

**Sizes** [H6]. To use only: about 4.3 GB. To train and use: about 22 GB (10 software, 8 model, 4.3 for use), plus working room that the first real run must measure. The converter to `llama-server`'s format is part of the training kit, at a fixed version, and is updated with it.

**Small recipes** [H5]. With fewer than 20 usable test pieces no score can pick a round, so it trains one round and says so. Test pieces are marked once and for good in `voice.db`: a taught piece never becomes a test, nor the reverse, even after a new import [H4]. When they run out, invented cards go on and the screen says the test pieces are used up.

**What is judged is what is used** [H7]. Cards are written by `llama-server` with the converted voice, so the writing kit comes in this slice. A converted voice must also pass both checks as often as the unconverted one on the same invented messages. The first deck, written by the trial's stack, teaches but counts for no later verdict.

**The job and the lock** [U8]. A backup does not disturb the job. Restore, upgrade, the switch and forget stop it first. Before a finished voice is saved, the job takes `sosia.lock`, checks that this is still the same twin and that every taught piece is still there and allowed, or saves nothing.

**Essays.** Papers go in part by part, with their own checks: headings, citations and names at the start of a sentence must not throw out a good part. How many become usable is shown before training.

*Saved:* pairs and scores in `voice.db`, the voice under `voices/`, and the voice before it. *Could go wrong:* the wrong torch build, a full disk, the chat's local model holding the memory (15.4 GB at peak). We check first, say what is in the way, and never close another program. *Proof:* a fake trainer for kill, resume, full disk, and restore in the middle; one real run by hand with made-up writing, killed twice.

### Slice 4: Use the voice

*The owner can:* press "Use this voice", get drafts in it, switch it on in the chat, and see the plain text with one press. *Changes:* `src/voice/rewrite.ts` works paragraph by paragraph; links are taken out and put back by code, and a sentence with a link is rewritten alone.

**Programs** [H3, P1, P3]. A new permission `write`, off by default, given per program and for one side. The owner ticks which voices each side may use, and sees "this voice learned from all your mail" when it did. Writing itself gets no side in this epic: sorting years of mail by side is a job of its own, so the owner's tick is the wall, and I accept that. A program hands in its own draft; the rule on client names runs on what comes back.

The window's server owns `llama-server`. `sosia mcp --as NAME` finds the window through a small file, mode 0600, left out of backups and removed on closing; the server checks the program's token and permission again. Window closed: "not running". Training: "busy". The program then keeps its own draft; it never starts a second model.

To stop fishing for private sentences, a program gets the voice only after both checks exist, at most 30 times an hour (my guess), and a refusal says only "kept plain", never why. The owner sees which program asked, when, for which side, with which voice and how often. The text is not kept. A partner voice is never offered to a program.

*Proof:* nasty rewrites (new number, swapped name, lost "not", question turned into a statement, eight copied words) must all fail; without a kit, drafts are as today; no process is left after closing.

### Slice 5: Lessons

*The owner can:* see, read and remove fixes and picks, train again, and compare old and new. A pick already helps by showing habits and filling the count; it trains only from about 100 pairs (my guess, about 20 to 25 rounds), and the screen says so [V2, U3]. A fix counts from the first one; training again is suggested from 10 (my guess). In drafts, an edit becomes a lesson only by pressing "This is how I say it". A barely changed text is no fix. Each run starts from the untrained model. *Proof:* a fix on a test card never reaches the trainer.

### Slice 6: Apple, and stronger computers

*The owner can:* train on a Mac, or carry one encrypted file to their own stronger computer and bring the voice back. That needs no open port and no sign-in. Larger models are offered only if this computer can also run them. Then NVIDIA (6.4), then processor only with a time shown first. A kind of machine is offered only after a real run on one.

### Slice 7: The same cards for other questions

*The owner can:* go through "Did you write this?" and "Is this true?", always one card, yes or no. A yes to a fact goes through `src/record.ts`; Undo uses `takeBack`; Later never means no. It needs only 1b and 2, so it can move up if waiting writing holds back training.

## 4. What Could Go Wrong

**High: the voice changes a fact.** Rules catch names, numbers and a lost "not", not every change of meaning. Plain words on doubt, and honest words on screen.

**High: the voice repeats a private sentence** [H1]. Runs under 8 words pass. The names check stops an added name, the round limit stops learning by heart, and each new voice is measured for copying before "Use" is offered.

**High: a program poses as the owner** [P3]. A receptionist that sounds like the owner to strangers is the worst misuse. Off by default, one side, a limit and a log lower the chance; they do not undo the harm.

**High: a forgotten piece lives on.** Pairs, cards and fixes name their piece or voice, forgetting turns off each voice that learned from it, and old backups are named to the owner.

**High: 1a is late or loses an answer.** So it is small and carries its own release.

**Medium:** a 22 GB download; Python on a computer without it, [data not provided], which must be settled in vt-10 or slice 3 is not for every owner; kit licences, which `scripts/check-licences` does not read. **Low:** three card styles to keep working.

## 5. Dependencies and Constraints

**so-16 (forget)** is finished on a branch, not in `dev`. Slice 1 does not wait. Slice 2 should, since both change `src/writing.ts`. **Slice 3 must**: no trained voice ships before forgetting can turn it off. Slice 3 also makes deleting a chat reach pairs and test cards [U9].

**so-09 (intake)** is finished on a branch. Slice 2 can count what is there; "feed it from anywhere" waits for it.

**so-11 (trial)** closes as done: the owner found the result a good beginning. Its blind test becomes the running count, its tie rule changes, its other rules go to vt-07 and vt-14. **so-20 (own model)** closes as absorbed: forgetting goes to vt-13, checks to vt-14. Its forty questions are dropped, because a voice does not answer questions, and its wait on so-15 falls away.

Made-up people only in tests. What ships is MIT, ISC, BSD or Apache-2.0. After the download the trainer runs offline (`HF_HUB_OFFLINE=1`, `use_kernels=False`).

## 6. Open Questions

Work starts on the defaults.

1. **Does the hand get a "Neither" button?** Without it two wrong versions force a pick. *Default: yes, small, beside Later.*
2. **May a program also ask Sosia to look things up and write, or only hand in its own draft?** *Default: its own draft only.*
3. **May the public "Ask my twin" page use the trained voice?** *Default: no. It follows your written tone rules.*
4. **May Sosia offer training on NVIDIA cards?** It pulls NVIDIA's own packages, whose licence we have not checked. *Default: only on a computer with such a card, after that check, never anywhere else.*

## 7. Verification Strategy

```
VERIFICATION PLAN:
  Tools: Vitest, Playwright, a Python test of the trainer's contract, scripts/verify
         with a licence check for the kits
  Platforms: Linux + AMD; Chromium at desktop and phone width; a Mac in slice 6
  Automated: saving and coming back, what may train, test pieces kept apart, stop and
             resume, both rewrite checks, permissions, forgetting
  Manual: a real training per kind of machine; a real phone and trackpad; a screen
          reader; the owner's own cards
  Not verifying: that a voice "is" the owner, Windows, NVIDIA until a card is at hand
```

Each slice is followed once from Home to the end without a terminal; 1a's deck command is the one exception, and slice 3 ends it. Design review and visual check run on 1a in full; 1b to 4 follow the same drawings.

## 8. Scale Assessment

```
SCALE ASSESSMENT:
  Files affected: ~50 (estimate; about half new)
  Subsystems: writing store, voice store, server, window, trainer, model serving,
              neighbours and MCP, backup, forget, docs
  Migration required: yes (writing.db gets an upgrade path; twin.db is untouched)
  Cross-team coordination: no; two finished branches must merge first
  Unknowns: 5 (least writing that helps, picks that help, time on Mac and processor,
            memory for larger models, voice lost at smaller sizes)
  RECOMMENDATION: Needs structured outline for slices 2 to 5; 1a goes to stories now
  RATIONALE: slices 2 to 5 share one store and one trainer contract. Slice 6 is
             planned again when slice 3 has real numbers.
```

SCOPE_CLASS: single-epic

### Stories, in order

Each is one pull request with its tests and docs. vt-03 is built together with vt-01, and vt-02 is done with this plan. `S` is `src/`, `W` is `web/src/`. Routes always touch `S app/server.ts` too.

| Id | Slice | Title | Depends on | Done when | Main files |
|---|---|---|---|---|---|
| vt-01 | 1a | Words and the card store | none | An answer, undo and change each add a row and survive a kill | S voice/store.ts, .pHive/CONTEXT.md |
| vt-02 | 1a | Invented messages, written by two voices | none | A deck file holds plain drafts and two versions, none failing either check, and no owner text as input to the messages | training/voice.py |
| vt-03 | 1a | Deck command and card routes | vt-01, vt-02 | A deck is read once and its file deleted; no reply names a voice before the round ends | S voice/cards.ts, S cli.ts |
| vt-04 | 1a | The hand of cards | vt-03 | Five cards by mouse, keys and touch, with later, undo, change, fix and return | W screens/HowYouSound.tsx, W parts/Deck.tsx, .pHive/brand/motion.yaml |
| vt-05 | 1a | In the owner's window | vt-04 | Backup taken, release installed, deck there, screen seen in the copy the owner opens | package.json, README.md |
| vt-06 | 1b | Two other ways, Mix it up, Home card, end of round | vt-05 | Each style gives the same rows for the same picks; style changes only between rounds | W parts/Deck.tsx, W screens/Settings.tsx, W screens/Home.tsx |
| vt-07 | 2 | Say what is yours, by piece and by years | so-16 | A yes never moves a held piece; an old store upgrades safely | S writing.ts, S cli.ts |
| vt-08 | 2 | Speech and other sources | vt-07, so-09 | Own turns come in; other speakers and held recordings never | S writing.ts, S index-recordings.ts |
| vt-09 | 2 | The recipe screen | vt-05, vt-07 | Counts match a hand count, and thin recipes say so | S voice/recipe.ts, W screens/HowYouSound.tsx |
| vt-10 | 3 | The two kits | vt-05 | Size shown before yes; a broken download goes on; licences checked; Python question settled | S voice/kit.ts, scripts/check-licences |
| vt-11 | 3 | Trainer contract, resume, essays | vt-07 | Killed twice, it ends near an unbroken run; no pairs on disk | training/voice.py, S voice/store.ts |
| vt-12 | 3 | The job | vt-10, vt-11 | Stop, close, restore and forget in the middle leave no wrong voice | S voice/job.ts, S lock.ts, S backup.ts |
| vt-13 | 3 | Forgetting reaches voices | vt-12, so-16 | A planted marker is gone from every file, and the voice is off | S forget.ts, S voice/store.ts, S app/chats.ts |
| vt-14 | 3 | Serve a voice, with both checks | vt-10, vt-11 | Every nasty rewrite fails; no process left after closing | S voice/serve.ts, S voice/rewrite.ts |
| vt-15 | 3 | Train screen, new cards, running count | vt-06, vt-09, vt-12, vt-13, vt-14 | An owner trains, stops, goes on, judges and removes a voice with no terminal | S voice/judge.ts, W screens/HowYouSound.tsx |
| vt-16 | 4 | The voice in drafts and chat | vt-15 | Links stay on their sentences; plain text one press away | S model/chat.ts, W screens/Chat.tsx, W parts/DraftCheck.tsx |
| vt-17 | 4 | Programs may ask for the voice | vt-16 | Off by default, one side, limited, logged, "busy" and "not running" said plainly | S neighbours.ts, S mcp.ts, W screens/Neighbours.tsx |
| vt-18 | 5 | Fixes teach, train again | vt-15 | Fixes can be read and removed; test fixes never reach the trainer | S voice/lessons.ts, training/voice.py |
| vt-19 | 5 | Training on picks | vt-18 | Offered from about 100 pairs; a tie keeps the voice in use | training/voice.py, S voice/lessons.ts |
| vt-20 | 6 | Train on a Mac | vt-15 | A real Mac makes a voice that serves here | training/voice_mlx.py, S voice/kit.ts |
| vt-21 | 6 | Carry training to a stronger computer | vt-15 | Encrypted file out, voice back, made-up writing only | S voice/carry.ts, S cli.ts |
| vt-22 | 6 | NVIDIA, then processor only | vt-15, question 4 | Offered only after a real run on such a machine | S voice/kit.ts, training/voice.py |
| vt-23 | 7 | "Did you write this?" and "Is this true?" | vt-06, vt-07 | A throw and today's button leave the same record | S voice/cards.ts, S record.ts, W screens/Waiting.tsx |
