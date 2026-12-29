# Requirement: Sosia learns how you sound

## Decided by the owner, 2026-12-29 (do not reopen)
1. Training a voice model becomes a feature of Sosia for **every** owner: choose what it learns from, how it is trained, improve it over time.
2. The owner chooses **which "you"**: years and kinds. Newest is not best; one owner prefers their school years to their work years.
3. Feed it from anywhere: mail, documents, poems, meeting transcripts (own turns only), content that keeps coming out, chats with assistants (own side only).
4. Judging is by swipe cards inside the window. **A hand of two playing cards is the default** (rendition v3). The other two (v2 both versions on one card, v1 one card yes or no) are choices in Settings, plus "Mix it up", which changes per round. Design: `.pHive/design/voice-cards/`.
5. Every answer is saved at once. Skip, undo, return, change an answer. Five a round.
6. "Fix it" edits and swipes become lessons for the next training. Test cards never do.
7. Train on this computer first. A stronger computer of the owner's own (for example a Mac with a lot of memory) and a larger model are choices, not requirements.
8. The trained voice is used in the chat and in drafts, and by programs that ask Sosia to write.
9. Removing a source or a voice is possible, and says plainly that the model has to be trained again without it.

## Boundaries that stay
- Voice, never facts: a name, number or claim that is not in the draft fails the draft.
- Never train on other people's words, on held recordings, or on waiting pieces the owner has not said are theirs.
- Nothing leaves the owner's own machines; a trained voice is never published.
- Letters to a partner, and posts an assistant helped with, are never in the everyday voice by default.
- Sosia works fully without a trained voice, and on a computer without a graphics card.
- Sosia is MIT and open; what it installs must be allowed by `docs/going-public.md`. A training kit is large (this trial: about 10 GB of software and 8 GB of model), so it is a separate download the owner says yes to, with its size shown first.

## What the trial proved (PANT-3781, `training/voice.py`)
- Qwen3-4B (Apache-2.0) + LoRA r16 trains on a 24 GB AMD card, torch 2.16 + ROCm, 15.4 GB at peak.
- Lessons are pairs: the untrained model writes a plain version of the owner's piece (three made-up worked examples are needed, or it copies), checks throw out pairs that lose or add a name or number or are too alike. About 70% are usable. Preparing is the slow part, about 0.5 s a piece.
- 1,500 pairs: about 5 minutes a round; the first round was best, later rounds learned the pieces by heart. Keep the best round by the score on kept-back pieces.
- No draft in the automatic check added a name, number or address. The owner's word on the result: most sound "kind of like me", a good beginning.
- Pip swaps the AMD torch for the NVIDIA one unless its exact build is named. Transformers loads code from the internet when training unless `use_kernels=False`.
- One 20-card test in one sitting, without saving, was refused by the owner.

## Open (the plan proposes, with a default)
- Training on Apple computers and on NVIDIA and processor-only machines: which tool, and in which order.
- How the window's server (Node) runs the trainer and the trained voice, and how it is stopped, resumed and shown.
- One add-on per voice or one with a switch.
- How swipes are used (choice training or only as a filter) and how many are needed before it is worth it.
