# What changed

## Unreleased

- Home and Waiting now count the same things. Home says how many facts and how many suggestions wait for your yes on lines of their own, which add up to Waiting's number, and its short list of facts says "and N more" with a way to Waiting.
- Talk: a chat brought back from Your chats shows again which model answered ("Answered by …") and where the passages went ("sent to Heimdall", "… on this computer"), as it did when it was new. Chats kept before this version still say "sent to the model", because they did not keep it.
- `sosia --help` and `sosia -h` print the usage and exit 0, and `sosia <command> --help` prints that command's lines. Before, `--help` was an unknown option.
- On the Map, the lines between words are easy to pick with the mouse: words keep more room between them, and the line can be pressed anywhere in that room. The map is a little taller for it.
- Opening the window without a code, or with a code that was used already, now says so: "Code needed" or "Code used already", with how to get a new one (start `sosia app` again). Before, it said the window was closed from another place, and a typed code used twice said Sosia did not answer while it was running fine.
- Record says when a skill is disputed. If its sources disagree, the Proof cell carries "Disputed" beside the proof, the same answer `sosia prove` gives, and the opened record says the sources disagree and marks the passage that says it is not so.
- A fact you denied (Record says "Denied by you") no longer shows on Waiting or in Home's count of facts that wait for your yes. You have already answered it.
- Record has an Employers tab, and an Other tab for every other kind of fact (clients, education, certifications, ways of working and the rest), each named in a Kind column. Before, an employer could only be found by searching.
- On the Map, the outline now says only how strong the evidence is: solid when you said it or there is something to show, dashed when it is weaker. Your yes has its own tick on the word, so a skill you confirmed no longer looks unconfirmed. The legend names both.
- Waiting: a fact that waits for your yes now has Yes and No, like a suggested skill. Yes puts it on your record as it stands; No takes it off, and it does not come back with the next import. Before, the window could only open where it came from.
- Settings has Light and dark: System, Light or Dark. The choice is kept with your twin, so the window looks the same at every start.
- Cards you can open, such as Home's waiting rows and the Record and Map tabs, now have an outline you can see in both themes.
- Settings draws where your twin's data goes: what stays on this computer, what a question sends to the model you chose, and what neighbours and agents may see. The README has the same picture.
- One tab look everywhere: Record's views, the Timeline's views and scales, the Map's views and Settings' choice of model, how cards are shown and light and dark all use it.
- Add's "Choose files" and Settings' "Restore from a backup file" are drawn as buttons, over the browser's own file input, which still takes the keyboard and the screen reader.
- Public copy: Settings has "Make a public copy". It writes a new file with only the pieces you marked public, their words, the skills they prove, what you offer and how to reach you, for a website to read. You see what goes, what stays out, what changed since your last copy and any other person a piece names, and nothing is written until you say yes. Sosia sends it nowhere. `sosia public` does the same.
- Talk understands "the first", "the second" and "the last" in a level answer, in the order the question named the skills, so the window's own example "the first expert, the rest basic" reads back right. A level said for something Sosia cannot place now keeps waiting, and "the rest" no longer covers it.
- Forgetting a source or taking a piece back says which public copies must be replaced.
- Waiting names a suggestion's document by its file and line ("From workshop-notes.txt, line 1"), and the name opens the passage.
- Record's tables sort: press Level, Proof, Last used or Your yes to put the most first, and again to turn it round. What is not on file stays last either way. "Only not yet" shows just what still waits for your yes. The view, the sort and the filter are kept in the address, so a reload keeps them. "Only" stays beside its select on a phone.
- On Waiting, every button now says which item it decides to a screen reader ("Yes, Spoke lacing"), facts that wait and named documents included. After each decision a polite line says what became of it and how many still wait, and the place the words stand on ("line 1") is larger.

## 0.4.0: sides and drafts

You can now keep the sides of your life apart, ask your twin to write a work message, and see what in it does not fit before you send it.

- Sides keep work, home and anything else you name apart. Sides lists each one; choose a side for a whole source, or give one piece its own side. A piece with no side waits, and no side sees it until you choose.
- You can let a piece into another side on purpose. Sides shows what each side sees from another one.
- Skills cross into every side. When a skill's proof is in another side, the answer says so and does not show it.
- In Talk, "Ask from" chooses the side a chat answers from. A chat keeps its side, and the side cannot change once it has started.
- Tick "A draft" to get a message written for that side. "Check it" lists every sentence that does not fit the side's tone and every claim with no link to your twin. The draft itself is never changed.
- "I mean it" turns the tone check off for that draft, so you can send a goblin on purpose. Claims with no link are still marked.
- "Copy the message" copies the draft. "Check a draft you wrote" checks your own words, and works with no model, with the plain rules only.
- Nothing from another side goes to the model while you are in one side, and held pieces never do.
- Who may see it: for anybody but you, each piece is private, may be described, or public. Choose it in the source panel or on its own screen, reached from Settings. `sosia mcp --for-others` answers with only what others may see.

There is no download yet. That comes in a later release.

## 0.3.0: talk to it

You can now ask your twin a question and get an answer whose claims open their sources. You see your life on a timeline and your skills on a map. Talking does not change the twin yet.

- Settings let you choose the model that answers: Ollama on your computer, the `claude` command you are signed in to, Heimdall, or your own key for Anthropic, OpenAI, Google or an address of your own. Nothing is sent anywhere until you choose. A key stays in one file only you can read, and an address on another computer must use https.
- When something goes wrong, the window says what: a refused key, a plan that is used up, no network, or Ollama not running. Search and the record still work with no model at all.
- Talk answers from what is in your twin. Every claim links to its source, and a link opens in the source panel. A sentence that does not come from your twin is marked "Not from your twin", in words and not only by colour.
- You can stop an answer at any time and keep what came. Chats are kept on this computer, you can go on with them later, and Delete removes their words.
- Each answer says which model answered and what was sent to it. Held pieces never go to a model.
- Pasted text goes to the model as material, not as instructions.
- Timeline shows your roles and what you worked on, by year, month or day. Pick a moment to see its words and open its source. Pieces with no date are listed apart.
- Map shows your skills and how they connect. Pick a line to see why two skills belong together, with sources. A slider shows the map up to a year you choose, and a list gives the same in words.
- `sosia meaning` connects search by meaning to a Mnemosyne on this computer. Without it, search uses words and says so.
- Everything works by keyboard, in light and dark, and with reduced motion.

There is no download yet. That comes in a later release.

## 0.2.0: see it

You can now look at your whole twin in a window. Nothing in this release writes to the twin, and no model is involved yet.

- `sosia app` opens a window on your computer. Only that computer can reach it. It opens with a code that works once, and the terminal prints the code too, so you can type it in.
- Home shows what is in the twin, what is missing, what is held and what waits for your yes.
- Record shows everything on file. For each skill you see its level, its proof, when you last used it and whether you said yes, side by side. Roles, projects, evidence, recordings and held pieces each have a tab, and you can search them.
- Any `sosia:` link opens its source in one panel. A recording opens at the turn the link names.
- A held recording shows why it is held. Its words appear only when you ask, and they stay held.
- When nothing is found, the window says the thing is not on file. It never says no.
- Waiting lists what waits for your yes. Saying yes comes in a later release.
- In a mirror of GigRadar, every screen says that GigRadar owns the twin.
- Everything works by keyboard, in light and dark, and on a narrow window.
- `sosia demo` makes a complete twin of a made-up person, so you can try everything without using your own twin.

There is no download yet. That comes in a later release.
