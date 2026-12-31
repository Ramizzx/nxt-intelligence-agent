"use client";

import { useEffect, useRef, useState } from "react";
import { Headphones, Pause, Play, Square } from "lucide-react";
import type { Locale } from "@/lib/reading";

type Playback = "idle" | "playing" | "paused";

export function AudioBriefing({ script, locale }: { script: string; locale: Locale }) {
  const [playback, setPlayback] = useState<Playback>("idle");
  const [message, setMessage] = useState("");
  const active = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(
    () => () => {
      if (active.current) {
        active.current = null;
        window.speechSynthesis?.cancel();
      }
    },
    [],
  );

  function stop() {
    active.current = null;
    window.speechSynthesis.cancel();
    setPlayback("idle");
    setMessage("Audio stopped.");
  }

  function play() {
    const speech = window.speechSynthesis;
    if (!speech || typeof SpeechSynthesisUtterance === "undefined") {
      setMessage("Audio is unavailable in this browser.");
      return;
    }
    if (playback === "playing") {
      speech.pause();
      setPlayback("paused");
      setMessage("Audio paused.");
      return;
    }
    if (playback === "paused") {
      speech.resume();
      setPlayback("playing");
      setMessage("Playing the briefing.");
      return;
    }
    const voices = speech.getVoices().filter((voice) => voice.localService);
    const voice =
      voices.find((item) => item.lang.toLowerCase() === locale.toLowerCase()) ??
      voices.find((item) => item.lang.toLowerCase().startsWith("en"));
    if (!voice) {
      setMessage("An on-device English voice is needed for an audio briefing.");
      return;
    }
    const recording = new SpeechSynthesisUtterance(script);
    recording.voice = voice;
    recording.lang = locale;
    recording.rate = 0.94;
    recording.onend = () => {
      if (active.current !== recording) return;
      active.current = null;
      setPlayback("idle");
      setMessage("Audio briefing finished.");
    };
    recording.onerror = () => {
      if (active.current !== recording) return;
      active.current = null;
      setPlayback("idle");
      setMessage("No speaking voice is available. Check your browser or device voices.");
    };
    active.current = recording;
    setPlayback("playing");
    setMessage("Playing the briefing.");
    speech.speak(recording);
  }

  const Icon = playback === "idle" ? Headphones : playback === "paused" ? Play : Pause;
  return (
    <div className="audio">
      <div className="audio-actions">
        <button type="button" className="button secondary" onClick={play}>
          <Icon size={18} aria-hidden="true" />{" "}
          {playback === "idle"
            ? "Listen to briefing"
            : playback === "paused"
              ? "Resume audio"
              : "Pause audio"}
        </button>
        {playback !== "idle" && (
          <button className="icon-button" aria-label="Stop audio" onClick={stop}>
            <Square size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={playback === "idle" ? "audio-status" : "sr-only"} role="status">
        {message}
      </div>
    </div>
  );
}
