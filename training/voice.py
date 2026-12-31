"""Trial of a small voice model: rewrites a plain draft the way the owner writes.

Everything stays on this computer. No command prints the owner's words: only counts and scores.

  voice.py prepare --writing <writing.db> --out <folder>   a plain version of each piece, made by the untrained model
  voice.py train   --out <folder>                          trains the add-on on plain -> the owner's own words
  voice.py drafts  --out <folder>                          20 kept-back drafts: trained model against the same model shown samples
  voice.py cards   --out <folder> --voices a,b             a deck of invented messages, each written by two voices
  voice.py gguf    --out <folder> --name <voice> --converter <llama.cpp checkout>   the add-on as one file for llama-server
"""
import argparse, contextlib, ctypes, hashlib, json, math, os, random, re, sqlite3, stat, subprocess, sys, tempfile, time
from collections import Counter
from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
MODEL = "Qwen/Qwen3-4B"
REVISION = "1cfa9a7208912126459214e8b04321603b3df60c"
# llama.cpp's own converter, at the version of the llama-server Sosia packs. The two scripts are pinned one by one. They import two folders of
# the same checkout, so those are pinned as well: `packages` is the sum of what this prints there, 160 files at this tag:
#   find conversion gguf-py/gguf -name '*.py' | LC_ALL=C sort | xargs sha256sum
CONVERTER = {"tag": "b13869", "files": {
    "convert_lora_to_gguf.py": "135423d451e0adcd1c87ec0ce7f02dcb8d1a2d089b06907f68696a6381773f80",
    "convert_hf_to_gguf.py": "c687330c495475a0ba169ed94169fe232adef20f44997a483b70ab9f0cc8d9bb",
}, "packages": "395f010d40149d4153dc6168ecd40896e75e475985b88edbbde262c9a1a180f0"}
NEEDS = ("torch", "transformers", "safetensors", "huggingface_hub", "numpy", "yaml", "tqdm")  # what the converter imports besides its own files
PLAIN = ("Rewrite the message in plain, formal, neutral English, as if a stranger had written it for the sender. Change the wording and the sentence "
         "order wherever you can. Remove slang, jokes, habits and exclamation marks. Keep every name, number, date, link, request, question and opinion. "
         "Keep the greeting name and the signature name. Add nothing. Do not answer the message.\n\nMessage:\n")
# Made-up examples: a small model copies the message unless it is shown what plain means.
SHOWN = [
    ("yo Dana, so the boiler man never turned up AGAIN lol. can u ring them before 4? im stuck in meetings til then. cheers, P",
     "Hello Dana,\n\nThe boiler engineer has once more failed to arrive. I am in meetings until 4. Could you please call the company before then?\n\nThank you,\nP"),
    ("Thanks for this! I'd lean towards the second option, mostly because it's cheaper and we can always change our minds later. Thoughts?",
     "Thank you for sending this. My preference is the second option. The main reason is its lower cost, and the decision can be changed at a later time. What is your opinion?"),
    ("Hey Omar - quick one. Did the 12 chairs land? If not I'll go bug Priya about it tomorrow. Also the hall was gorgeous, nice work!! - Jo",
     "Hello Omar,\n\nI have a short question. Have the 12 chairs been delivered? If they have not, I will ask Priya about them tomorrow. In addition, the hall looked very beautiful. You did good work.\n\nRegards,\nJo"),
]
VOICE = "Rewrite this draft in my voice. Keep every fact, name and number, and add none.\n\nDraft:\n"


def parts(text: str, most=300):
    """A long paper as runs of whole paragraphs, so that one example fits the model."""
    if len(text.split()) <= 350: return [text]
    found, now = [], []
    for block in (x.strip() for x in re.split(r"\n\s*\n|\n", text) if x.strip()):
        if now and len(" ".join([*now, block]).split()) > most: found.append("\n\n".join(now)); now = []
        now.append(block)
    return found + (["\n\n".join(now)] if now else [])


WRITING_APPLICATION_ID = 0x534F5357  # "SOSW"
WRITING_FORMAT = 2


def pieces(db: str, kinds: str):
    """Only pieces that are the owner's own. Waiting, held and left-out writing is never read."""
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        app_id = con.execute("PRAGMA application_id").fetchone()[0]
        version = con.execute("PRAGMA user_version").fetchone()[0]
        if app_id == WRITING_APPLICATION_ID and version < WRITING_FORMAT:
            raise SystemExit("This writing store is from an earlier version of Sosia. Open Sosia or run `sosia writing status` first so held interviews are checked.")
        rows = con.execute(f"SELECT id, text, held_back, written_at, kind FROM pieces WHERE state = 'own' AND kind IN ({','.join('?' * len(kinds.split(',')))}) ORDER BY id", kinds.split(",")).fetchall()
    finally:
        con.close()
    return [{"id": f"{i}#{n}" if n else i, "own": part, "kept_back": bool(h), "year": int(at[:4]) if at else None, "kind": k}
            for i, t, h, at, k in rows for n, part in enumerate(parts(t)) if 12 <= len(part.split()) <= 350]


def load(adapter=None):
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(MODEL, revision=REVISION, padding_side="left")
    model = AutoModelForCausalLM.from_pretrained(MODEL, revision=REVISION, dtype=torch.bfloat16, attn_implementation="sdpa", use_kernels=False).to("cuda")
    model.set_use_kernels(False)  # no code from the internet: only what is installed here
    if adapter:
        from peft import PeftModel
        model = PeftModel.from_pretrained(model, adapter)
    return tok, model


def prompt(tok, text, shown=()):
    turns = [t for ask, answer in shown for t in ({"role": "user", "content": ask}, {"role": "assistant", "content": answer})]
    return tok.apply_chat_template([*turns, {"role": "user", "content": text}], tokenize=False, add_generation_prompt=True, enable_thinking=False)


def write(tok, model, texts, sample=False, room=1.6, shown=()):
    import torch
    batch = tok([prompt(tok, t, shown) for t in texts], return_tensors="pt", padding=True, add_special_tokens=False).to("cuda")
    longest = max(len(tok(t).input_ids) for t in texts)
    how = {"do_sample": True, "temperature": 0.7, "top_p": 0.9} if sample else {"do_sample": False, "temperature": None, "top_p": None, "top_k": None}
    with torch.inference_mode():
        out = model.generate(**batch, max_new_tokens=min(700, int(longest * room) + 40), pad_token_id=tok.pad_token_id, **how)
    return [t.strip() for t in tok.batch_decode(out[:, batch.input_ids.shape[1]:], skip_special_tokens=True)]


def added(draft: str, text: str):
    """Numbers, addresses and names in the text that the draft does not have."""
    has = draft.lower()
    found = set(re.findall(r"\d[\d.,:/-]*\d|\d|https?://\S+|\S+@\S+", text))
    found |= set(re.findall(r"(?<![.!?\n] )(?<!^)\b[A-Z][a-z]{2,}\b", text, re.M))
    return sorted(w for w in found if w.lower() not in has)


def alike(a: str, b: str):
    """Share of the owner's three-word runs that the plain version repeats. A copy teaches nothing."""
    runs = lambda t: {tuple(w[i: i + 3]) for w in [re.findall(r"[\w']+", t.lower())] for i in range(len(w) - 2)}
    own = runs(a); return len(own & runs(b)) / max(1, len(own))


def judge_pair(own: str, plain: str):
    """Why a pair may not be used, or an empty text."""
    ratio = len(plain.split()) / max(1, len(own.split()))
    if not 0.4 <= ratio <= 2.2: return "length"
    if added(own, plain): return "plain adds a fact"
    if added(plain, own): return "plain lost a fact"
    return "too alike" if alike(own, plain) > 0.5 else ""


def chosen(a):
    """The usable pairs of this voice. The state is read again, so a piece that was taken back is not used."""
    now = {p["id"]: p for p in pieces(a.writing, a.kind)}; out = Path(a.out)
    rows = [{**r, **now[r["id"]]} for k in a.kind.split(",") for r in lines(out / f"pairs-{k}.jsonl") if r["ok"] and r["id"] in now and now[r["id"]]["own"] == r["own"]]
    return [r for r in rows if (r["year"] is None and a.undated) or (r["year"] is not None and a.since <= r["year"] <= a.until)]


def lines(path: Path):
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def prepare(a):
    out = Path(a.out); file = out / f"pairs-{a.kind}.jsonl"
    done = {r["id"] for r in lines(file)}
    todo = sorted((p for p in pieces(a.writing, a.kind) if p["id"] not in done), key=lambda p: len(p["own"]))[: a.limit]
    print(f"{len(done)} done, {len(todo)} to do", flush=True)
    tok, model = load(); start = time.time(); count = Counter()
    with file.open("a") as f:
        for at in range(0, len(todo), a.batch):
            part = todo[at: at + a.batch]
            for piece, plain in zip(part, write(tok, model, [PLAIN + p["own"] for p in part], shown=[(PLAIN + ask, answer) for ask, answer in SHOWN])):
                why = judge_pair(piece["own"], plain); count[why or "usable"] += 1
                f.write(json.dumps({**piece, "plain": plain, "ok": not why, "why": why}) + "\n")
            f.flush()
            print(f"{at + len(part)}/{len(todo)} {dict(count)} {time.time() - start:.0f}s", flush=True)


def train(a):
    import torch
    from peft import LoraConfig, get_peft_model
    out = Path(a.out); rows = chosen(a)
    teach = [r for r in rows if not r["kept_back"]]; judge = [r for r in rows if r["kept_back"]]
    tok, model = load(); tok.padding_side = "right"
    model.config.use_cache = False
    model.gradient_checkpointing_enable(); model.enable_input_require_grads()
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], task_type="CAUSAL_LM"))

    def encode(r):
        q = tok(prompt(tok, VOICE + r["plain"]), add_special_tokens=False).input_ids
        w = tok(r["own"] + tok.eos_token, add_special_tokens=False).input_ids
        return (q + w)[:1024], ([-100] * len(q) + w)[:1024]

    def batches(data, size):
        for i in range(0, len(data), size):
            part = data[i: i + size]; n = max(len(x) for x, _ in part)
            yield (torch.tensor([x + [tok.pad_token_id] * (n - len(x)) for x, _ in part]).cuda(), torch.tensor([y + [-100] * (n - len(y)) for _, y in part]).cuda(), torch.tensor([[1] * len(x) + [0] * (n - len(x)) for x, _ in part]).cuda())

    def loss_on(data):
        model.eval(); total = count = 0
        with torch.inference_mode():
            for x, y, m in batches(data, 4):
                n = int((y != -100).sum()); total += float(model(input_ids=x, attention_mask=m, labels=y).loss) * n; count += n
        model.train(); return total / count

    learn, test = [encode(r) for r in teach], [encode(r) for r in judge]
    print(f"teach {len(learn)}, kept back {len(test)}", flush=True)
    scores = [loss_on(test)]; print(f"before: kept-back loss {scores[0]:.3f}", flush=True)
    params = [p for p in model.parameters() if p.requires_grad]; opt = torch.optim.AdamW(params, lr=a.rate, weight_decay=0.01)
    steps = a.epochs * math.ceil(len(learn) / a.batch); step = 0; start = time.time(); best = scores[0]; rng = random.Random(7)
    for epoch in range(a.epochs):
        rng.shuffle(learn)
        for x, y, m in batches(learn, a.batch):
            for g in opt.param_groups: g["lr"] = a.rate * min(1, (step + 1) / 20) * 0.5 * (1 + math.cos(math.pi * step / steps))
            loss = model(input_ids=x, attention_mask=m, labels=y).loss; loss.backward()
            if not torch.isfinite(loss): raise SystemExit("the loss is not a number; stopped")
            torch.nn.utils.clip_grad_norm_(params, 1.0); opt.step(); opt.zero_grad(set_to_none=True); step += 1
            if step % 25 == 0: print(f"step {step}/{steps} loss {float(loss):.3f} {time.time() - start:.0f}s {torch.cuda.max_memory_allocated() / 1e9:.1f} GB", flush=True)
        scores.append(loss_on(test)); print(f"round {epoch + 1}: kept-back loss {scores[-1]:.3f}", flush=True)
        if scores[-1] < best: best = scores[-1]; model.save_pretrained(out / f"voice-{a.name}"); print("kept this round", flush=True)
    (out / f"scores-{a.name}.json").write_text(json.dumps({"model": MODEL, "teach": len(learn), "kept_back": len(test), "loss": scores}))


def drafts(a):
    out = Path(a.out); usable = chosen(a)
    fits = lambda r: 25 <= len(r["own"].split()) <= 180
    pick = random.Random(11); rows = [r for r in usable if r["kept_back"] and fits(r)]; pick.shuffle(rows); rows = rows[:20]
    # The other side sees a few of the owner's own pieces, as any good assistant would. None of them is a test piece.
    samples = [r for r in usable if not r["kept_back"] and fits(r)]; pick.shuffle(samples)
    shown = [(VOICE + r["plain"], r["own"]) for r in samples[:5]]
    tok, model = load(out / f"voice-{a.name}"); asks = [VOICE + r["plain"] for r in rows]; result = {"trained": [], "shown samples": []}
    for i in range(0, len(asks), 10):
        result["trained"] += write(tok, model, asks[i: i + 10])
        with model.disable_adapter(): result["shown samples"] += write(tok, model, asks[i: i + 10], shown=shown)
    for name, texts in result.items():
        clean = sum(not added(r["plain"], t) for r, t in zip(rows, texts)); print(f"{name}: {clean} of {len(rows)} drafts add no name, number or address", flush=True)
    (out / f"drafts-{a.name}.json").write_text(json.dumps([{"id": r["id"], "plain": r["plain"], "own": r["own"], **{n: t[i] for n, t in result.items()}} for i, r in enumerate(rows)]))


# Everyday moments for cards that teach. All invented: no owner's text goes in, so nothing is used up.
WHO = ["a close friend", "your brother or sister", "a parent", "a neighbour", "a colleague you like", "a boss", "a client", "an old teacher", "a landlord", "someone you just met", "a group of friends", "a customer service desk"]
WHAT = ["you are running late", "you cannot come after all", "thank them for a gift", "ask for a small favour", "disagree politely with their plan", "share good news", "say sorry for a late reply", "suggest a place to eat",
        "ask how they are after a hard week", "give your honest opinion of their idea", "remind them of something they promised", "recommend a book or film", "explain why something broke", "plan a weekend trip",
        "turn down an offer", "cheer them up", "ask a question about something you do not understand", "tell a short funny thing that happened today", "ask to be paid", "say goodbye before moving away"]


# Only explicit relationships supply an audience; a neighbour or stranger is unknown.
WORK_READERS = {"a colleague you like", "a boss", "a client", "a customer service desk"}
FRIEND_READERS = {"a close friend", "your brother or sister", "a parent", "a group of friends"}
# Face emoji only, not unrelated symbols, currencies, punctuation or clock times.
FACES = re.compile("[\U0001f600-\U0001f644\U0001f910-\U0001f917\U0001f920-\U0001f925\U0001f927-\U0001f92f\U0001f970-\U0001f976\U0001f978-\U0001f97a\U0001f9d0\U0001fae0-\U0001fae8\u2639-\u263b][\ufe0f\ufe0e]?(?:\u200d[\U0001f000-\U0001ffff\u2190-\u2bff][\ufe0f\ufe0e]?)*")
# Numeric/letter eyes and reversed faces are ambiguous with list markers,
# variables and drive letters. Never delete those from a message.
EMOTICONS = re.compile(r"(?<!\S)[:;=][-^']?(?:\)+|\(+|D+|d+|p+|P+|\]|/|\\|\|)(?=\s|$|[.,!?])")
SMILEYS = re.compile(f"(?:{FACES.pattern})|(?:{EMOTICONS.pattern})")


def audience_of(reader):
    return "work" if reader in WORK_READERS else "friends" if reader in FRIEND_READERS else None


def for_audience(text, audience):
    """An application rule for new work cards, never a claim about learned style."""
    if audience != "work": return text
    # Find matches in the original text: removing one must never create another.
    # Only whitespace touching a removal site may change; all other bytes stay.
    for match in reversed(list(SMILEYS.finditer(text))):
        start, end = match.span()
        line = text[text.rfind("\n", 0, start) + 1:start]
        # "(see you :))" ends with the bracket's own ")": that one is not a mouth.
        if text[start:end].endswith("))") and line.count("(") > line.count(")"): end -= 1
        left, right = start, end
        while left > 0 and text[left - 1] in " \t": left -= 1
        while right < len(text) and text[right] in " \t": right += 1
        if right == len(text) or text[right] in ".,!?)\r\n":
            text = text[:left] + text[right:]
        elif left == 0 or text[left - 1] in "\r\n":
            text = text[:left] + text[right:]
        elif left < start and right > end:
            text = text[:left] + " " + text[right:]
        else:
            text = text[:start] + text[end:]
    return text


def card_prompt(reader, draft):
    audience = audience_of(reader)
    rule = " No smileys or face emoji: this is an application rule for work messages." if audience == "work" else ""
    return f"The reader is {reader}. Audience: {audience or 'unknown'}.{rule}\n" + VOICE + draft


@contextlib.contextmanager
def quiet_generation():
    """Silence Python and native model-library output, restoring both even on failure."""
    # Native libraries may keep stdio buffered even after dup2. Flush while the
    # descriptors still point at the sink, on failure too, before restoring them.
    libc = ctypes.CDLL("msvcrt" if os.name == "nt" else None)
    libc.fflush.argtypes = [ctypes.c_void_p]
    libc.fflush.restype = ctypes.c_int
    originals = (sys.stdout, sys.stderr)
    for stream in originals: stream.flush()
    libc.fflush(None)
    saved = [os.dup(1), os.dup(2)]
    try:
        with open(os.devnull, "w") as quiet:
            os.dup2(quiet.fileno(), 1); os.dup2(quiet.fileno(), 2)
            with contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
                try:
                    yield
                finally:
                    # A library may have cached Python streams before redirection.
                    for stream in originals: stream.flush()
                    libc.fflush(None)
                    quiet.flush()
    finally:
        for fd, original in zip((1, 2), saved):
            os.dup2(original, fd); os.close(original)


def cards(a):
    """Model libraries can log prompts or paths; only aggregate counts leave this command."""
    try:
        with quiet_generation():
            count, lengths = make_cards(a)
    except (Exception, SystemExit):
        raise SystemExit("Deck generation failed; 0 decks written.") from None
    print(dict(count), flush=True)
    print("words a message:", *lengths, flush=True)


def make_cards(a):
    """Invented messages, each written by two voices, as a deck. --voices names two trained voices."""
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True); names = a.voices.split(","); pick = random.Random(a.seed)
    moments = pick.sample([(w, t) for w in WHO for t in WHAT], a.limit if a.limit < 240 else 60)
    asks = [f"Write one plain, neutral message to {w}: {t}. Two to five sentences with one or two concrete made-up details. No subject line, no placeholders, no signature. Give only the message." for w, t in moments]
    tok, model = load(out / f"voice-{names[0]}"); model.load_adapter(out / f"voice-{names[1]}", adapter_name="other")
    plain, sides = [], ([], [])
    for i in range(0, len(asks), 20):
        with model.disable_adapter():
            invented = write(tok, model, asks[i: i + 20], sample=True, room=5)
            # The voices learned from stiff drafts. A draft that already chats leaves them nothing to change.
            plain += write(tok, model, [PLAIN + t for t in invented], shown=[(PLAIN + ask, answer) for ask, answer in SHOWN])
    for part in model.modules():  # how strongly the voice is laid over the model
        if isinstance(getattr(part, "scaling", None), dict):
            for k in part.scaling: part.scaling[k] *= a.strength
    for n, adapter in enumerate(["default", "other"]):
        model.set_adapter(adapter)
        for i in range(0, len(plain), 20): sides[n].extend(write(tok, model, [card_prompt(w, t) for (w, _), t in zip(moments[i: i + 20], plain[i: i + 20])], sample=a.loose))
    taught = {run for k in ("email", "document") for r in lines(out / f"pairs-{k}.jsonl") if not r["kept_back"] for run in runs_of(r["own"])}
    count, deck = Counter(), []
    for (w, t), base, x, y in zip(moments, plain, *sides):
        audience = audience_of(w)
        x, y = for_audience(x, audience), for_audience(y, audience)
        why = "empty" if not x.strip() or not y.strip() else "too alike" if SequenceMatcher(None, x.split(), y.split()).ratio() > a.alike else "adds a fact" if added(base, x) or added(base, y) else "repeats taught words" if ((runs_of(x) | runs_of(y)) & taught) - runs_of(base) else ""
        count[why or "good"] += 1
        if not why: deck.append({"id": f"audience-moment-{a.seed}-{len(deck)}", "audience": audience, "to": w, "about": t, "plain": base, "versions": [{"voice": names[0], "text": x}, {"voice": names[1], "text": y}], "teaches": True})
    (out / f"deck-{'-'.join(names)}.json").write_text(json.dumps(deck))
    return count, [round(sum(len(c["versions"][i]["text"].split()) for c in deck) / max(1, len(deck))) for i in range(2)]


def runs_of(text: str, n=8):
    """Runs of eight words. A trained voice that repeats one from a taught piece may be giving away a private sentence."""
    w = re.findall(r"[\w']+", text.lower()); return {tuple(w[i: i + n]) for i in range(len(w) - n + 1)}


class Stopped(Exception):
    """A reason in our own words. It never holds a path or any writing."""


def sha256(data: bytes): return hashlib.sha256(data).hexdigest()


def read_plain(path: Path):
    """The bytes of an ordinary file. A link, a pipe or a device is refused before a byte is read, and never waited for."""
    if path.is_symlink(): raise OSError("a link")
    with open(os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)), "rb") as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode): raise OSError("not a file")
        return f.read()


def check_converter(folder):
    """The converter's files by name, as they were read for the check, or a stop. What it imports holds only files and folders, no links."""
    if not folder: raise Stopped(f"Say where the converter is: --converter <folder of a llama.cpp {CONVERTER['tag']} checkout>.")
    root = Path(folder); wrong = Stopped(f"The converter is not llama.cpp {CONVERTER['tag']} as published, so nothing was run.")
    try:
        files = {name: read_plain(root / name) for name in CONVERTER["files"]}; package = {}
        if any((root / part).is_symlink() for part in ("conversion", "gguf-py", "gguf-py/gguf")): raise wrong
        for p in (p for part in ("conversion", "gguf-py/gguf") for p in (root / part).rglob("*")):
            if p.is_symlink() or not (p.is_dir() or p.is_file()): raise wrong
            if p.suffix == ".py" and not p.is_dir(): package[p.relative_to(root).as_posix()] = read_plain(p)
    except OSError:
        raise wrong from None
    if any(sha256(files[name]) != own for name, own in CONVERTER["files"].items()): raise wrong
    if sha256("".join(f"{sha256(package[name])}  {name}\n" for name in sorted(package)).encode()) != CONVERTER["packages"]: raise wrong
    return {**files, **package}


def gguf(a):
    """The converter and the model libraries can log paths; only the file's name, size and sum leave this command."""
    before = os.umask(0o077)  # here too, for a caller that does not come through the command line
    try:
        with quiet_generation():
            made = make_gguf(a)
    except Stopped as why:
        raise SystemExit(str(why)) from None
    except (Exception, SystemExit):
        raise SystemExit("The voice file could not be written.") from None
    finally:
        os.umask(before)
    print(*made, flush=True)


def make_gguf(a):
    """Turns <out>/voice-<name> into <out>/voice-<name>.gguf, with a .json beside it that says what it is."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", a.name): raise Stopped("--name takes 1 to 40 letters (A to Z), digits, - and _, nothing else.")
    files = check_converter(a.converter)
    out = Path(a.out).absolute(); adapter = out / f"voice-{a.name}"; config = adapter / "adapter_config.json"
    if not config.is_file(): raise Stopped(f"There is no trained voice named {a.name} in this folder.")
    if json.loads(config.read_text()).get("base_model_name_or_path", MODEL) != MODEL: raise Stopped(f"The voice {a.name} was trained on another model than {MODEL}.")
    scores = out / f"scores-{a.name}.json"; scores = json.loads(scores.read_text()) if scores.exists() else {}
    # Everything unfinished lives in one folder that goes away, so a half file never has the final name.
    with tempfile.TemporaryDirectory(prefix=".gguf-", dir=out) as work:
        work = Path(work); half, paper = work / "voice.gguf", work / "voice.json"
        # Only the bytes that were checked are run: a json.py lying in the checkout would otherwise be imported as Python's own.
        copy = work / "converter"
        for name, data in files.items():
            file = copy / name; file.parent.mkdir(parents=True, exist_ok=True); file.write_bytes(data)
        # The same Python, with its installed packages and nothing else: no PYTHON* variable, no package of the user's own, no other current folder.
        # Each of those can put code in front of the checked files. NO_LOCAL_GGUF would swap the checked gguf for an installed one.
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith("PYTHON") and k != "NO_LOCAL_GGUF"} | {"HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"}
        run = lambda *ask, out=subprocess.DEVNULL: subprocess.run([sys.executable, "-E", "-s", "-B", *ask], cwd=copy, env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL, text=True)
        here = run("-c", "import sys, importlib.util as u; print(*(n for n in sys.argv[1:] if u.find_spec(n)))", *NEEDS, out=subprocess.PIPE)
        missing = [n for n in NEEDS if n not in here.stdout.split()]
        if missing: raise Stopped(f"The converter needs packages that are not installed in this Python itself: {', '.join(missing)}. A user's own packages and PYTHONPATH do not count.")
        from huggingface_hub import hf_hub_download
        # The snapshot's folder, by the one file the converter needs. Asking for the whole snapshot fails where only the files training uses are here.
        try: base = Path(hf_hub_download(MODEL, "config.json", revision=REVISION, local_files_only=True)).parent.absolute()
        except Exception: raise Stopped(f"The model {MODEL} is not on this computer at the version the voice was trained on. Nothing was downloaded.") from None
        done = run(str(copy / "convert_lora_to_gguf.py"), "--base", str(base), "--outtype", "f16", "--outfile", str(half), str(adapter))
        if done.returncode: raise Stopped(f"The converter failed (code {done.returncode}). No voice file was written.")
        if not half.is_file() or not half.stat().st_size: raise Stopped("The converter wrote no voice file.")
        with half.open("rb") as f: total = hashlib.file_digest(f, "sha256").hexdigest()
        size = half.stat().st_size; final = out / f"voice-{a.name}.gguf"; beside = out / f"{final.name}.json"
        paper.write_text(json.dumps({"model": MODEL, "revision": REVISION, "converter": CONVERTER["tag"], "sha256": total, "size": size,
                                     "teach": scores.get("teach"), "kept_back": scores.get("kept_back"), "made_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}))
        # The old paper goes first and the new one comes last: a paper never lies beside a file it does not describe.
        beside.unlink(missing_ok=True); os.replace(half, final)
        try: os.replace(paper, beside)
        except OSError: final.unlink(); raise
    return final.name, size, "bytes sha256", total


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(); p.add_argument("do", choices=["prepare", "train", "drafts", "cards", "gguf"]); p.add_argument("--writing"); p.add_argument("--converter"); p.add_argument("--out", required=True)
    p.add_argument("--strength", type=float, default=1.0); p.add_argument("--alike", type=float, default=0.75); p.add_argument("--loose", action="store_true"); p.add_argument("--voices", default="early,email"); p.add_argument("--seed", type=int, default=1); p.add_argument("--kind", default="email"); p.add_argument("--name", default=""); p.add_argument("--since", type=int, default=0); p.add_argument("--until", type=int, default=9999); p.add_argument("--undated", action="store_true"); p.add_argument("--batch", type=int, default=8); p.add_argument("--limit", type=int, default=10**9)
    p.add_argument("--epochs", type=int, default=3); p.add_argument("--rate", type=float, default=2e-4)
    a = p.parse_args(); a.name = a.name or a.kind
    if a.do not in ("cards", "gguf"): Path(a.out).mkdir(parents=True, exist_ok=True)
    globals()[a.do](a)
