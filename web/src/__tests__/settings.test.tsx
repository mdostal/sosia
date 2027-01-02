// Settings: who thinks with your twin (story ap-04). Every model and key is made up.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Settings } from "../screens/Settings.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const KEY = "made-up-key-for-a-window-test";
const nothing = { model: null, here: { ollama: { running: false, address: "http://127.0.0.1:11434", models: [] }, claude: { installed: false, signedIn: false } } };
const withOllama = { model: null, here: { ollama: { running: true, address: "http://127.0.0.1:11434", models: ["made-up-small:1b", "made-up-large:8b", "made-up-code:3b"] }, claude: { installed: false, signedIn: false } } };
const view = (extra: Record<string, unknown>) => ({ provider: "anthropic", model: "made-up-sonnet", address: null, hasKey: true, online: true, to: "Anthropic", sends: "What your twin finds for a question is sent to Anthropic; held pieces never are.", ...extra });

const option = (name: RegExp) => screen.findByRole("button", { name });

const withClaude = (claude: { installed: boolean; signedIn: boolean }) => ({ ...nothing, here: { ...nothing.here, claude } });
const claudeView = view({ provider: "claude", model: "default", hasKey: false, online: true, to: "Anthropic" });

describe("settings: the owner's claude command (ap-24)", () => {
  it("offers the claude command the owner signed in to, and saves it without a key", async () => {
    const { calls } = fakeServer({
      "/api/model": (_url, init): Reply => (init.method === "PUT" ? { body: { model: claudeView } } : { body: withClaude({ installed: true, signedIn: true }) }),
    });
    render(<Settings onSessionEnded={() => {}} />);
    const claude = await option(/Claude on this computer/);
    expect(claude.textContent).toMatch(/you are signed in/);
    // Ready and nothing chosen: first in the list, with its button already there.
    expect(claude.getAttribute("aria-pressed")).toBe("true");
    expect(claude.parentElement!.firstElementChild).toBe(claude);
    const form = screen.getByRole("form", { name: "Claude on this computer" });
    expect(within(form).queryByLabelText(/key/i)).toBeNull();
    expect(form.textContent).toMatch(/never sees your sign-in/);
    expect(form.textContent).toMatch(/sent to Anthropic/);
    expect(form.textContent).toMatch(/never a neighbour or a caller/);
    expect(calls.filter((c) => c.init.method === "PUT")).toHaveLength(0);
    await userEvent.click(within(form).getByRole("button", { name: "Use Claude" }));
    const put = calls.find((c) => c.init.method === "PUT")!;
    expect(JSON.parse(String(put.init.body))).toEqual({ provider: "claude", model: "default" });
    expect((await screen.findByRole("group", { name: "In use" })).textContent).toMatch(/your claude command, at Anthropic/);
    expect((await option(/Claude on this computer/)).textContent).toMatch(/In use/);
  });

  it("when claude is not signed in, says to run claude and sign in there, and offers no sign-in of its own", async () => {
    const { calls } = fakeServer({ "/api/model": { body: withClaude({ installed: true, signedIn: false }) } });
    render(<Settings onSessionEnded={() => {}} />);
    const claude = await option(/Claude on this computer/);
    expect(claude.textContent).toMatch(/not signed in/);
    await userEvent.click(claude);
    const group = screen.getByRole("group", { name: "Claude on this computer" });
    expect(group.textContent).toMatch(/Run claude in a terminal and sign in there/);
    expect(within(group).queryByRole("button")).toBeNull();
    expect(within(group).queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("form", { name: "Claude on this computer" })).toBeNull();
    expect(calls.some((c) => c.init.method === "PUT")).toBe(false);
  });

  it("when there is no claude command, says so and points to the other choices", async () => {
    fakeServer({ "/api/model": { body: nothing } });
    render(<Settings onSessionEnded={() => {}} />);
    const claude = await option(/Claude on this computer/);
    expect(claude.textContent).toMatch(/Not found on this computer/);
    await userEvent.click(claude);
    expect(screen.getByRole("group", { name: "Claude on this computer" }).textContent).toMatch(/Ollama or your own key/);
  });
});

describe("settings", () => {
  it("with nothing set up, says what can be used and how to get it", async () => {
    fakeServer({ "/api/model": { body: nothing } });
    render(<Settings onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Who thinks with your twin" })).toBeTruthy();
    expect(screen.getByText(/No model is chosen yet/).textContent).toMatch(/Search and your records work without one/);
    const ollama = await option(/Ollama/);
    expect(ollama.getAttribute("aria-pressed")).toBe("false");
    expect(ollama.textContent).toMatch(/Not running/);
    await userEvent.click(ollama);
    expect(ollama.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("group", { name: "Ollama" }).textContent).toMatch(/ollama\.com/);
    const own = await option(/Your own key/);
    expect(own.textContent).toMatch(/Anthropic, OpenAI, Google or another address/);
    await userEvent.click(own);
    const form = screen.getByRole("form", { name: "Your own key" });
    expect(form.textContent).toMatch(/console\.anthropic\.com/);
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "openai");
    expect(form.textContent).toMatch(/platform\.openai\.com/);
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "google");
    expect(form.textContent).toMatch(/aistudio\.google\.com/);
  });

  it("draws where the twin's data goes: what stays here, and where the chosen model is", async () => {
    fakeServer({ "/api/model": { body: nothing } });
    const { unmount } = render(<Settings onSessionEnded={() => {}} />);
    const flow = await screen.findByRole("figure", { name: "Where your twin's data goes" });
    expect(flow.textContent).toMatch(/On this computer/);
    expect(flow.textContent).toMatch(/Held pieces never/);
    expect(flow.textContent).toMatch(/None chosen yet, so nothing is sent/);
    expect(flow.textContent).toContain("Chosen under Who may see it.");
    expect(within(flow).queryAllByRole("link")).toHaveLength(0);
    unmount();

    fakeServer({ "/api/model": { body: { ...nothing, model: view({}) } } });
    const online = render(<Settings onSessionEnded={() => {}} />);
    expect((await screen.findByRole("figure", { name: "Where your twin's data goes" })).textContent).toMatch(/made-up-sonnet, at Anthropic\. It leaves this computer\./);
    online.unmount();

    fakeServer({ "/api/model": { body: { ...withOllama, model: view({ provider: "ollama", model: "made-up-small:1b", hasKey: false, online: false, to: "this computer", sends: null }) } } });
    render(<Settings onSessionEnded={() => {}} />);
    expect((await screen.findByRole("figure", { name: "Where your twin's data goes" })).textContent).toMatch(/made-up-small:1b, on this computer\. Nothing leaves it\./);
  });

  it("never offers a sign-in to Claude or ChatGPT", async () => {
    fakeServer({ "/api/model": { body: nothing } });
    render(<Settings onSessionEnded={() => {}} />);
    await option(/Your own key/);
    expect(document.body.textContent).not.toMatch(/sign in|log in|ChatGPT/i);
  });

  it("offers a running Ollama's models without a key, and sends nothing until the owner uses one", async () => {
    const { calls } = fakeServer({
      "/api/model": (_url, init): Reply =>
        init.method === "PUT" ? { body: { model: view({ provider: "ollama", model: JSON.parse(String(init.body)).model, address: "http://127.0.0.1:11434", hasKey: false, online: false, to: "this computer", sends: null }) } } : { body: withOllama },
    });
    render(<Settings onSessionEnded={() => {}} />);
    const ollama = await option(/Ollama/);
    expect(ollama.textContent).toMatch(/Found, 3 models\. Nothing leaves this computer\./);
    await userEvent.click(ollama);
    const form = screen.getByRole("form", { name: "Ollama" });
    expect(within(form).queryByLabelText(/key/i)).toBeNull();
    await userEvent.selectOptions(within(form).getByLabelText("Model"), "made-up-large:8b");
    const model = () => calls.filter((c) => c.url.pathname === "/api/model");
    expect(model().map((c) => c.init.method ?? "GET")).toEqual(["GET"]);
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    expect(await screen.findByText(/In use:/)).toBeTruthy();
    expect(model().map((c) => c.init.method ?? "GET")).toEqual(["GET", "PUT"]);
    expect(JSON.parse(String(model()[1]!.init.body))).toEqual({ provider: "ollama", model: "made-up-large:8b" });
    expect(screen.getByRole("group", { name: "In use" }).textContent).not.toMatch(/is sent to/);
  });

  it("says in one sentence what an online model gets, before and after it is saved", async () => {
    const { calls } = fakeServer({ "/api/model": (_url, init): Reply => (init.method === "PUT" ? { body: { model: view({ provider: "openai", model: "made-up-gpt", to: "OpenAI", sends: "What your twin finds for a question is sent to OpenAI; held pieces never are." }) } } : { body: nothing }) });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await option(/Your own key/));
    const form = screen.getByRole("form", { name: "Your own key" });
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "openai");
    expect(within(form).getByText("What your twin finds for a question is sent to OpenAI; held pieces never are.")).toBeTruthy();
    await userEvent.type(within(form).getByLabelText("Model"), "made-up-gpt");
    const key = within(form).getByLabelText("Your key") as HTMLInputElement;
    expect(key.type).toBe("password");
    await userEvent.type(key, KEY);
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    const inUse = await screen.findByRole("group", { name: "In use" });
    expect(inUse.textContent).toMatch(/sent to OpenAI; held pieces never are\./);
    expect(JSON.parse(String(calls.filter((c) => c.url.pathname === "/api/model")[1]!.init.body))).toEqual({ provider: "openai", model: "made-up-gpt", key: KEY });
    // The key leaves the field once saved, and the page never shows it.
    expect(key.value).toBe("");
    expect(document.body.textContent).not.toContain(KEY);
  });

  it("names the host of another address, and nobody for one on this computer", async () => {
    fakeServer({ "/api/model": { body: nothing } });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await option(/Your own key/));
    const form = screen.getByRole("form", { name: "Your own key" });
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "address");
    const address = within(form).getByLabelText("Address");
    await userEvent.type(address, "https://models.example.org/v1");
    expect(within(form).getByText(/sent to models\.example\.org; held pieces never are\./)).toBeTruthy();
    await userEvent.clear(address);
    await userEvent.type(address, "http://127.0.0.1:8080/v1");
    expect(within(form).queryByText(/is sent to/)).toBeNull();
  });

  it("shows the server's refusal of an address without https", async () => {
    fakeServer({
      "/api/model": (_url, init): Reply =>
        init.method === "PUT" ? { status: 400, body: { error: { code: "bad_request", message: "An address on another computer must start with https://, so the key and what is sent cannot be read on the way." } } } : { body: nothing },
    });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await option(/Your own key/));
    const form = screen.getByRole("form", { name: "Your own key" });
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "address");
    await userEvent.type(within(form).getByLabelText("Model"), "m");
    await userEvent.type(within(form).getByLabelText("Address"), "http://models.example.org/v1");
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/must start with https/);
  });

  it("says a kept key stays only for the same company", async () => {
    fakeServer({ "/api/model": { body: { ...nothing, model: view({}) } } });
    render(<Settings onSessionEnded={() => {}} />);
    const own = await option(/Your own key/);
    expect(own.getAttribute("aria-pressed")).toBe("true");
    expect(own.textContent).toMatch(/In use/);
    const form = screen.getByRole("form", { name: "Your own key" });
    expect(form.textContent).toMatch(/A key is kept for this one/);
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "google");
    expect(form.textContent).not.toMatch(/A key is kept/);
  });

  // PANT-4636. The window gets names from Portunus and sends one back; there is no value to show or to keep.
  it("takes a key from Portunus by its name", async () => {
    const mine = view({ provider: "openai", model: "made-up-gpt", to: "OpenAI", keyFrom: "made-up-openai" });
    const { calls } = fakeServer({
      "/api/model": (_url, init): Reply => (init.method === "PUT" ? { body: { model: mine } } : { body: { ...nothing, here: { ...nothing.here, portunus: true } } }),
      "/api/model/keys": (url): Reply => ({ body: { keys: String(url).includes("openai") ? [{ name: "made-up-openai", about: "For the made-up shop", provider: "openai" }] : [] } }),
    });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await option(/Your own key/));
    const form = screen.getByRole("form", { name: "Your own key" });
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "openai");
    await userEvent.type(within(form).getByLabelText("Model"), "made-up-gpt");
    await userEvent.click(within(form).getByRole("button", { name: "Use a key from Portunus" }));
    // Looks for the company by itself. Enter in the search looks again and saves nothing.
    const search = within(form).getByLabelText("Look for a key in Portunus");
    expect((search as HTMLInputElement).value).toBe("openai");
    await userEvent.clear(search);
    await userEvent.type(search, "nothing like it{Enter}");
    expect(await within(form).findByText(/Portunus has no key like that/)).toBeTruthy();
    expect(calls.some((c) => c.init.method === "PUT")).toBe(false);
    await userEvent.clear(search);
    await userEvent.type(search, "openai{Enter}");
    await userEvent.click(await within(form).findByRole("button", { name: /made-up-openai/ }));
    expect(within(form).queryByLabelText("Your key", { selector: "input" })).toBeNull();
    expect(form.textContent).toMatch(/Sosia keeps this name only/);
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    const put = calls.find((c) => c.init.method === "PUT")!;
    expect(JSON.parse(String(put.init.body))).toEqual({ provider: "openai", model: "made-up-gpt", keyFrom: "made-up-openai" });
    // Another company does not get this name; coming back shows it again.
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "google");
    expect(within(form).getByLabelText("Your key", { selector: "input" })).toBeTruthy();
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "openai");
    expect(form.textContent).toMatch(/The key made-up-openai from Portunus/);
  });

  it("a key from Portunus stays with the address it was chosen for, and can be let go", async () => {
    const mine = view({ provider: "address", model: "m", to: "models.example.test", address: "https://models.example.test/v1", keyFrom: "made-up-key" });
    const { calls } = fakeServer({ "/api/model": (_url, init): Reply => (init.method === "PUT" ? { body: { model: mine } } : { body: { ...nothing, model: mine, here: { ...nothing.here, portunus: true } } }) });
    render(<Settings onSessionEnded={() => {}} />);
    const form = await screen.findByRole("form", { name: "Your own key" });
    const address = within(form).getByLabelText("Address");
    expect(form.textContent).toMatch(/The key made-up-key from Portunus/);
    await userEvent.clear(address);
    await userEvent.type(address, "https://elsewhere.example.test/v1");
    expect(form.textContent).not.toMatch(/made-up-key/);
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "openai");
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "address");
    expect(form.textContent).not.toMatch(/made-up-key/);
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    expect(JSON.parse(String(calls.find((c) => c.init.method === "PUT")!.init.body))).toEqual({ provider: "address", model: "m", address: "https://elsewhere.example.test/v1", keyFrom: null });
  });

  it("moves the focus along in the key picker, and Escape or Close puts it away", async () => {
    fakeServer({
      "/api/model": { body: { ...nothing, here: { ...nothing.here, portunus: true } } },
      "/api/model/keys": { body: { keys: [{ name: "made-up-openai", about: "", provider: "" }] } },
    });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await option(/Your own key/));
    const form = screen.getByRole("form", { name: "Your own key" });
    const offer = () => within(form).getByRole("button", { name: "Use a key from Portunus" });
    await userEvent.click(offer());
    expect(document.activeElement).toBe(within(form).getByLabelText("Look for a key in Portunus"));
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(offer());
    await userEvent.click(offer());
    await userEvent.click(within(form).getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(offer());
    await userEvent.selectOptions(within(form).getByLabelText("Who"), "address");
    await userEvent.click(offer());
    expect(within(form).queryByRole("list", { name: "Found in Portunus" })).toBeNull();
    await userEvent.keyboard("made{Enter}");
    await userEvent.click(await within(form).findByRole("button", { name: /made-up-openai/ }));
    const typeOne = within(form).getByRole("button", { name: "Type a key instead" });
    expect(document.activeElement).toBe(typeOne);
    await userEvent.click(typeOne);
    expect(document.activeElement).toBe(within(form).getByLabelText("Key, if it needs one"));
  });

  it("without Portunus the key field is as it was", async () => {
    fakeServer({ "/api/model": { body: nothing } });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await option(/Your own key/));
    expect(screen.getByLabelText("Your key")).toBeTruthy();
    expect(screen.queryByText(/Portunus/)).toBeNull();
  });

  it("gives each failure of a try its own message", async () => {
    const failures = [
      { code: "bad_key", message: "The key was refused by Anthropic." },
      { code: "offline", message: "Sosia could not reach Anthropic." },
      { code: "too_many", message: "Anthropic says there were too many requests." },
      { code: "model_not_running", message: "Ollama does not answer on this computer." },
    ];
    let at = 0;
    fakeServer({ "/api/model": { body: { ...nothing, model: view({}) } }, "/api/model/try": () => ({ body: { ok: false, error: failures[at++] } }) });
    render(<Settings onSessionEnded={() => {}} />);
    const tryIt = await screen.findByRole("button", { name: "Try it" });
    for (const failure of failures) {
      await userEvent.click(tryIt);
      const alert = await screen.findByText(failure.message);
      expect(alert.getAttribute("data-code")).toBe(failure.code);
    }
  });

  // PANT-4064: a refused key stayed on screen under Ollama after Ollama was saved.
  it("drops the last try's result when another model is saved", async () => {
    const ollamaView = view({ provider: "ollama", model: "made-up-large:8b", address: "http://127.0.0.1:11434", hasKey: false, online: false, to: "this computer", sends: undefined });
    fakeServer({
      "/api/model": (_url, init): Reply => (init.method === "PUT" ? { body: { model: ollamaView } } : { body: { ...withOllama, model: view({ provider: "address", model: "made-up-chat", address: "https://models.example.test/v1", to: "models.example.test" }) } }),
      "/api/model/try": { body: { ok: false, error: { code: "bad_key", message: "The key was refused by models.example.test." } } },
    });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Try it" }));
    expect(await screen.findByText(/The key was refused/)).toBeTruthy();
    await userEvent.click(await option(/Ollama/));
    const form = screen.getByRole("form", { name: "Ollama" });
    await userEvent.selectOptions(within(form).getByLabelText("Model"), "made-up-large:8b");
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    expect((await screen.findByRole("group", { name: "In use" })).textContent).toMatch(/made-up-large:8b/);
    expect(screen.queryByText(/The key was refused/)).toBeNull();
  });

  it("says when the model answered", async () => {
    fakeServer({ "/api/model": { body: { ...nothing, model: view({}) } }, "/api/model/try": { body: { ok: true, model: "made-up-sonnet" } } });
    render(<Settings onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Try it" }));
    expect(await screen.findByText(/It answered/)).toBeTruthy();
  });

  it("offers Heimdall when it runs here and can carry a request, without a provider key", async () => {
    const heimdall = { running: true, offered: true, available: true, tokenRequired: true, address: "http://127.0.0.1:4870/v1" };
    const { calls } = fakeServer({
      "/api/model": (_url, init): Reply =>
        init.method === "PUT"
          ? { body: { model: view({ provider: "heimdall", model: "auto", address: heimdall.address, hasKey: true, to: "Heimdall", sends: "What your twin finds for a question is sent through Heimdall to the company of whichever of your plans it picks; held pieces never are." }) } }
          : { body: { ...nothing, here: { ...nothing.here, heimdall } } },
      "/api/model/try": { body: { ok: true, model: "made-up-plan-b" } },
    });
    render(<Settings onSessionEnded={() => {}} />);
    const option_ = await option(/Heimdall/);
    expect(option_.textContent).toMatch(/your plans/i);
    await userEvent.click(option_);
    const form = screen.getByRole("form", { name: "Heimdall" });
    expect(within(form).queryByLabelText(/^Your key$/)).toBeNull();
    expect(form.textContent).toMatch(/Sosia never reads Heimdall/);
    await userEvent.type(within(form).getByLabelText(/app token/i), "made-up-app-for-a-window-test");
    const model = () => calls.filter((c) => c.url.pathname === "/api/model");
    expect(model().map((c) => c.init.method ?? "GET")).toEqual(["GET"]);
    await userEvent.click(within(form).getByRole("button", { name: "Use this model" }));
    expect(await screen.findByText(/In use:/)).toBeTruthy();
    expect(JSON.parse(String(model()[1]!.init.body))).toEqual({ provider: "heimdall", model: "auto", address: heimdall.address, key: "made-up-app-for-a-window-test" });
    await userEvent.click(screen.getByRole("button", { name: "Try it" }));
    expect((await screen.findByText(/It answered/)).textContent).toMatch(/made-up-plan-b/);
  });

  it("does not offer an older Heimdall, or none, and nothing breaks", async () => {
    for (const here of [nothing.here, { ...nothing.here, heimdall: { running: true, offered: false, available: false, tokenRequired: false, address: null } }]) {
      fakeServer({ "/api/model": { body: { model: null, here } } });
      const { unmount } = render(<Settings onSessionEnded={() => {}} />);
      await option(/Your own key/);
      expect(screen.queryByRole("button", { name: /Heimdall/ })).toBeNull();
      unmount();
    }
  });

  it("hands a closed window back", async () => {
    fakeServer({ "/api/model": { status: 401, body: { error: { code: "session_ended", message: "x" } } } });
    const ended = vi.fn();
    render(<Settings onSessionEnded={ended} />);
    await vi.waitFor(() => expect(ended).toHaveBeenCalled());
  });
});

describe("settings: how cards are shown (vt-06)", () => {
  const voice = (now: { round: unknown; waiting: number }, items: unknown[] = []) => {
    let style = "hand";
    return fakeServer({
      "/api/model": { body: nothing },
      "/api/voice/round": { body: now },
      "/api/voice/earlier": { body: { items } },
      "/api/voice/style": (_url, init): Reply => {
        if (init.method === "PUT") style = (JSON.parse(String(init.body)) as { style: string }).style;
        return { body: { style } };
      },
    });
  };

  it("offers four ways, hand of cards first and in use, and saves a new one for the next round", async () => {
    const { calls } = voice({ round: null, waiting: 5 });
    render(<Settings section="cards-shown" onSessionEnded={() => {}} />);
    const group = await screen.findByRole("group", { name: "How cards are shown" });
    const names = within(group).getAllByRole("button").map((b) => b.querySelector("b")!.textContent);
    expect(names).toEqual(["Hand of cards", "Both on one card", "One card yes or no", "Mix it up"]);
    expect(within(group).getByRole("button", { name: /Hand of cards/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(group).getByRole("button", { name: /Mix it up/ }).textContent).toMatch(/A different way each round/);
    await userEvent.click(within(group).getByRole("button", { name: /Mix it up/ }));
    const put = calls.find((c) => c.url.pathname === "/api/voice/style" && c.init.method === "PUT")!;
    expect(JSON.parse(String(put.init.body))).toEqual({ style: "mix" });
    expect(within(group).getByRole("button", { name: /Mix it up/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(group).getByRole("button", { name: /Hand of cards/ }).getAttribute("aria-pressed")).toBe("false");
    expect((await screen.findByRole("status")).textContent).toMatch(/next round/);
  });

  it("is there after every card is answered, so the way can still change", async () => {
    voice({ round: null, waiting: 0 }, [{ card: 1 }]);
    render(<Settings section="cards-shown" onSessionEnded={() => {}} />);
    expect(await screen.findByRole("group", { name: "How cards are shown" })).toBeTruthy();
  });

  it("with no cards, says nothing about cards", async () => {
    const { calls } = voice({ round: null, waiting: 0 });
    render(<Settings section="cards-shown" onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 2, name: "Your sides" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("heading", { name: "How cards are shown" })).toBeNull();
    expect(calls.some((c) => c.url.pathname === "/api/voice/style")).toBe(false);
  });
});

describe("settings: light and dark (PANT-4406)", () => {
  const themed = (start: string, refuse = false) => {
    let theme = start;
    return fakeServer({
      "/api/model": { body: nothing },
      "/api/backup/automatic": { body: { destination: "/made-up/backups", lastSuccess: null, lastFile: null, error: null, warning: null } },
      "/api/theme": (_url, init): Reply => {
        if (init.method !== "PUT") return { body: { theme } };
        if (refuse) return { status: 400, body: { error: { code: "bad_input", message: "Choose system, light or dark." } } };
        theme = (JSON.parse(String(init.body)) as { theme: string }).theme;
        return { body: { theme } };
      },
    });
  };
  afterEach(() => delete document.documentElement.dataset.theme);

  it("offers system, light and dark, shows the one kept in the twin, and switches the window at once", async () => {
    const { calls } = themed("light");
    render(<Settings section="light-and-dark" onSessionEnded={() => {}} />);
    const group = await screen.findByRole("group", { name: "Light and dark" });
    const names = within(group).getAllByRole("button").map((b) => b.querySelector("b")!.textContent);
    expect(names).toEqual(["System", "Light", "Dark"]);
    expect(within(group).getByRole("button", { name: /^Light/ }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(within(group).getByRole("button", { name: /^Dark/ }));
    const put = calls.find((c) => c.url.pathname === "/api/theme" && c.init.method === "PUT")!;
    expect(JSON.parse(String(put.init.body))).toEqual({ theme: "dark" });
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
    expect(within(group).getByRole("button", { name: /^Dark/ }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(within(group).getByRole("button", { name: /^System/ }));
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBeUndefined());
  });

  it("says when the choice could not be kept, and leaves the window as it was", async () => {
    themed("system", true);
    render(<Settings section="light-and-dark" onSessionEnded={() => {}} />);
    const group = await screen.findByRole("group", { name: "Light and dark" });
    await userEvent.click(within(group).getByRole("button", { name: /^Dark/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/system, light or dark/);
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(within(group).getByRole("button", { name: /^System/ }).getAttribute("aria-pressed")).toBe("true");
  });
});

it("shows the breaking change and agrees to the displayed version only", async () => {
  const { calls } = fakeServer({
    "/api/model": { body: nothing },
    "/api/update": (_, init) => ({ body: init.method === "POST" ? { on: true, say: "Installed." } : {
      on: true, waiting: true, offer: {
        version: "9.0.0", kind: "breaking", summary: "Demo check.",
        changes: ["Demo check.", "Demo search is faster.", "Demo opens faster."],
        breaks: [{ plain: "New format" }],
      },
    } }),
  });
  render(<Settings section="updates" onSessionEnded={() => {}} />);
  await screen.findByText("New format");
  const updates = within(screen.getByRole("region", { name: "Updates" }));
  expect(updates.getByText("9.0.0, breaking. Demo check.")).toBeTruthy();
  expect(within(updates.getByRole("list")).getAllByRole("listitem").map(item => item.textContent))
    .toEqual(["Demo search is faster.", "Demo opens faster."]);
  expect(calls.some(c => c.init.method === "POST")).toBe(false);
  await userEvent.click(await option(/Install this update/));
  await screen.findByText("Installed.");
  expect(JSON.parse(String(calls.find(c => c.init.method === "POST")?.init.body))).toEqual({ agree: true, version: "9.0.0" });
});

it("shows a summary-only update without an empty list", async () => {
  fakeServer({
    "/api/model": { body: nothing },
    "/api/update": { body: { on: true, offer: {
      version: "9.0.0", kind: "easy", summary: "Demo check.", changes: ["Demo check."], breaks: [],
    } } },
  });
  render(<Settings section="updates" onSessionEnded={() => {}} />);
  await screen.findByText("9.0.0, easy. Demo check.");
  expect(within(screen.getByRole("region", { name: "Updates" })).queryByRole("list")).toBeNull();
});


it("looks now and offers a restart only for a supported installed release", async () => {
  const { calls } = fakeServer({
    "/api/model": { body: nothing },
    "/api/update": (_, init) => ({ body: init.method === "POST" ? {
      on: true, installed: true, restartAvailable: true, say: "Restart to use 9.0.0",
      offer: { version: "9.0.0", kind: "easy", summary: "Demo check.", changes: [], breaks: [] },
    } : { on: true, say: "Up to date." } }),
  });
  render(<Settings section="updates" onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: "Look now" }));
  expect(JSON.parse(String(calls.find(c => c.init.method === "POST")?.init.body))).toEqual({ look: true });
  await userEvent.click(await screen.findByRole("button", { name: "Restart to use 9.0.0" }));
  expect(calls.filter(c => c.init.method === "POST").map(c => JSON.parse(String(c.init.body)))).toEqual([{ look: true }, { restart: true }]);
});

// PANT-4638: the app's file was moved. The page said "Restarting Sosia…" until its next look, 30 seconds later.
it("says within two seconds that a restart did not happen, and why", async () => {
  let looks = 0;
  const ready = { on: true, installed: true, restartAvailable: true, say: "Restart to use 9.0.0", package: "appimage", offer: { version: "9.0.0", kind: "easy", summary: "Demo check.", changes: [], breaks: [] } };
  let pressed = false;
  fakeServer({
    "/api/model": { body: nothing },
    "/api/update": (_, init): Reply => {
      if (init.method === "POST") { pressed = true; return { body: { ...ready, say: "Restarting Sosia…" } }; }
      if (pressed) looks++;
      return { body: pressed ? { ...ready, how: "Sosia did not restart: its file is not where it was when it started." } : ready };
    },
  });
  render(<Settings section="updates" onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: "Restart to use 9.0.0" }));
  expect(await screen.findByText("Restarting Sosia…")).toBeTruthy();
  expect(await screen.findByText(/did not restart/, {}, { timeout: 2000 })).toBeTruthy();
  expect(looks).toBe(1);
});

describe("settings in groups (rt-87)", () => {
  const routes = {
    "/api/model": { body: nothing },
    "/api/sides": { body: { sides: [], waiting: 0 } },
    "/api/voice/round": { body: { round: null, waiting: 1 } },
    "/api/voice/earlier": { body: { items: [] } },
    "/api/voice/style": { body: { style: "hand" } },
    "/api/theme": { body: { theme: "system" } },
    "/api/update": { body: { on: true, looked: true, say: "Sosia is up to date.", package: "none" } },
    "/api/desktop": { body: { home: "/made-up/twin", override: false } },
    "/api/devices": { body: { on: false, address: null, devices: [] } },
    "/api/backup/automatic": { body: { destination: "/made-up/backups", lastSuccess: null, lastFile: null, error: null, warning: null } },
    "/api/upgrade/back": { body: { goneBack: null, report: { to: 8, snapshot: "twin.db.before-format-8-2027-01-04T12-00-00Z", installVersion: "0.13.0", lost: { yeses: 1, automatic: 0, ties: 0, noes: 0, added: 0, recordings: 0, heldRecordings: 0, holds: 0 } }, version: "0.14.0" } },
    "/api/status": { body: { twin: { mode: "own" } } },
    "/api/auto": { body: { enabled: true, level: "careful", offSince: null, passes: [], lines: [], total: 0 } },
    "/api/auto/look": { body: { enabled: true, level: "careful", open: true, counts: { take: 0, conflicts: 0, oneSource: 0, undone: 0, other: 0, openDates: 0 }, countsByKind: {}, wideWouldAdd: 0, examples: [] } },
  };
  const phone = (is: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: is, addEventListener: () => {}, removeEventListener: () => {} }));
  /** Each part: its heading, and the sentence that said what it is for before the groups. */
  const PARTS: Array<[string, string, string | RegExp]> = [
    ["who", "Who thinks with your twin", "What the twin finds for a question is sent to the one you pick. Held pieces never are."],
    ["your-sides", "Your sides", "Skills cross between them. Pieces only with your yes."],
    ["cards-shown", "How cards are shown", "For the cards about how you sound. A round in progress keeps its way."],
    ["who-may-see", "Who may see it", "What a neighbour, an agent or anybody but you may see. New pieces are private."],
    ["public-copy", "Public copy", "A file with only what you made public, for a website. Your twin stays here."],
    ["neighbours", "Neighbours", "Other programs that may ask your twin, such as a job finder or a receptionist. None is needed."],
    ["automatic-backups", "Automatic backups", /^Sosia makes a copy of a twin of its own once a day/],
    ["back-up", "Back up and move", /^Everything your twin holds goes in one file/],
    ["light-and-dark", "Light and dark", "Kept with your twin, so it stays the same at every start."],
    ["updates", "Updates", "Sosia is up to date."],
    ["desktop", "On this computer", /made-up\/twin/],
    ["opening-again", "The opening film", "The short film Sosia opened with the first time. It plays only when you ask."],
  ];

  for (const small of [false, true]) {
    it.each(PARTS)(`#%s opens its group with the focus on its heading, ${small ? "on a phone" : "on a wide window"}`, async (id, name, says) => {
      phone(small);
      fakeServer(routes);
      render(<Settings section={id} onSessionEnded={() => {}} />);
      await waitFor(() => expect(document.activeElement?.textContent).toBe(name));
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name }));
      expect((await screen.findAllByText(says)).length).toBeGreaterThan(0);
      // One group at a time; on a phone the other groups are one press away.
      expect(screen.queryAllByRole("navigation", { name: "Settings" })).toHaveLength(small ? 0 : 1);
    });
  }

  it("a part that is not here leaves the focus on the title", async () => {
    fakeServer({ ...routes, "/api/voice/round": { body: { round: null, waiting: 0 } } });
    render(<Settings section="cards-shown" onSessionEnded={() => {}} />);
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Settings"), { timeout: 3000 });
  });

  it("takes the focus from nobody who has moved on", async () => {
    let answer: (reply: Reply) => void = () => {};
    fakeServer({ ...routes, "/api/theme": () => new Promise<Reply>((done) => (answer = done)) });
    render(<Settings section="light-and-dark" onSessionEnded={() => {}} />);
    const film = await screen.findByRole("button", { name: "Play the opening again" });
    film.focus();
    await act(async () => answer({ body: { theme: "dark" } }));
    await screen.findByRole("heading", { name: "Light and dark" });
    expect(document.activeElement).toBe(film);
  });

  it("on a phone the groups are the page, a group is opened with the focus on its name, and Back returns to its line", async () => {
    phone(true);
    fakeServer(routes);
    const at = (props: object) => <Settings onSessionEnded={() => {}} {...props} />;
    const { rerender } = render(at({}));
    const groups = within(screen.getByRole("navigation", { name: "Settings" })).getAllByRole("link");
    expect(groups.map((link) => link.querySelector("b")!.textContent)).toEqual(["Who thinks", "You", "Who may see it", "Your records", "This app"]);
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
    expect(groups[1]!.getAttribute("href")).toBe("#/settings?group=you");
    rerender(at({ group: "you" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "You" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Your sides" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("#/settings");
    rerender(at({}));
    expect(document.activeElement?.getAttribute("data-group")).toBe("you");
  });

  it("on a phone Escape closes the group, and on a wide window it does nothing", async () => {
    fakeServer(routes);
    for (const small of [true, false]) {
      phone(small);
      location.hash = "#/settings?group=see";
      const { unmount } = render(<Settings group="see" onSessionEnded={() => {}} />);
      screen.getByRole("link", { name: "Choose who may see what" }).focus();
      await userEvent.keyboard("{Escape}");
      expect(location.hash).toBe(small ? "#/settings" : "#/settings?group=see");
      unmount();
    }
    location.hash = "";
  });

  it("on a wide window the open group is marked, and keeps the focus on its line", () => {
    fakeServer(routes);
    const { rerender } = render(<Settings onSessionEnded={() => {}} />);
    const current = () => document.querySelector('.set-groups [aria-current="page"]')?.getAttribute("data-group");
    expect(current()).toBe("who");
    const link = screen.getByRole("link", { name: /This app/ });
    link.focus();
    rerender(<Settings group="app" onSessionEnded={() => {}} />);
    expect(current()).toBe("app");
    expect(document.activeElement).toBe(link);
  });

  it("opens the other groups when who thinks cannot be read", async () => {
    fakeServer({ ...routes, "/api/model": { status: 500, body: { error: { code: "internal", message: "Something went wrong in Sosia." } } } });
    const { rerender } = render(<Settings onSessionEnded={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong in Sosia.");
    rerender(<Settings group="you" onSessionEnded={() => {}} />);
    expect(await screen.findByText("No side yet. Work, a hobby and private life can each be one.")).toBeTruthy();
  });
});
