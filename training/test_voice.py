"""Checks of the parts that need no model. Run: python3 -m unittest discover training"""
import contextlib, hashlib, importlib.util, io, json, marshal, os, sqlite3, subprocess, sys, tempfile, types, unittest
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path

import voice


class Checks(unittest.TestCase):
    def test_a_pair_that_adds_loses_or_copies_is_refused(self):
        own = "Hi Robin, the shed needs 12 boards by Friday, can you bring them over?"
        self.assertEqual(voice.judge_pair(own, "Hello Robin. Twelve is wrong here: please deliver 12 boards for the shed before Friday."), "")
        self.assertEqual(voice.judge_pair(own, "Hello Robin. Please deliver 12 boards and 9 nails for the shed before Friday."), "plain adds a fact")
        self.assertEqual(voice.judge_pair(own, "Hello Robin. Please deliver the boards for the shed before Friday."), "plain lost a fact")
        self.assertEqual(voice.judge_pair(own, own), "too alike")

    def test_only_own_pieces_are_read(self):
        with tempfile.TemporaryDirectory() as folder:
            db = str(Path(folder) / "w.db"); con = sqlite3.connect(db)
            con.execute("CREATE TABLE pieces(id, text, held_back, written_at, kind, state)")
            words = " ".join(["word"] * 20)
            con.executemany("INSERT INTO pieces VALUES (?,?,?,?,?,?)", [(s, words, 0, "2011-02-03", "email", s) for s in ("own", "ask", "held", "left out")])
            con.commit(); con.close()
            self.assertEqual([p["id"] for p in voice.pieces(db, "email")], ["own"])

    def test_old_writing_store_is_refused_until_holds_are_checked(self):
        words = " ".join(["word"] * 20)
        with tempfile.TemporaryDirectory() as folder:
            # Pre-PR writing.db: application_id SOSW, user_version 1, no held_from_* or readers columns.
            pre_pr = str(Path(folder) / "pre-pr.db")
            con = sqlite3.connect(pre_pr)
            con.executescript("""
                PRAGMA application_id = 0x534f5357;
                PRAGMA user_version = 1;
                CREATE TABLE pieces (
                    id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, kind TEXT NOT NULL,
                    written_at TEXT, title TEXT, text TEXT NOT NULL, words INTEGER NOT NULL,
                    state TEXT NOT NULL, reason TEXT, owner_said INTEGER NOT NULL DEFAULT 0,
                    held_back INTEGER NOT NULL, fingerprint TEXT NOT NULL
                );
            """)
            con.execute("INSERT INTO pieces VALUES (1, 'sosia-interview', 'iv/0', 'chat', '2026-07-01', NULL, ?, 20, 'own', NULL, 0, 0, 'fp1')", (words,))
            con.commit(); con.close()
            with self.assertRaises(SystemExit) as caught:
                voice.pieces(pre_pr, "chat")
            self.assertIn("sosia writing status", str(caught.exception))

            # Store where openWriting() added columns without followHolds(): columns exist, user_version is still 1.
            columns_only = str(Path(folder) / "columns-only.db")
            con = sqlite3.connect(columns_only)
            con.executescript("""
                PRAGMA application_id = 0x534f5357;
                PRAGMA user_version = 1;
                CREATE TABLE pieces (
                    id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, kind TEXT NOT NULL,
                    written_at TEXT, title TEXT, text TEXT NOT NULL, words INTEGER NOT NULL,
                    state TEXT NOT NULL, reason TEXT, owner_said INTEGER NOT NULL DEFAULT 0,
                    held_back INTEGER NOT NULL, fingerprint TEXT NOT NULL,
                    held_from_state TEXT, held_from_reason TEXT, readers TEXT
                );
                CREATE TABLE forgotten (fingerprint TEXT PRIMARY KEY, forgotten_at TEXT NOT NULL);
            """)
            con.execute("INSERT INTO pieces VALUES (1, 'sosia-interview', 'iv/0', 'chat', '2026-07-01', NULL, ?, 20, 'own', NULL, 0, 0, 'fp1', NULL, NULL, NULL)", (words,))
            con.commit(); con.close()
            with self.assertRaises(SystemExit) as caught:
                voice.pieces(columns_only, "chat")
            self.assertIn("sosia writing status", str(caught.exception))

            # Once followHolds() has reconciled holds and bumped user_version to 2, pieces() reads only 'own'.
            con = sqlite3.connect(columns_only)
            con.execute("UPDATE pieces SET state = 'held', held_from_state = 'own' WHERE id = 1")
            con.execute("INSERT INTO pieces VALUES (2, 'sosia-interview', 'iv2/0', 'chat', '2026-07-01', NULL, ?, 20, 'own', NULL, 0, 0, 'fp2', NULL, NULL, NULL)", (words,))
            con.execute("PRAGMA user_version = 2")
            con.commit(); con.close()
            self.assertEqual([p["id"] for p in voice.pieces(columns_only, "chat")], [2])

    def test_a_long_paper_is_split_at_paragraphs(self):
        text = "\n\n".join(" ".join([f"p{n}"] * 100) for n in range(8))
        found = voice.parts(text)
        self.assertGreater(len(found), 1)
        self.assertEqual(" ".join(found).split(), text.split())

    def test_eight_words_in_a_row_are_found(self):
        taught = voice.runs_of("we took the old green boat out past the harbour wall")
        self.assertTrue(voice.runs_of("So we took the old green boat out past dinner") & taught)
        self.assertFalse(voice.runs_of("we took the old green boat home") & taught)


class NewDeck(unittest.TestCase):
    def test_work_removes_faces_but_not_facts_or_other_symbols(self):
        for face in (":)", ":-)", ";)", ":D", "=)", "😊", "☺️", "🙂", "🤣", "🥹"):
            self.assertNotIn(face, voice.for_audience("thanks " + face + " Friday at 12:30, £20 ♥", "work"))
        text = "Friday at 12:30, £20 ♥ and https://example.test/a :) 😊"
        self.assertEqual(voice.for_audience(text, "friends"), text)
        self.assertEqual(voice.for_audience(text, None), text)
        self.assertIn("Friday at 12:30, £20 ♥", voice.for_audience(text, "work"))

    def test_work_keeps_numbered_options_variables_paths_and_prose(self):
        for text in (
            "Choose option 8) before Friday.",
            "The value (x) is still unknown.",
            r"Save the file on D:\ before Friday.",
            "Compare X) with option 8) and keep both numbers.",
            "Use https://example.test/a and meet at 12:30.",
            "The ratio is 8:1 and the price is £20.",
        ):
            with self.subTest(text=text):
                self.assertEqual(voice.for_audience(text, "work"), text)

    def test_review_code_and_punctuation_stay_byte_identical(self):
        for text in ("for (;;)", "arr[:]", "a==()", "a!=()", "a:=()", "a:=((b))", "(e.g.:)", "Protocol :// is required.", "http://x:80", "10:30", r"C:\D", "1)", "8)", "a)", "a != ()", "  keep  these spaces  ", "hi:)there"):
            with self.subTest(text=text):
                self.assertEqual(voice.for_audience(text, "work"), text)

    def test_review_standalone_repeated_and_joined_faces_are_whole(self):
        for face in (":)))", ":-))", ":DD", ":-PP", "😮‍💨", "🙂‍↕️", "🙂‍↔️", ":)"):
            with self.subTest(face=face):
                self.assertEqual(voice.for_audience(face, "work"), "")
                self.assertEqual(voice.for_audience("Thanks " + face + " see you.", "work"), "Thanks see you.")
                for punctuation in ".,!?":
                    self.assertEqual(voice.for_audience("Thanks " + face + punctuation, "work"), "Thanks" + punctuation)
                self.assertEqual(voice.for_audience("  keep  spacing. Thanks " + face + " see you.  ", "work"), "  keep  spacing. Thanks see you.  ")
                self.assertEqual(voice.for_audience(face, "friends"), face)
        self.assertEqual(voice.for_audience(":) hello", "work"), "hello")
        for before, after in [
            ("Hello :)\nNext line", "Hello\nNext line"),
            ("Hello :)\r\nNext line", "Hello\r\nNext line"),
            ("Good morning.\n:) See you then.", "Good morning.\nSee you then."),
            ("Hello\n   :)   \nNext line", "Hello\n\nNext line"),
            ("Thanks (see you :)).", "Thanks (see you)."),
            ("Thanks (see you 😊).", "Thanks (see you)."),
        ]:
            with self.subTest(before=before): self.assertEqual(voice.for_audience(before, "work"), after)
        self.assertEqual(voice.for_audience("Thanks :) :DD see you.", "work"), "Thanks see you.")

    def test_system_exit_is_private_but_keyboard_interrupt_propagates(self):
        with patch.object(voice, "make_cards", side_effect=SystemExit("private text /private/path")):
            with self.assertRaises(SystemExit) as caught:
                voice.cards(SimpleNamespace())
        self.assertEqual(str(caught.exception), "Deck generation failed; 0 decks written.")
        with patch.object(voice, "make_cards", side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt): voice.cards(SimpleNamespace())

    def test_native_buffered_output_is_private_on_success_and_failure(self):
        for fail in (False, True):
            script = f"""
import ctypes, sys
from types import SimpleNamespace
import voice
cached_stdout, cached_stderr = sys.stdout, sys.stderr
libc = ctypes.CDLL("msvcrt" if voice.os.name == "nt" else None)
def generate(args):
    print("SYNTHETIC CACHED PYTHON OUTPUT", file=cached_stdout)
    print("SYNTHETIC CACHED PYTHON ERROR", file=cached_stderr)
    libc.printf(b"SYNTHETIC NATIVE OUTPUT\\n")
    if {fail!r}: raise ValueError("private native failure")
    return {{"good": 1}}, [2, 3]
voice.make_cards = generate
voice.cards(SimpleNamespace())
"""
            result = subprocess.run([sys.executable, "-B", "-c", script], cwd=Path(__file__).parent, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1 if fail else 0)
            self.assertNotIn("SYNTHETIC", result.stdout + result.stderr)
            self.assertNotIn("private native", result.stdout + result.stderr)
            if not fail: self.assertEqual(result.stdout, "{'good': 1}\nwords a message: 2 3\n")

    def test_generation_error_never_prints_private_exception(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(voice, "make_cards", side_effect=ValueError("private writing /private/path")), contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as caught:
                voice.cards(SimpleNamespace())
        self.assertEqual(str(caught.exception), "Deck generation failed; 0 decks written.")
        self.assertEqual(stdout.getvalue() + stderr.getvalue(), "")

    def test_both_voices_get_reader_and_deck_keeps_audience_with_counts_only(self):
        with tempfile.TemporaryDirectory() as folder:
            calls = []
            class Model:
                adapter = "default"
                def load_adapter(self, *args, **kwargs): pass
                def disable_adapter(self): return contextlib.nullcontext()
                def modules(self): return []
                def set_adapter(self, adapter): self.adapter = adapter
            model = Model()
            def write(tok, model, texts, **kwargs):
                print("private generated words")
                calls.append((model.adapter, texts))
                return ["thanks :) 😊" if model.adapter == "default" else "much appreciated ;-) 🙂" for _ in texts]
            args = SimpleNamespace(out=folder, voices="private-one,private-two", seed=1, limit=3, strength=1, loose=False, alike=1)
            stdout, stderr = io.StringIO(), io.StringIO()
            with patch.object(voice, "WHO", ["a boss", "a close friend", "a neighbour"]), patch.object(voice, "WHAT", ["say thanks"]), patch.object(voice, "load", return_value=(None, model)), patch.object(voice, "write", side_effect=write), contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                voice.cards(args)
            deck = json.loads((Path(folder) / "deck-private-one-private-two.json").read_text())
            self.assertEqual(len(deck), 3)
            for card in deck:
                for adapter, texts in calls[-2:]:
                    self.assertTrue(any(card["to"] in text for text in texts))
                if card["to"] == "a boss":
                    self.assertEqual(card["audience"], "work")
                    self.assertTrue(all(":" not in v["text"] and "😊" not in v["text"] and "🙂" not in v["text"] for v in card["versions"]))
                elif card["to"] == "a close friend":
                    self.assertEqual(card["audience"], "friends")
                    self.assertIn(":)", card["versions"][0]["text"])
                else: self.assertIsNone(card["audience"])
                self.assertFalse(card["id"].startswith("moment-"))
            output = stdout.getvalue() + stderr.getvalue()
            for private in ("private-one", "private-two", folder, "thanks", "appreciated"):
                self.assertNotIn(private, output)


# Stands in for llama.cpp's converter. It writes down how it was called, beside the made-up base model, and never prints it.
CONVERT = """
import json, os, sys
from pathlib import Path
sys.path.insert(1, str(Path(__file__).parent / "gguf-py"))
import gguf, conversion
ask = sys.argv[1:]
base, out = Path(ask[ask.index("--base") + 1]), Path(ask[ask.index("--outfile") + 1])
(base / "called.json").write_text(json.dumps({"ask": ask, "offline": os.environ.get("HF_HUB_OFFLINE"), "no_local": os.environ.get("NO_LOCAL_GGUF"), "python": sys.executable}))
print("SYNTHETIC WORDS", ask[-1]); print("SYNTHETIC WORDS", ask[-1], file=sys.stderr)
os.write(1, b"SYNTHETIC NATIVE"); os.write(2, b"SYNTHETIC NATIVE")
out.write_bytes(gguf.MAGIC + b" made-up add-on")
"""


class VoiceFile(unittest.TestCase):
    """voice.py gguf: a made-up adapter and a stand-in converter whose sums are pinned here."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory(); self.addCleanup(folder.cleanup)
        self.top = Path(folder.name); self.out = self.top / "out"; self.converter = self.top / "llama.cpp"; self.base = self.top / "base"
        self.base.mkdir(); (self.base / "config.json").write_text("{}")
        self.adapter("robin")
        self.pin(CONVERT)
        self.asked = []
        def hf_hub_download(*args, **kwargs):
            self.asked.append((args, kwargs)); return str(self.base / "config.json")
        hub = types.ModuleType("huggingface_hub"); hub.hf_hub_download = hf_hub_download
        for change in (patch.dict(sys.modules, {"huggingface_hub": hub}), patch.object(voice, "NEEDS", ())):
            change.start(); self.addCleanup(change.stop)

    def adapter(self, name):
        folder = self.out / f"voice-{name}"; folder.mkdir(parents=True)
        (folder / "adapter_config.json").write_text(json.dumps({"base_model_name_or_path": voice.MODEL, "lora_alpha": 32}))
        (folder / "adapter_model.safetensors").write_bytes(b"made-up")

    def pin(self, script):
        files = {"convert_lora_to_gguf.py": script, "convert_hf_to_gguf.py": "# not run\n", "conversion/__init__.py": "", "conversion/base.py": "", "gguf-py/gguf/__init__.py": "MAGIC = b'GGUF'\n"}
        for name, text in files.items():
            file = self.converter / name; file.parent.mkdir(parents=True, exist_ok=True); file.write_text(text)
        sums = {name: hashlib.sha256(text.encode()).hexdigest() for name, text in files.items()}
        package = "".join(f"{sums[n]}  {n}\n" for n in sorted(sums) if "/" in n)
        change = patch.object(voice, "CONVERTER", {"tag": "b-made-up", "files": {n: s for n, s in sums.items() if "/" not in n}, "packages": hashlib.sha256(package.encode()).hexdigest()})
        change.start(); self.addCleanup(change.stop)

    def run_gguf(self, name="robin", **more):
        """What was printed, and the message it stopped with, if it did."""
        stdout, stderr, stopped = io.StringIO(), io.StringIO(), None
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            try: voice.gguf(SimpleNamespace(**{"out": str(self.out), "name": name, "converter": str(self.converter), **more}))
            except SystemExit as stop: stopped = str(stop)
        self.assertNotIn(str(self.top), stdout.getvalue() + stderr.getvalue() + (stopped or ""))
        self.assertNotIn("SYNTHETIC", stdout.getvalue() + stderr.getvalue() + (stopped or ""))
        return stdout.getvalue() + stderr.getvalue(), stopped

    def everything(self):
        return {str(p.relative_to(self.out)): p.read_bytes() for p in self.out.rglob("*") if p.is_file()} | {str(p.relative_to(self.out)): None for p in self.out.rglob("*") if p.is_dir()}

    def stops(self, saying, ran=False, **more):
        before = self.everything(); printed, stopped = self.run_gguf(**more)
        self.assertIsNotNone(stopped); self.assertIn(saying, stopped); self.assertEqual(printed, "")
        self.assertEqual(self.everything(), before)
        self.assertEqual((self.base / "called.json").exists(), ran)

    def test_one_other_byte_anywhere_in_the_converter_stops_it(self):
        for name in ("convert_lora_to_gguf.py", "convert_hf_to_gguf.py", "conversion/base.py", "gguf-py/gguf/__init__.py"):
            with self.subTest(name=name):
                file = self.converter / name; own = file.read_bytes()
                file.write_bytes(own + b"\n"); self.stops("b-made-up")
                file.unlink(); self.stops("b-made-up")
                file.write_bytes(own)
        (self.converter / "conversion" / "extra.py").write_text(""); self.stops("b-made-up")

    def test_no_converter_folder_stops_it(self):
        self.stops("--converter", converter=None)
        self.stops("b-made-up", converter=str(self.top / "nowhere"))

    def test_only_checked_files_run(self):
        # Python looks beside the script first, so these would run in the place of the real modules.
        trap = f"open({str(self.base / 'trapped')!r}, 'w').close()\n"
        for name in ("json.py", "conversion.py", "gguf.py", "gguf-py/conversion.py", "gguf-py/json.py"): (self.converter / name).write_text(trap)
        with patch.dict(os.environ, {"NO_LOCAL_GGUF": "1", "PYTHONSAFEPATH": "1"}): self.assertIsNone(self.run_gguf()[1])
        self.assertFalse((self.base / "trapped").exists())
        self.assertIsNone(json.loads((self.base / "called.json").read_text())["no_local"])

    def no_trap_runs(self, **env):
        """The converter runs as if this environment were not there. `self.trap` leaves a mark when Python runs it."""
        with patch.dict(os.environ, env): stopped = self.run_gguf()[1]
        self.assertFalse((self.base / "trapped").exists()); self.assertIsNone(stopped)

    def trapped(self, *names):
        folder = self.top / "traps"; self.trap = f"open({str(self.base / 'trapped')!r}, 'w').close()\n"
        for name in names: (folder / name).parent.mkdir(parents=True, exist_ok=True); (folder / name).write_text(self.trap)
        return folder

    def test_code_on_pythonpath_does_not_run(self):
        for name in ("json.py", "sitecustomize.py"):
            with self.subTest(name=name): self.no_trap_runs(PYTHONPATH=str(self.trapped(name)))

    def test_code_in_the_current_folder_does_not_run(self):
        self.addCleanup(os.chdir, os.getcwd()); os.chdir(self.trapped("json.py", "sitecustomize.py", "torch.py"))
        self.no_trap_runs(PYTHONPATH=".")
        self.no_trap_runs()

    def test_code_in_the_users_own_packages_does_not_run(self):
        # Python started in a venv never looks there, so this only bites with a plain Python.
        home = self.top / "traps"
        for env in ({"PYTHONUSERBASE": str(home)}, {"HOME": str(home), "APPDATA": str(home)}):
            where = subprocess.run([sys.executable, "-c", "import site; print(site.getusersitepackages())"], env={**os.environ, **env}, capture_output=True, text=True).stdout.strip()
            self.assertTrue(Path(where).is_relative_to(home))
            self.trapped(Path(where).relative_to(home) / "usercustomize.py"); (Path(where) / "made_up.pth").write_text("import sys; " + self.trap)
            with self.subTest(env=list(env)): self.no_trap_runs(**env)

    def test_a_forged_compiled_module_does_not_run(self):
        import json as real
        folder = self.trapped("unused.py"); source = Path(real.__file__); stat = source.stat()
        with patch.object(sys, "pycache_prefix", str(folder)): forged = Path(importlib.util.cache_from_source(str(source)))
        forged.parent.mkdir(parents=True)
        forged.write_bytes(importlib.util.MAGIC_NUMBER + b"".join((n & 0xFFFFFFFF).to_bytes(4, "little") for n in (0, int(stat.st_mtime), stat.st_size)) + marshal.dumps(compile(self.trap, str(source), "exec")))
        self.no_trap_runs(PYTHONPYCACHEPREFIX=str(folder))

    def test_no_python_variable_reaches_the_converter(self):
        self.pin(CONVERT + "(base / 'env.json').write_text(json.dumps([sorted(k for k in os.environ if k.startswith('PYTHON') or k == 'NO_LOCAL_GGUF'), os.getcwd(), str(Path(__file__).parent)]))\n")
        with patch.dict(os.environ, {"PYTHONMADEUP": "1", "PYTHONWARNINGS": "default", "NO_LOCAL_GGUF": "1"}): self.assertIsNone(self.run_gguf()[1])
        names, here, copy = json.loads((self.base / "env.json").read_text())
        self.assertEqual(names, []); self.assertEqual(os.path.realpath(here), os.path.realpath(copy))

    @unittest.skipIf(os.name == "nt", "links and pipes")
    def test_links_and_pipes_in_the_converter_are_refused(self):
        def swap(name, make):
            file = self.converter / name; aside = self.top / "aside"
            os.replace(file, aside); make(file, aside); self.stops("b-made-up"); file.unlink(); os.replace(aside, file)
        for name in ("convert_lora_to_gguf.py", "conversion/base.py", "conversion", "gguf-py", "gguf-py/gguf"):
            with self.subTest(link=name): swap(name, lambda file, aside: file.symlink_to(aside))
        for name in ("convert_hf_to_gguf.py", "conversion/base.py"):
            with self.subTest(pipe=name): swap(name, lambda file, aside: os.mkfifo(file))
        for make in (lambda p: p.symlink_to(self.base), os.mkfifo):
            extra = self.converter / "conversion" / "extra"; make(extra); self.stops("b-made-up"); extra.unlink()
        self.assertIsNone(self.run_gguf()[1])

    def test_a_name_that_is_no_plain_name_is_refused_and_not_repeated(self):
        for name in ("..", ".", "", "a\\b", "a/b", "/bar", "foo/", "../other", ".hidden", "a..b", "a b", "robin\n", "r\u00f6bin", "x" * 41):
            with self.subTest(name=name):
                (self.out / f"voice-{name.strip('/')}").mkdir(parents=True, exist_ok=True)
                self.stops("--name", name=name)
                if len(name) > 2: self.assertNotIn(name.strip(), self.run_gguf(name=name)[1])
        for name in ("A-b_9", "x" * 40):
            self.adapter(name); self.assertIsNone(self.run_gguf(name=name)[1])

    def test_the_file_and_its_paper_are_written(self):
        old = os.umask(0o022); self.addCleanup(os.umask, old)
        printed, stopped = self.run_gguf(); self.assertIsNone(stopped)
        if os.name != "nt": self.assertEqual(os.umask(0o022), 0o022)
        file, paper = self.out / "voice-robin.gguf", self.out / "voice-robin.gguf.json"
        self.assertEqual(file.read_bytes(), b"GGUF made-up add-on")
        said = json.loads(paper.read_text()); total = hashlib.sha256(file.read_bytes()).hexdigest()
        self.assertRegex(said.pop("made_at"), r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d")
        self.assertEqual(said, {"model": voice.MODEL, "revision": voice.REVISION, "converter": "b-made-up", "sha256": total, "size": 19, "teach": None, "kept_back": None})
        self.assertEqual(printed, f"voice-robin.gguf 19 bytes sha256 {total}\n")
        self.assertEqual({p.name for p in self.out.iterdir()}, {"voice-robin", file.name, paper.name})
        if os.name != "nt": self.assertEqual([p.stat().st_mode & 0o777 for p in (file, paper)], [0o600, 0o600])

    def test_the_converter_is_called_offline_on_the_model_that_is_here(self):
        with patch.dict(os.environ, {"HF_HUB_OFFLINE": "0"}): self.assertIsNone(self.run_gguf()[1])
        self.assertEqual(self.asked, [((voice.MODEL, "config.json"), {"revision": voice.REVISION, "local_files_only": True})])
        called = json.loads((self.base / "called.json").read_text()); ask = called["ask"]
        self.assertEqual((called["offline"], called["python"]), ("1", sys.executable))
        self.assertEqual([ask[0], ask[1], ask[2], ask[3], ask[4], ask[6]], ["--base", str(self.base), "--outtype", "f16", "--outfile", str(self.out / "voice-robin")])
        self.assertTrue(Path(ask[5]).is_relative_to(self.out)); self.assertNotEqual(Path(ask[5]), self.out / "voice-robin.gguf")

    def test_a_converter_that_fails_half_way_leaves_nothing(self):
        for end in ("sys.exit(3)", "raise ValueError(ask[-1])", "out.unlink()", "out.write_bytes(b'')"):
            with self.subTest(end=end):
                self.pin(CONVERT + end + "\n"); self.stops("converter", ran=True)
                (self.base / "called.json").unlink()

    def test_a_failed_second_time_keeps_the_first_file_whole(self):
        self.assertIsNone(self.run_gguf()[1]); self.pin(CONVERT + "sys.exit(3)\n"); self.stops("converter", ran=True)

    def test_a_paper_that_cannot_take_its_place_leaves_no_file(self):
        replace = os.replace
        def fails(src, dst):
            if str(dst).endswith(".json"): raise OSError(f"no room for {dst}")
            return replace(src, dst)
        with patch.object(voice.os, "replace", side_effect=fails): self.stops("could not be written", ran=True)

    def test_a_missing_adapter_is_named(self):
        self.stops("sam", name="sam")
        (self.out / "voice-sam").mkdir(); self.stops("sam", name="sam")

    def test_an_adapter_of_another_model_stops_it(self):
        (self.out / "voice-robin" / "adapter_config.json").write_text(json.dumps({"base_model_name_or_path": "made-up/other-model"}))
        self.stops("another model")

    def test_scores_say_how_many_were_taught(self):
        (self.out / "scores-robin.json").write_text(json.dumps({"model": voice.MODEL, "teach": 40, "kept_back": 5, "loss": [2.0, 1.0]}))
        self.assertIsNone(self.run_gguf()[1])
        said = json.loads((self.out / "voice-robin.gguf.json").read_text())
        self.assertEqual((said["teach"], said["kept_back"]), (40, 5))

    def test_a_missing_package_or_model_is_said_plainly(self):
        with patch.object(voice, "NEEDS", ("json", "made_up_package")): self.stops("made_up_package")
        # Here for this Python, but not for the converter, which sees installed packages only.
        elsewhere = str(self.trapped("elsewhere.py"))
        with patch.object(voice, "NEEDS", ("elsewhere",)), patch.object(sys, "path", [*sys.path, elsewhere]), patch.dict(os.environ, {"PYTHONPATH": elsewhere}): self.stops("elsewhere")
        with patch.object(sys.modules["huggingface_hub"], "hf_hub_download", side_effect=OSError(f"not in {self.base}")): self.stops(voice.MODEL)

    def test_the_command_line_knows_gguf_and_makes_no_folder(self):
        out = self.top / "not-there"
        done = subprocess.run([sys.executable, "-B", str(Path(voice.__file__)), "gguf", "--out", str(out), "--name", "robin", "--converter", str(self.converter)], capture_output=True, text=True)
        self.assertEqual((done.returncode, done.stdout), (1, "")); self.assertIn("b13869", done.stderr); self.assertNotIn(str(self.top), done.stderr)
        self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
