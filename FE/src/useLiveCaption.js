import { useEffect, useRef, useState } from "react";

const Recognition =
  typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

/**
 * A live draft of what the user is saying, shown while they record, like dictation.
 *
 * It uses the browser's own speech recognition (Chrome and Edge), which is instant but
 * may tidy the user's grammar. So it's only ever a preview: the transcript Kai, Ila and
 * scoring use still comes from the backend's transcriber once the recording stops. Where the
 * browser has no speech recognition, `supported` is false and `text` stays empty.
 *
 * `text` holds the finished phrases plus the phrase still being heard; it's kept after
 * stop() so it can be shown until the real transcript arrives, and cleared by start().
 */
export function useLiveCaption() {
  // confirmed: phrases the browser won't change any more; guess: the phrase it's still
  // hearing, which it keeps revising. Shown differently so the revisions don't look jumpy.
  const [caption, setCaption] = useState({ confirmed: "", guess: "" });
  const textRef = useRef("");
  const recognitionRef = useRef(null);
  // True between start() and stop(): the browser ends recognition on its own after a
  // pause, so it's restarted while this is set.
  const activeRef = useRef(false);
  const sessionRef = useRef(null);

  function show(confirmed, guess = "") {
    textRef.current = `${confirmed} ${guess}`.trim();
    setCaption({ confirmed, guess });
  }

  function start() {
    show("");
    if (!Recognition) return;
    activeRef.current = true;
    // Events from an earlier session (e.g. a late onend) must not touch this one.
    const session = {};
    sessionRef.current = session;
    const current = () => activeRef.current && sessionRef.current === session;
    let finished = "";

    const listen = () => {
      const recognition = new Recognition();
      recognition.lang = "en-IN";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        if (!current()) return;
        let hearing = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const phrase = event.results[i][0].transcript.trim();
          if (!phrase) continue;
          if (event.results[i].isFinal) finished = `${finished} ${phrase}`.trim();
          else hearing = `${hearing} ${phrase}`.trim();
        }
        show(finished, hearing);
      };
      // A preview failing (blocked, offline, no speech) must never get in the way.
      recognition.onerror = () => {};
      recognition.onend = () => {
        if (current()) listen();
      };
      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        activeRef.current = false;
      }
    };
    listen();
  }

  // Stops listening; returns the draft so far.
  function stop() {
    activeRef.current = false;
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    return textRef.current;
  }

  useEffect(() => () => stop(), []);

  const text = `${caption.confirmed} ${caption.guess}`.trim();
  return { supported: Boolean(Recognition), text, ...caption, start, stop };
}
