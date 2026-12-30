# What leaves in a public copy

A public copy is a file, `public.db`, that a website can read so visitors can ask about you. Sosia makes it new each time, from nothing, with only what you made public. Your twin stays on your computer and is never reachable from the internet. Sosia never sends the copy anywhere; you put it where you want.

## What goes in

- **Pieces you marked public.** Your own choice on a piece, or on its whole source in "Who may see it". A website, a profile or a repository that you never chose for is *not* marked, even though it is public on the internet, and stays out until you say so.
- **The words of each**, as they are, except that a client you have not said may be named is called "a client". From a public recording, only its title and your own turns.
- **Skills those pieces prove.** The proof is counted from the public pieces only, so a skill may say "not proven yet" in the copy even when your twin has more.
- **What you offer and how to reach you**, as you typed them.

## What never goes in

- Private pieces, pieces that may only be described, pieces you have not marked, held pieces, and pieces whose words changed since you chose.
- The title, link and words of a recording that is not public, even when a public skill rests on it. A public line taken from it says only "From a recording".
- Anybody else's turns in a recording, your notes, chats, drafts, sides, file paths and where a file came from.
- The names of other people that Sosia noticed in the words. It points them out before you say yes, so you can take the piece back; it never writes that list.

## The yes

Before the first copy, and whenever it would change, Sosia shows what goes in, what stays out, what each piece would say and what changed since your last copy. The yes is for exactly that: if anything changes while you look, nothing is written and you see it again.

## When you take something back

Taking a piece back, or forgetting its source, makes the copy in your Sosia folder again without it. A copy you put anywhere else cannot be reached from here: Sosia lists it as "Must be replaced" until you write a new one and put it there.

# Ask my twin on your website

Visitors to your website can chat with your twin. It answers in the first person, in your voice, from your public copy alone, and each claim carries a source the visitor can open. The top of the page says it is your digital twin, not you.

**Not online yet.** The site listens on its own computer only (`127.0.0.1`) until story ap-32 has tried to break it and you say yes. Everything below works today on one computer, so you can try it.

## Putting it on a website

1. Make a public copy in Sosia (Public) and put `public.db` in a folder on the computer that serves your website.
2. Beside it, write `site.json`:

   ```json
   {
     "copy": "public.db",
     "model": { "provider": "anthropic", "model": "<a model name>" },
     "ownerToken": "<at least 32 random characters>",
     "limits": { "dayCents": 200, "perVisitorPerDay": 20, "maxChars": 500, "messagesPerVisitorPerDay": 5 },
     "frameAncestors": ["https://www.example.org"]
   }
   ```

   Put the model's key in the environment as `SOSIA_SITE_MODEL_KEY` rather than in the file. `frameAncestors` lists the websites that may show the chat in a frame; leave it out and no other website can.
3. Start it: `node site/server.ts <folder>`. It refuses to start, and says why, when the model is your signed-in `claude`: that one answers only you.
4. Put your web server in front of it with https (a reverse proxy to the address it prints).
5. On your own website, link to it, or put the chat on any page with one tag:

   ```html
   <script src="https://ask.example.org/ask.js" async></script>
   ```

   The tag puts the chat in a sandboxed frame right after itself.
6. In Sosia, open Waiting and link your website under "From your website" with its address and the owner token.

## The model

Any of these: your own API key (Anthropic, OpenAI, Google, or an OpenAI-compatible service), a Heimdall API lane, or a model on your own server (Ollama, or an https address). Never your signed-in `claude` command.

The model gets two tools and nothing else: find and open, on the public copy. It never sees your twin.

## What it does and does not do

- It answers questions about you and your work, and leads towards working with you.
- It does no code, homework, translations or other tasks. It says so in one friendly sentence and says what it can do.
- It names no price, date or promise you have not written in what you offer. Asked for one, it offers to pass a message to you.
- What is not in the copy is "let me check", never "no". The question waits on the site until Sosia fetches it into Waiting.
- Asked whether it is a person, in any words, it says it is a digital twin.
- Every link in an answer is checked by code against what the model actually opened; a sentence with a link it did not open, or a claim about you with no link, is dropped.

## What it costs

You pay your model's provider, at their prices, for each answer. Sosia counts each answer at `centsPerAnswer` (2 cents unless you set it) and stops calling the model when a day reaches `dayCents` (200, so about 100 answers a day). Questions it answers without the model (tasks, prices, "are you a person", "let me check" at the cap) cost nothing. Each visitor may ask 20 questions a day, each at most 500 characters. At any cap the page offers the message form, which still works.

## What visitors are told

On the page, before they ask: "This is my digital twin, not me. It answers in my voice, from what I have made public." "It may say "let me check". Then I answer you myself." "It answers questions about me and my work. It does no homework, code or other tasks." "I can read these chats. They are deleted after 30 days. Nothing tracks you here."

That is what happens: the site keeps chats, waiting questions and messages in `site.db` beside `site.json` and deletes them after 30 days. It sets no cookies, loads nothing from other websites and keeps no addresses; a visitor is a random id kept in their browser tab. Sosia deletes a question or message on the site when you mark it done in Waiting.

## Your computer stays closed

The website never calls your computer. Sosia, on your computer, asks the website for what waits, with the owner token, and follows no redirects. The token is kept in `site-link.json` in the twin's folder, readable by you alone, and never shown in the window.
