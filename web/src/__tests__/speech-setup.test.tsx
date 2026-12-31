import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpeechSetup } from "../parts/SpeechSetup.tsx";
import * as api from "../api.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pendingStatus: api.SpeechSetupStatus = {
  ready: false,
  platform: "linux",
  arch: "x64",
  toolsDir: "/tmp/twin/tools",
  items: [
    {
      id: "whisper",
      name: "whisper.cpp (b5907, Linux x64 CPU)",
      url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-ubuntu-x64.tar.gz",
      source: "github.com/ggml-org/whisper.cpp",
      sizeBytes: 10_413_708,
      licence: "MIT",
      sha256: "a".repeat(64),
      installed: false,
    },
    {
      id: "model",
      name: "Whisper tiny speech model (ggml-tiny.bin)",
      url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
      source: "huggingface.co/ggerganov/whisper.cpp",
      sizeBytes: 77_691_713,
      licence: "MIT",
      sha256: "b".repeat(64),
      installed: false,
    },
  ],
  totalBytes: 88_105_421,
  manualSteps: [],
  notTried: null,
  running: false,
  stage: null,
  error: null,
};

describe("SpeechSetup", () => {
  it("shows what will be downloaded, from where, size, and licences, and starts only on click", async () => {
    vi.spyOn(api, "get").mockResolvedValue(pendingStatus);
    const sendSpy = vi.spyOn(api, "send").mockResolvedValue({ ...pendingStatus, ready: true, items: pendingStatus.items.map((i) => ({ ...i, installed: true })), totalBytes: 0 });

    render(<SpeechSetup ended={() => false} />);

    const button = await screen.findByRole("button", { name: "Set up writing out recordings" });
    expect(screen.getByText(/github\.com\/ggml-org\/whisper\.cpp/)).toBeTruthy();
    expect(screen.getByText(/huggingface\.co\/ggerganov\/whisper\.cpp/)).toBeTruthy();
    expect(screen.getByText(/84\.0 MB/)).toBeTruthy();
    expect(screen.getAllByText(/MIT/).length).toBeGreaterThan(0);
    expect(sendSpy).not.toHaveBeenCalled();

    fireEvent.click(button);
    await waitFor(() => expect(sendSpy).toHaveBeenCalledWith("POST", "/api/speech/setup"));
    expect(await screen.findByText(/Writing out recordings is set up on this computer\./)).toBeTruthy();
  });

  it("shows a plain error when checksum or connection fails", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      ...pendingStatus,
      error: "The download for Whisper tiny speech model did not match its expected checksum. Nothing was kept.",
    });

    render(<SpeechSetup ended={() => false} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/checksum/i);
    expect(alert.textContent).toMatch(/nothing was kept/i);
  });

  it("says plainly when the Windows path was not tried on a real Windows computer", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      ...pendingStatus,
      platform: "win32",
      notTried: "This Windows path has not been tried on a real Windows computer.",
    });

    render(<SpeechSetup ended={() => false} />);

    expect(await screen.findByText("This Windows path has not been tried on a real Windows computer.")).toBeTruthy();
  });
});
