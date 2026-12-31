"""Checks of the parts that need no model. Run: python3 -m unittest discover training"""
import contextlib, io, json, sqlite3, subprocess, sys, tempfile, unittest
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


if __name__ == "__main__":
    unittest.main()
