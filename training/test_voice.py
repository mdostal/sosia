"""Checks of the parts that need no model. Run: python3 -m unittest discover training"""
import sqlite3, tempfile, unittest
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


if __name__ == "__main__":
    unittest.main()
