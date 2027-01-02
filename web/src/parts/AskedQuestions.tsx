// Where the owner's sources disagree, asked on Home three at a time, one of them whole (rt-87), and at the top of an opened
// page (rt-83, PANT-4879).
// Each is the same Question as on a job card: nothing is picked beforehand, and the receipt keeps its Undo until they leave.
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, type Question as QuestionData } from "../api.ts";
import type { AskedQuestion, OpenQuestionsReply, QuestionAbout } from "../api/card-questions.ts";
import { getOpenQuestions } from "../api/open-questions.ts";
import { openOnTimelineHref, waitingCardHref } from "../route.ts";
import { useFollow } from "../follow.ts";
import { askedOf, marked, readAgain, typedIn, type Asked, type AskedKeep } from "./asked.ts";
import { CARD_WORDS, questionAboutWords, tooLateWords } from "./card-words.ts";
import { Question, type QuestionProps, type QuestionSavedPhase } from "./Question.tsx";

type Is = (is: Asked["is"], more?: Pick<Asked, "message" | "saved">) => void;
type Shared = Pick<QuestionProps, "level" | "heading" | "about" | "numberOf" | "lineName" | "readOnly" | "focusOnMount" | "onOpenSource" | "onSessionEnded">;

/** One question; `name` is what it is about, `onIs` says what became of it, and `onRead` that the server holds something else now. */
function AskedOne({ item, name, onIs, onRead, onTyped, ...shown }: { item: Asked; name: string; onIs: Is; onRead: () => void; onTyped: (typed: boolean) => void } & Shared) {
  const note = useRef<HTMLParagraphElement>(null);
  const late = item.message !== undefined, gone = item.is === "gone";
  useEffect(() => {
    if (late && (!document.activeElement || document.activeElement === document.body)) note.current?.focus();
  }, [late, gone]);
  const done = (saved: QuestionSavedPhase) => {
    onIs("done", { saved });
    onRead();
  };
  const question = !gone && (
    <Question
      {...shown}
      question={item.q}
      onSaving={() => onIs("saving")}
      onTyped={onTyped}
      initialSaved={item.is === "done" ? item.saved : undefined}
      onAnswered={(_reply, choice, label) => done(choice === "unknown" || choice === "later" ? { kind: "saved_quiet", choice } : { kind: "saved_factual", choice, label })}
      onUndone={() => {
        onIs("back");
        onRead();
      }}
      onNotSaved={(_message, stale) => {
        onIs(stale ? "stale" : "open", stale ? { message: tooLateWords(name) } : {});
        if (stale) onRead();
      }}
    />
  );
  // One sentence, and the same one whether the question is still asked below it or is gone: it is read out once.
  return (
    <>
      {late && (
        <p ref={note} tabIndex={-1} className="jc-quiet mo-appear" role="status">
          {item.message}
        </p>
      )}
      {question}
    </>
  );
}

/**
 * The question under the head of an opened page. `conflict` is what the page asks as it was read; `readAs` is another
 * object after each read. An answered one keeps its receipt when the page no longer asks it.
 */
export function PageQuestion({ link, name, keep, conflict, readAs, onChanged, ...shown }: { link: string; name: string; keep?: AskedKeep; conflict: QuestionData | undefined; readAs: unknown; onChanged?: () => void } & Shared) {
  const [items, setItems] = useState<Asked[]>(() => (keep?.get(link) ?? []).filter((item) => item.is === "done"));
  useEffect(() => void keep?.set(link, items), [items, keep, link]);
  const fresh = conflict ? [conflict] : [];
  // The words around a question stay with it until the page was read again.
  const around = useRef(new Map<string, Pick<Shared, "heading" | "about">>());
  if (conflict) around.current.set(conflict.question, { heading: shown.heading, about: shown.about });
  const was = useRef(readAs);
  useEffect(() => {
    if (was.current === readAs) return;
    was.current = readAs;
    setItems((now) => readAgain(now, conflict ? [conflict] : [], true));
  }, [readAs, conflict]);
  // A receipt goes when a paper of its question was held in another window, as on Home.
  const receipts = items.some((item) => item.is === "done");
  useEffect(() => {
    if (!receipts) return;
    let live = true;
    const back = () =>
      void getOpenQuestions(1).then(
        ({ said }) => live && setItems((now) => now.filter((item) => item.is !== "done" || said.includes(item.q.question))),
        () => {},
      );
    window.addEventListener("focus", back);
    return () => {
      live = false;
      window.removeEventListener("focus", back);
    };
  }, [receipts]);
  // What was touched here comes first; what the page asks beside it stands below.
  const all: Asked[] = [...items, ...askedOf(fresh.filter((q) => !items.some((item) => item.q.question === q.question)))];
  if (all.length === 0) return null;
  return (
    <section className="pg-conflict">
      {all.map((item) => (
        <AskedOne
          key={item.q.question}
          {...shown}
          {...around.current.get(item.q.question)}
          item={item}
          name={name}
          onIs={(is, more) => setItems((now) => marked(now.some((one) => one.q.question === item.q.question) ? now : [...now, item], item.q.question, is, more))}
          onTyped={(typed) => setItems((now) => [...typedIn(now.some((one) => one.q.question === item.q.question) ? now : [...now, item], item.q.question, typed)])}
          onRead={() => onChanged?.()}
        />
      ))}
    </section>
  );
}

const SUGGESTION = "sosia:suggestion/";
const aboutHref = (link: string): string => (link.startsWith(SUGGESTION) ? waitingCardHref(Number(link.slice(SUGGESTION.length))) : openOnTimelineHref(link));

/** "Start at Larkspur Maps", "End of Map developer at Larkspur Maps", "Printer at Ash Press": the name opens its page. */
function AboutLine({ about, ends }: { about: QuestionAbout; ends: QuestionData["ends"] }) {
  return (
    <>
      {questionAboutWords(ends, !about.at)}{" "}
      <a className="mo-link" href={aboutHref(about.link)}>
        {about.name}
      </a>
      {about.at ? ` at ${about.at}` : ""}
    </>
  );
}

/** What a question is about, in one line: Home stays short (rt-87), and a press opens it in its place. */
function AboutButton({ about, ends, onOpen }: { about: QuestionAbout; ends: QuestionData["ends"]; onOpen: () => void }) {
  return (
    <h3 className="home-q-line">
      <button type="button" className="mo-press" aria-expanded={false} onClick={onOpen}>
        <span>
          {questionAboutWords(ends, !about.at)} <b>{about.name}</b>
          {about.at ? ` at ${about.at}` : ""}
        </span>
        <span aria-hidden="true">＋</span>
      </button>
    </h3>
  );
}

const THREE = 3;
/** As many as Home ever speaks of; also what tells whether others wait after the three on the screen. */
export const ASKED_AT_MOST = 10;
export const readQuestions = (): Promise<OpenQuestionsReply> => getOpenQuestions(ASKED_AT_MOST);

export interface HomeQuestionsProps {
  /** What was read as Home opened; null when it could not be read. */
  first: OpenQuestionsReply | null;
  mirror: boolean;
  /** Another number: a paper was held, let go or forgotten, so read again. */
  again?: number;
  onOpenSource: (link: string, opener: HTMLElement) => void;
  onChanged?: () => void;
  /** How many are open, after each read. */
  onTotal?: (total: number) => void;
  onSessionEnded: () => void;
}

/** "Your sources disagree" on Home: three at a time, and nothing at all when nothing is asked. */
export function HomeQuestions({ first, mirror, again = 0, onOpenSource, onChanged, onTotal, onSessionEnded }: HomeQuestionsProps) {
  const [read, setRead] = useState(first);
  const [items, setItems] = useState<Asked<AskedQuestion>[]>(() => askedOf((first?.questions ?? []).slice(0, THREE)));
  const [failed, setFailed] = useState(first === null);
  const [dealing, setDealing] = useState(false);
  /** The helping whose first heading takes the focus as it comes. */
  const [focusOn, setFocusOn] = useState<number | null>(null);
  /** The one the owner opened last, or took back: it stands whole. */
  const [chosen, setChosen] = useState<string | null>(null);
  const pressed = useRef(false);
  const block = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const seq = useRef(0);
  const live = useRef(true);
  const deals = useRef(0);
  const hadFocus = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const reread = useCallback(
    async (next?: "three" | "asked") => {
      const mine = ++seq.current;
      if (next) setDealing(true);
      try {
        const now = await readQuestions();
        if (!live.current || mine !== seq.current) return;
        hadFocus.current = Boolean(block.current?.contains(document.activeElement));
        setRead(now);
        onTotal?.(now.total);
        setFailed(false);
        const deal = ++deals.current;
        if (next) setFocusOn(deal);
        setItems((was) => {
          const kept = readAgain(was, now.questions, now.total <= now.questions.length, now.said);
          // Nothing was said yet: the first three as they are now, so one whose paper was let go is back in its place.
          if (next !== "three" && kept.every((item) => item.is === "open")) {
            const three = now.questions.slice(0, THREE);
            const shown = three.map((q): Asked<AskedQuestion> => kept.find((item) => item.q.question === q.question) ?? { q, is: "open", deal });
            return [...shown, ...kept.filter((item) => item.typed && !three.some((q) => q.question === item.q.question))];
          }
          if (next !== "three") return kept;
          // What was put off and comes up again is asked once: its old receipt goes.
          const fresh = now.questions.filter((q) => !kept.some((item) => item.q.question === q.question && item.is !== "done")).slice(0, THREE);
          return [...kept.filter((item) => !fresh.some((q) => q.question === item.q.question)), ...askedOf(fresh, deal)];
        });
      } catch (error) {
        if (!live.current || mine !== seq.current) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        // What is on the screen stays. Only what the owner asked for says that it did not come.
        if (next) setFailed(true);
      } finally {
        if (live.current && mine === seq.current) setDealing(false);
      }
    },
    [onSessionEnded, onTotal],
  );

  // The records changed hands: other questions may be open there. What the owner typed and the receipts stay.
  useFollow(() => void reread(), failed);
  // Another window may have answered one meanwhile, or a paper here was held.
  useEffect(() => {
    const back = () => void reread();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [reread]);
  const seen = useRef(again);
  useEffect(() => {
    if (seen.current === again) return;
    seen.current = again;
    // A receipt may say what only the held paper said: it goes with the paper.
    setItems((now) => now.filter((item) => item.is === "open"));
    void reread();
  }, [again, reread]);

  // A question that closed under the keyboard leaves it at the block, or at the top of Home when that is gone too.
  useEffect(() => {
    if (!hadFocus.current) return;
    hadFocus.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    (heading.current ?? document.getElementById("home-h"))?.focus();
  }, [items, read]);

  const others = (read?.questions ?? []).filter((q) => !items.some((item) => item.q.question === q.question));
  const more = others.length > 0 || (read !== null && read.total > read.questions.length);
  const allSaid = items.length > 0 && items.every((item) => item.is === "done" || item.is === "gone");
  const enough = allSaid && more;
  const end = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // From the last receipt, never from somewhere else on Home.
    if (enough && block.current?.contains(document.activeElement)) end.current?.focus();
  }, [enough]);

  // One question stands whole: the chosen one while it waits; else the next after it that waits, or the first.
  const waits = (item: Asked) => item.is !== "done" && item.is !== "gone";
  const at = items.findIndex((item) => item.q.question === chosen);
  const whole = [...items.slice(Math.max(at, 0)), ...items].find(waits);
  const opens = whole?.q.question;
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    block.current?.querySelector<HTMLElement>(".home-q-one:not([hidden])[data-whole] .qb-h")?.focus();
  }, [opens]);

  if (items.length === 0 && !failed) return null;
  const retry = failed && (
    <div className="qb-err" role="alert">
      <p>{CARD_WORDS.couldNotReadQuestions}</p>
      <button type="button" className="btn mo-press" disabled={dealing} onClick={() => void reread(items.length ? "three" : "asked")}>
        {CARD_WORDS.tryAgain}
      </button>
    </div>
  );
  // Nothing was read: whether the sources disagree is not known, so no heading says that they do.
  if (items.length === 0) return <div className="home-q">{retry}</div>;
  return (
    <section ref={block} className="home-q" aria-labelledby="home-q-h">
      <h2 id="home-q-h" ref={heading} tabIndex={-1}>
        {CARD_WORDS.sourcesDisagree}
      </h2>
      {!allSaid && <p className="home-q-sub soft">{(read?.total ?? 0) > ASKED_AT_MOST ? CARD_WORDS.tenMatterMost : CARD_WORDS.threeAtATime}</p>}
      {items.map((item) => {
        // What was touched stays on the screen whatever is open. A question that is shut keeps what was typed in it.
        const shut = item.is === "open" && item !== whole;
        return (
          <Fragment key={`${item.deal}:${item.q.question}`}>
            {shut && (
              <AboutButton
                about={item.q.about}
                ends={item.q.ends}
                onOpen={() => {
                  pressed.current = true;
                  setChosen(item.q.question);
                }}
              />
            )}
            <div className="home-q-one" hidden={shut} data-whole={item === whole ? "" : undefined}>
              <AskedOne
                item={item}
                name={item.q.about.name}
                level={3}
                lineName={item.q.about.name}
                about={<AboutLine about={item.q.about} ends={item.q.ends} />}
                readOnly={mirror}
                focusOnMount={focusOn === item.deal && items.find((one) => one.deal === item.deal) === item}
                onOpenSource={onOpenSource}
                onIs={(is, more) => {
                  // The one that is answered is where the next is counted from; one taken back, or not saved, stands whole.
                  // Not once more when it is saved: the owner may have opened another meanwhile.
                  if (is !== "done") setChosen(item.q.question);
                  setItems((now) => marked(now, item.q.question, is, more));
                }}
                onTyped={(typed) => {
                  if (typed) setChosen(item.q.question);
                  setItems((now) => typedIn(now, item.q.question, typed) as Asked<AskedQuestion>[]);
                }}
                onRead={() => {
                  void reread();
                  onChanged?.();
                }}
                onSessionEnded={onSessionEnded}
              />
            </div>
          </Fragment>
        );
      })}
      {enough && (
        <div className="home-q-end mo-appear">
          <h3 ref={end} tabIndex={-1}>
            {CARD_WORDS.enoughForNow}
          </h3>
          <p className="soft">{CARD_WORDS.moreIfYouGoOn}</p>
          {retry || (
            <button type="button" className="btn btn-yes mo-press" disabled={dealing} onClick={() => {
                // Counted anew: one put off comes back at the end, and would else be the one that stands whole.
                setChosen(null);
                void reread("three");
              }}>
              {CARD_WORDS.nextThree}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
