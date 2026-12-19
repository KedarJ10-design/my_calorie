import React, { useEffect, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import { Loader2, Mic, Square, Volume2, X } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { SAMPLE_VOICE_CLIPS } from "@/lib/ai/replay-library";
import { animateGlassSheet, prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import { useDialogA11y } from "@/lib/client/use-dialog-a11y";

export function VoiceModal() {
  const { voiceModalOpen, setVoiceModalOpen, logVoice, submitting } = useDiary();
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [manualFallback, setManualFallback] = useState("");

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const secondsRef = useRef(0);
  const discardOnStopRef = useRef(false);
  const startingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const isOpenRef = useRef(voiceModalOpen);
  isOpenRef.current = voiceModalOpen;
  const manualFallbackRef = useRef("");
  manualFallbackRef.current = manualFallback;

  const stopRecording = (discard = false) => {
    discardOnStopRef.current = discard;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    } else if (discard && streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setRecording(false);
  };

  useEffect(() => {
    if (!voiceModalOpen) {
      stopRecording(true);
    }
  }, [voiceModalOpen]);

  useEffect(() => {
    return () => {
      discardOnStopRef.current = true;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useDialogA11y(voiceModalOpen, sheetRef, () => {
    stopRecording(true);
    setVoiceModalOpen(false);
  });

  useEffect(() => {
    if (!voiceModalOpen) return;
    const cleanupAnim = animateGlassSheet(backdropRef.current, sheetRef.current);

    return () => {
      cleanupAnim?.();
    };
  }, [voiceModalOpen]);

  // Anime.js acoustic waveform bars while recording
  useEffect(() => {
    if (!recording || !waveRef.current || prefersReducedMotion()) return;
    const bars = waveRef.current.querySelectorAll<HTMLElement>("[data-wave-bar]");
    if (!bars.length) return;
    const anim = animate(bars, {
      scaleY: [0.35, 1.35, 0.45],
      duration: 620,
      delay: stagger(90, { from: "center" }),
      loop: true,
      alternate: true,
      ease: "inOutSine",
    });
    return () => {
      anim.pause();
    };
  }, [recording]);

  if (!voiceModalOpen) return null;

  const startRecording = async () => {
    if (startingRef.current || recording) return;
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Microphone unavailable in this browser. Tap a sample Indian clip below.");
      return;
    }

    startingRef.current = true;
    setStarting(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isOpenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      discardOnStopRef.current = false;
      const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || "";
      const activeStream = stream;
      const recorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      secondsRef.current = 0;
      setSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        activeStream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === activeStream) streamRef.current = null;
        if (discardOnStopRef.current) {
          chunksRef.current = [];
          discardOnStopRef.current = false;
          return;
        }
        const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
        const dur = Math.max(1, secondsRef.current);
        const res = await logVoice({
          audioBlob: blob,
          durationSec: dur,
          transcriptHint: manualFallbackRef.current.trim() || undefined,
        });
        if (!res.ok) setError(res.error || "Voice transcription failed.");
      };

      recorder.start();
      setRecording(true);
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= 30) {
          stopRecording();
        }
      }, 1000);
    } catch {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
      }
      setError("Microphone permission denied — tap any sample voice clip below.");
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  const handleSampleClip = async (clipId: string, el: HTMLButtonElement) => {
    springTap(el);
    setError(null);
    const res = await logVoice({ sampleClipId: clipId });
    if (!res.ok) setError(res.error || "Sample voice log failed.");
  };

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (recording) stopRecording(true);
          setVoiceModalOpen(false);
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-modal-title"
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="ios-glass-sheet relative w-full max-w-md rounded-[28px] p-5 sm:p-6"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/25 sm:hidden" />

        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="voice-modal-title" className="text-[18px] font-bold text-white">
              Voice Log
            </h2>
            <p className="text-[12px] text-[#98989F]">English or Hinglish · up to 30 seconds</p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (recording) stopRecording(true);
              setVoiceModalOpen(false);
            }}
            className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#98989F] hover:text-white"
            aria-label="Close voice sheet"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Liquid Glass Voice Recorder Well + Live Waveform */}
        <div className="ios-glass-surface mb-5 flex flex-col items-center rounded-[20px] p-5">
          <button
            type="button"
            disabled={submitting || starting}
            onClick={(e) => {
              springTap(e.currentTarget);
              if (recording) stopRecording();
              else void startRecording();
            }}
            className={`text-on-accent flex h-16 w-16 items-center justify-center rounded-full border border-white/25 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition ${
              recording ? "bg-[#FF453A]" : "bg-[#FA114F] hover:brightness-110"
            }`}
            aria-label={recording ? "Stop recording" : "Start voice recording"}
          >
            {submitting ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : recording ? (
              <Square className="h-5 w-5 fill-current" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
          </button>

          {/* Anime.js Live Acoustic Waveform */}
          <div ref={waveRef} className="mt-3 flex h-5 items-center gap-1.5" aria-hidden="true">
            {[10, 16, 20, 16, 10].map((h, idx) => (
              <span
                key={idx}
                data-wave-bar
                className={`w-1 rounded-full transition-colors ${
                  recording ? "bg-[#FA114F]" : "bg-white/20"
                }`}
                style={{ height: `${h}px` }}
              />
            ))}
          </div>

          <p className="tabular-nums-strict mt-2 text-[13px] font-semibold text-white">
            {recording ? `Recording ${seconds}s / 30s · Tap to stop` : "Tap to speak your meal"}
          </p>

          <input
            type="text"
            value={manualFallback}
            onChange={(e) => setManualFallback(e.target.value)}
            placeholder="Optional transcript note (offline fallback)"
            className="ios-glass-input mt-3.5 h-10 w-full rounded-[12px] px-3.5 text-[13px] text-white placeholder:text-[#6E6E73] focus:outline-none"
          />
        </div>

        <div>
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]">
            Sample Voice Clips
          </p>
          <div className="ios-glass-surface divide-y divide-white/[0.09] overflow-hidden rounded-[16px]">
            {SAMPLE_VOICE_CLIPS.map((clip) => (
              <button
                key={clip.id}
                type="button"
                disabled={submitting || recording}
                onClick={(e) => void handleSampleClip(clip.id, e.currentTarget)}
                className="flex w-full items-start gap-3 px-3.5 py-3 text-left transition hover:bg-white/[0.08] disabled:opacity-50"
              >
                <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-[#FA114F]" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-white">{clip.label}</span>
                    <span className="text-[11px] text-[#98989F]">{clip.durationSec}s</span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-[#98989F]">&ldquo;{clip.transcript}&rdquo;</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            aria-live="polite"
            className="mt-3 rounded-[14px] border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-3.5 py-2.5 text-[13px] font-medium text-[#FFD60A]"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
