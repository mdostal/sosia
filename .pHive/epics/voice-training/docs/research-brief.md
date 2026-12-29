# Research brief: voice-training

Phase A, 2026-12-29. Requirement: [requirement.md](requirement.md). Code read at `fdc4545` (5 commits ahead of `origin/dev`). Web pages, release lists and package indexes read the same day. "Computed" and "inferred" mark what no source says. Nothing was run on a model.

## 1. Summary

The writing store, the model client, child-process handling and a working trainer exist. Four things do not: a job that outlives a request, any screen for the writing, a step that rewrites a draft, and a door through which another program can ask for writing. Two finished-looking branches that are not in `dev` (forget, intake) change the same store.

Outside: the trial's stack (torch, transformers, peft) has builds for AMD, NVIDIA, Apple and processor. Apple's own route is MLX. One file format, a GGUF add-on in `llama-server`, serves on all of them. The published evidence says a few corrected texts teach more than hundreds of swipes.

## 2. Key files and surfaces

### Writing store
- `src/writing.ts:21` kinds: `email, poem, post, chat, document`. No kind for speech or for chats with other assistants.
- `src/writing.ts:44` states `own, ask, held, left out`. `:100-118` the rules: anything dated from 2022-11-30, or without a date, is `ask`. Only Sosia's own chat is exempt (`:103,113`).
- `src/writing.ts:131-137` columns include `source, external_id, kind, written_at, state, reason, owner_said, held_back, fingerprint`. So **year, kind and source can be filtered today**. There is no column for side, thread or "use for training"; the thread is only used to compute `held_back`.
- `src/writing.ts:121` `isHeldBack`: 26 of 256 threads, about 10%, always the same ones.
- `src/writing.ts:207-211` `ownerSays` works on a whole kind or reason, never on one piece or a range of years. It moves `ask` **and `held`** pieces. `say own --kind email` would therefore also release mail held as "may hold a secret".
- `src/writing.ts:142-147` opens a file without checking its `user_version`; there is no upgrade path for `writing.db` yet.
- `src/writing.ts:74-80` replaces addresses, long numbers and greeting names by `[link]`, `[email]`, `[number]`, `[name]`. These marks are in the training text.
- Command line only: `sosia writing add | status | say` (`src/cli.ts:27-29,41-60`). The server has no writing route (`src/app/server.ts:1101-1140`). The window only prints the command (`web/src/screens/Home.tsx:200`).

### Recordings: the owner's own turns
- `src/index-recordings.ts:71-88` writes every turn to `passages` with `own` 1 or 0, also for held recordings; the hold is a row in `held_recordings`.
- The filter to copy is `src/connections.ts:164-165`: `p.own = 1 AND p.recording_id NOT IN (SELECT recording_id FROM held_recordings)`.
- Speaker names must match exactly (`src/recordings.ts:30`). No code puts turns in `writing.db`.

### Calling a model
- `src/model/config.ts:22` providers: `ollama, anthropic, openai, google, address, heimdall, claude`. One model at a time, in `model.json`. `address` is any OpenAI-format address; http is allowed on this computer only (`:73-85`).
- `src/model/engine.ts:19` picks the engine; `:21` the owner's `claude` command answers the owner only, never a neighbour.
- `src/model/client.ts:172` `modelClient()` is the plain text-in, text-out client; the tone check uses it (`src/app/server.ts:992`). `src/model/chat.ts:169` `ask()` is the chat with tools; `:133` `checkClaims` checks links after the answer.
- `src/model/on-this-computer.ts` looks for Ollama and Heimdall on this computer.

### Drafts
- A draft is a chat with `draft: true` (`src/app/server.ts:704`, `src/model/chat.ts:119`). `POST /api/drafts/check` (`src/app/server.ts:968`) checks it and never changes it.
- `src/draft/claims.ts:69` `checkDraftClaims` compares sentences with **linked records**. It does not compare a rewrite with its draft. That check exists only in Python (`training/voice.py:69-74`, `added()`).
- `src/draft/tone.ts:160` `checkTone`: at most three remarks.

### Server, token, long work
- Listens on 127.0.0.1, a random port each start (`src/app/server.ts:1194`). Every `/api` route needs `Authorization: Bearer <key>` (`src/app/guard.ts:58`), and writes need the window's `Origin` (`:37-48`).
- **No job runner.** The nearest thing is the chat's NDJSON stream, which stops when the window closes (`src/app/server.ts:678-682`). `/api/status` reports only who holds `sosia.lock` (`:1084`).
- Child processes, the pattern to follow: `src/model/claude-here.ts:50` small environment, `:118-121` killed when Sosia exits, `:123-141` own process group, SIGTERM, then SIGKILL after 0.5 s.
- The server stops with its desktop shell within about a second (`src/app/parent.ts:7,37`). ap-08 demands that no Sosia process is left when the window closes.
- `src/lock.ts:10` lock kinds: `import, restore, upgrade, switch, backup, record`. None for training. The lock blocks other writers of the twin.
- In demo mode every route works on the demo folder (`src/app/server.ts:1062`).

### Settings, Waiting, sides, neighbours
- "Settings" are separate files: `model.json`, `neighbours.db`, and `choices.db`, which holds sides and who may see a piece, by link (`src/choices.ts:41-60`). There is no general table for preferences such as the card style.
- `web/src/screens/Waiting.tsx` shows facts and suggestions from `twin.db`. Writing in state `ask` is not shown anywhere.
- Sides cover sources of `twin.db` (`src/sides.ts:21-32`) and links to facts, evidence and recordings (`:37`). Writing has no side.
- Neighbours may `find, open, prove, status, words, suggest` (`src/neighbours.ts:21`). None of these writes text. `src/mcp.ts` has no such tool.

### Backup and forget
- `src/backup.ts:57` everything in the folder goes in unless named in `LEFT_OUT` (`:31`, `:53-54`). Each file is read whole and stored as one blob (`:172`, `:213-233`). SQLite's limit is 1,000,000,000 bytes for a blob ([limits](https://sqlite.org/limits.html)); Node 24.18.1 here reports the same `MAX_LENGTH` and refused one byte more. **A base model of several GB inside `SOSIA_HOME` would break the backup.** The window takes a restore of at most 8 GiB (`src/app/server.ts:892`).
- An add-on is small: rank 16 on all seven module types of Qwen3-4B is about 33 million numbers, 66 MB at 16 bits, 132 MB at 32 (computed).
- `dropWriting` removes a deleted chat's words (`src/writing.ts:174`). Forgetting a source is on a branch, see section 3.

### Trainer (`training/voice.py`)
- Five commands; `prepare` appends and skips pieces already done, so it resumes (`:96-109`). `train` does not: it keeps only the best round (`:151-153`), and starts again if stopped.
- Fixed to `cuda` (`:46,61,130`), one model and revision (`:17-18`), one kind per run (`:36`), pieces of 12 to 350 words (`:37`). Works offline (`:15`).
- Writes `pairs-<kind>.jsonl` with the owner's words, `drafts-*.json` and `blind-*.html` in plain files (`:97,170,179`).
- `added()` looks for digits, addresses and capitalised words not at a sentence start (`:72-73`). It misses added claims, lowercase names, names at a sentence start and the marks `[name]`, `[link]`.

### Card design (`.pHive/design/voice-cards/brief.md`)
- One saved record per answer: `card, message, question, shown, answer, kept, words, test, round, at, changed`. `test`, and which model wrote a version, stay on the server until the round ends.
- v3 asks "which is me" and gives a pair. v1 asks "sounds like me" and gives one yes or no. v2 gives a pair.

## 3. Board overlap

| Story | Status | Overlap |
|---|---|---|
| so-11 personal model trial | pending | The trial itself (PANT-3781). Its rule "a tie drops the model" and "one kind per run" are still written there |
| so-20 the owner's own model | pending, "to be planned again" | Same feature. Holds "when a piece is forgotten, the model is off until trained again". Depends on so-15 (the switch), which this epic does not need |
| so-16 forget by link | pending on this branch, **done on `origin/pant-3786-forget-by-link`**, not in `origin/dev` | Adds `forgotten` prints, `listWriting()` and links `sosia:writing/<id>` to `src/writing.ts`. Leaves switching off a trained model to so-20. It rewrites SQLite files and `files/`; training pairs in `.jsonl` are not covered |
| so-09 intake | pending on this branch, **done on `origin/pant-3779-intake`**, not in `origin/dev` | Adds folders, `.eml` mail into `writing.db` as source `intake-mail`. Covers "feed it from anywhere" for mail |
| ap-18 chats kept | done | The owner's typed words already go to `writing.db` |
| ap-12 drafts and tone | done | Where the voice would be used |
| so-10 held-back check | in review | Its voice score is a stand-in that so-11 may replace (`docs/ARCHITECTURE.md:364`) |
| so-05 review by talking | pending | Also turns a waiting list into short rounds; the card deck is meant for "Did you write this?" and "Is this true?" too |
| ap-08, ap-19, ap-20 downloads and updates | pending | How a separate add-on is installed and updated is not in any of them |
| ap-31 ask my twin | pending | Wants "the owner's voice" on a public website |
| so-21, so-22 Cardea, Suada | so-22 done in open PR 67 | Neither asks Sosia to write |

Not planned anywhere: the training job, the kit's installer, a voices list, the writing screen, the card screen, training on another computer, the owner's side of chats with other assistants, a "write" permission.

## 4. Training outside: what exists

### By computer

| Computer | Tool | Licence | Facts |
|---|---|---|---|
| AMD, Linux | torch 2.16 + ROCm, transformers, peft | mixed permissive; Apache-2.0; Apache-2.0 | Proven here. The ROCm wheel alone is 1.6 GB ([rocm10.2 index](https://download.pytorch.org/whl/rocm10.2/torch/)) |
| AMD, other | [Unsloth](https://unsloth.ai/docs/basics/amd.md) core | Apache-2.0; its Studio and Desktop AGPL-3.0 ([repo](https://github.com/unslothai/unsloth)) | Radeon RX 5000 to 9000 on Windows, WSL and Linux, with exceptions; 4-bit through bitsandbytes |
| NVIDIA | the same torch code | as above | The normal Linux wheel is 547 MB and also pulls about eight `nvidia-*` / CUDA packages ([PyPI](https://pypi.org/project/torch/)). Their licence was not checked |
| Apple | [mlx-lm](https://github.com/ml-explore/mlx-lm) 0.32.2 with [mlx](https://github.com/ml-explore/mlx) | MIT | No torch needed for training. `--resume-adapter-file`, `--mask-prompt`, `--grad-checkpoint` ([LORA.md](https://raw.githubusercontent.com/ml-explore/mlx-lm/main/mlx_lm/LORA.md)). That page names Qwen2, not Qwen3; the package has a `qwen3` model |
| Apple | torch on macOS, 125 MB wheel | as above | Whether `voice.py`'s method runs well on Apple's graphics through torch: not found, not tried |
| Processor only | torch CPU wheel, 223 MB | as above | Time for a 4B model: **not found**. A [Mistral 7B report](https://kaitchup.substack.com/p/fine-tune-llms-on-your-cpu-with-qlora?open=false) says a recent, strong processor is needed |

Speed on Apple, from the makers of mlx-lm-lora: Qwen3-8B 4-bit about 4.1 steps a second, 6 to 10 GB, batch 1; machine not named ([PyPI](https://pypi.org/project/mlx-lm-lora/)). Independent numbers for Qwen3-4B or 8B: not found.

### One tool for most of them?
- **torch + peft:** one code path for AMD, NVIDIA and processor; Apple untried. Large.
- **Unsloth:** claims Windows, Linux, WSL and macOS, NVIDIA, AMD, Intel and processors. Its changelog has MLX training and "Mac LoRA exports to PEFT or GGUF" since 2026-10-01 ([changelog](https://unsloth.ai/docs/new/changelog)). Preference training on Mac through it: not found.
- **QVAC Fabric**, a fork of llama.cpp, MIT ([repo](https://github.com/tetherto/qvac-fabric-llm.cpp)): `llama-finetune-lora` in C++, no Python. Processor, Vulkan, Metal, CUDA; Qwen3, Qwen3.5, Gemma 3 and 4; loss on the answer only; resumes from checkpoints; writes a GGUF add-on directly ([training README](https://raw.githubusercontent.com/tetherto/qvac-fabric-llm.cpp/master/examples/training/README.md)).
  - Its makers' times for Qwen3-1.7B, 8 rounds: RTX 4090 45 min, RX 7900 XTX 1.7 h, Apple M3 Pro 5.3 h; judged near the usual tools, winning 45 to 48% ([article](https://huggingface.co/blog/qvac/fabric-llm-finetune)). A 4B model and memory use: not found.
  - Same README: "technically functional ... very much WIP". No preference training found. **The trainer is not in the release files** checked (b9257, Linux Vulkan and macOS); it has to be built.
- **llama.cpp itself** trains whole small models only, also marked WIP; it has no add-on trainer ([README](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/examples/training/README.md)).

### Base models
Qwen3 4B, 8B and 14B are Apache-2.0 by their model cards: 8.1, 16.4 and 29.6 GB as published ([4B](https://huggingface.co/Qwen/Qwen3-4B), [8B](https://huggingface.co/Qwen/Qwen3-8B), [14B](https://huggingface.co/Qwen/Qwen3-14B)). For use, not training, [Qwen3-4B-GGUF](https://huggingface.co/Qwen/Qwen3-4B-GGUF) is 2.5 GB (Q4_K_M) to 4.3 GB (Q8). Peak memory for training 8B or 14B: not found.

## 5. Serving outside

| Way | Licence | Add-ons | Size and catch |
|---|---|---|---|
| [llama-server](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/tools/server/README.md) | MIT | Several `--lora` files at once. Each request may say which and how strongly (`lora: [{id, scale}]`); one not named counts as 0. Requests with different add-ons are not batched together | 18 MB macOS, 25 MB Linux processor, 33 MB Linux Vulkan ([release b13805](https://github.com/ggml-org/llama.cpp/releases/tag/b13805)). 127.0.0.1 by default, `--api-key-file`. OpenAI format, so it fits provider `address` |
| [Ollama](https://github.com/ollama/ollama) | MIT | `ADAPTER` is still in [its parser](https://raw.githubusercontent.com/ollama/ollama/main/parser/parser.go) but **no longer in its docs** ([Modelfile](https://docs.ollama.com/modelfile.md), [import](https://docs.ollama.com/import.md)). Which models it works for: not found. Reload per add-on | Already a provider here. Linux download 1.8 GB |
| [mlx_lm.server](https://raw.githubusercontent.com/ml-explore/mlx-lm/main/mlx_lm/SERVER.md) | MIT | `adapters` path in each request | "Not recommended for production"; answers stop at 512 tokens by default |
| transformers + peft (the trial) | Apache-2.0 | Can switch the add-on off (`voice.py:167`) | Needs the whole training kit running |

From training to serving:
- peft to GGUF: `convert_lora_to_gguf.py` in llama.cpp; it needs torch and transformers ([script](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/convert_lora_to_gguf.py)).
- MLX to GGUF: `mlx_lm` exports only whole Mistral, Mixtral and Llama models. Its add-on matrices are stored turned round compared with peft ([lora.py](https://raw.githubusercontent.com/ml-explore/mlx-lm/main/mlx_lm/tuner/lora.py)). Unsloth says it exports them; a small converter of our own was not found ready-made.
- An add-on works only with the exact model it was trained on. How much a voice changes when trained at 16 bits and used at 4: not found.

## 6. Learning from choices

| Method | Needs | Tools |
|---|---|---|
| DPO | pairs: this one, not that one | [TRL](https://github.com/huggingface/trl) (Apache-2.0), mlx-lm-lora (Apache-2.0) |
| ORPO | pairs; no second copy of the model | mlx-lm-lora; TRL not checked |
| KTO | single yes or no | TRL; [mlx-tune](https://pypi.org/project/mlx-tune/) (Apache-2.0) lists it; not in mlx-lm-lora |

How few examples:
- [DITTO](https://arxiv.org/abs/2406.00888) (ICLR 2025): fewer than 10 texts written or corrected by the person; beats plain training and examples in the prompt by 19 points on average. **Section 5.3: 4 such texts beat 500 choices between the untrained model's versions; from an already tuned model more than 500 choices were still needed to match.** One person, 20 comparisons, so a hint and not proof. 15 minutes against 2 for plain training on 7 texts, on a large data-centre card.
- [FaST](https://arxiv.org/abs/2508.04698): fewer than 100 choices per person. DPO scored 0.43 over the untrained model, plain training 0.34, many examples in the prompt 0.33. Its own method held up with 16 choices. The people were partly made up and judged by GPT-4o.
- [A small-model study](https://arxiv.org/abs/2603.20100) (GPT-2 size, 65 to 325 pairs): choice training after plain training gave only small gains.
- [KTO in TRL](https://huggingface.co/docs/trl/main/en/kto_trainer): at least 4 examples in a step, 16 to 128 effectively; very low learning rates even for small sets. No minimum number is stated.
- A tested number of swipes for one person's writing style with a 4B model: **not found**.

At five cards a round, 100 choices are 20 rounds and 500 are 100 rounds, before test cards are taken out.

## 7. Constraints

- Licences: what ships may be MIT, ISC, BSD or Apache-2.0 (`docs/going-public.md`). `scripts/check-licences` reads only `package-lock.json`, so **a Python kit is not checked by anything**.
- Nothing leaves the owner's machines; made-up people only in tests; no test may open a real twin.
- Writing goes to its own `writing.db`; `twin.db` is not touched by training.
- Test cards and their "Fix it" words never train.
- `HF_HUB_OFFLINE=1` and `use_kernels=False` must stay after the first download.
- The card UI is fixed by its brief; new motion entries are not in `motion.yaml` yet.

## 8. Risks

| Severity | Risk | Evidence |
|---|---|---|
| high | A forgotten piece lives on in `pairs-*.jsonl`, saved drafts, card texts, a trained add-on and outside backups | `voice.py:97,170`; the forget branch says so for models and outside backups |
| high | Model files inside `SOSIA_HOME` break backups | section 2 |
| high | The rewrite drops or changes `sosia:` links, so good sentences lose their proof. The pairs never held a link (inferred) | `voice.py:31`, `src/draft/claims.ts:69` |
| high | The fact check on a rewrite is too weak for "a claim that is not in the draft fails" | `voice.py:69-74` |
| medium | A voice that writes `[name]` or `[link]` into a real draft (inferred) | `src/writing.ts:74-80` |
| medium | Closing the window kills a long run, and `train` cannot resume | `src/app/parent.ts:7,37`, `voice.py:112-154` |
| medium | Training (15.4 GB at peak) and the owner's local chat model want the same graphics memory | requirement; not measured together |
| medium | Few pieces: rounds after the first got worse with 1,500 pairs. The least number that helps is unknown for this method | requirement |
| medium | Choosing years cuts the 10% kept back too, so scores of two voices are not on the same pieces | `src/writing.ts:121`, `voice.py:116` |
| medium | Conflicts with the forget and intake branches in `src/writing.ts`, `src/backup.ts`, `src/lock.ts`, `src/cli.ts` | section 3 |
| medium | The wrong torch build is installed for the card | requirement |
| low | ap-08 is not built, so the kit's installer has no app to sit in yet | board |

## 9. inconsistency_risk_signals

- **Unresolved tension | requirement 4 and `voice-cards/brief.md`:** the brief recommends v1 and calls v2 the weakest; the owner chose v3. The brief still asks which one.
- **Hidden assumption | requirement 4:** three card styles and "Mix it up" give two kinds of data, pairs and single yes or no. One training method does not take both without converting.
- **Unresolved tension | brief:** v3 has no "neither"; the brief itself warns the model would learn from a choice nobody meant.
- **Posture mismatch | requirement 1 and `docs/ARCHITECTURE.md:236`, so-11, so-20:** those drop the model on a tie. The requirement makes it a lasting feature.
- **Convention violation | requirement 2 and `docs/ARCHITECTURE.md:235`:** "one kind at a time, a kind that bends the voice stays a separate add-on" against free mixing of years and kinds.
- **Hidden assumption | requirement 3 and `src/writing.ts:116`:** content that "keeps coming out" and chats with assistants are all dated after 2022, so all of it waits as `ask`; and "yes" can only be given for a whole kind or reason.
- **Unresolved tension | requirement 3 and `docs/ARCHITECTURE.md:225`:** transcripts are to be fed in, while speech and writing must stay apart. No kind for speech exists.
- **Vocabulary | `docs/ARCHITECTURE.md:237` "never leave the machine" and requirement 7:** a second computer of the owner's own is allowed. The model setting demands https for it (`src/model/config.ts:83`); no way to send a training set exists.
- **Unresolved tension | "a trained voice is never published" and ap-31:** the public page is to answer in the owner's voice. Whether that may use the trained voice is not said.
- **Hidden assumption | requirement 8:** "programs that ask Sosia to write" has no permission, tool or rule on what they may see.
- **Vocabulary:** "personal model" (CONTEXT, ARCHITECTURE), "own model" (so-20), "voice model", "trained voice", "add-on". In ap-04 "own model" means whatever model the owner uses. "Held back" (test pieces) and "held" (private) differ by one word.
- **Hidden assumption | trial result:** the blind test compared the trained 4B with the same 4B shown samples (`voice.py:167`); `docs/ARCHITECTURE.md:236` says a large model. That comparison has not been made.
- **Convention | `src/app/chats.ts:14` and `src/choices.ts:10`:** `chats.db` and `choices.db` share the id `0x534f5343`, though each should have its own. A new store needs a free one.

## 10. Options for the four open points

Options, not decisions. "Default" is the writer's synthesis.

| Open point | Options | Default, and why |
|---|---|---|
| **Which tool, which order** | A: torch + peft for AMD, NVIDIA and processor, MLX for Apple. B: Unsloth core for all. C: QVAC Fabric for all | **A.** AMD first (proven), then Apple through mlx-lm, then NVIDIA (same code, no card tried), processor last with a time estimate and a smaller model. Keep one plain contract (pairs in, progress lines, add-on out) so C can replace it once it has release files. Try C once on 4B: it would remove most of the 10 GB |
| **How the server runs it** | A: child of the server, dies with it, resumes. B: a separate service that outlives the window. C: only from the command line | **A**, as `claude-here.ts` does. Save after every batch or step, keep the state in a file, show it through a status route, offer "go on". Serve with `llama-server` as a second child, started on first use. B breaks ap-08's rule that nothing is left running |
| **One add-on per voice, or a switch** | A: one add-on per voice, chosen per request. B: one add-on with a label for each kind in the prompt. C: one merged model per voice | **A.** `llama-server` switches per request, a voice can be removed alone, and it fits "a kind that bends the voice stays separate". C costs 2.5 GB or more for each voice |
| **How swipes are used** | A: only "Fix it" texts become lessons, swipes filter and measure. B: DPO on pairs from the start. C: KTO on everything | **A first**, following DITTO. Keep every answer in full so B stays possible. Offer B from about 100 teaching pairs and keep it only if it wins on test cards. The 100 is a guess from FaST, not a proven number |

## 11. Open questions

1. Do the forget and intake branches merge before this epic? Both change what it builds on. No pull request was found for either by branch name.
2. Does this epic replace so-11 and so-20, and does the tie rule still hold?
3. May the public twin (ap-31) use the trained voice?
4. May a program that asks for writing send its own draft only, or also have Sosia look things up?
5. Not found, to be measured here: training time on a processor and on a Mac for 4B; memory for 8B and 14B; the effect of 4-bit use; the least number of pieces.

## Validation note

- Checked: torch, transformers, peft, TRL, Unsloth, mlx-lm, mlx-lm-lora, llama.cpp, QVAC Fabric, Ollama, Qwen3.
- Source: web, because these change monthly. context7 was not used. Licences and sizes come from the GitHub, PyPI and Hugging Face indexes; release contents of two QVAC files were listed.
- Confidence: high for code, licences, sizes and server options; medium for Unsloth and QVAC, which rest on their makers' word; low for how few choices are enough.
