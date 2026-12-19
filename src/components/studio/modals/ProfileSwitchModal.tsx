import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, KeyRound, LogOut, X } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { animateGlassSheet, springTap } from "@/lib/client/apple-motion";
import { useDialogA11y } from "@/lib/client/use-dialog-a11y";

const AVATAR_TINTS = ["#FA114F", "#0A84FF"] as const;

export function ProfileSwitchModal() {
  const {
    loginModalOpen,
    setLoginModalOpen,
    members,
    currentUser,
    allowDemoQuickLogin = false,
    calmMode,
    toggleCalmMode,
    openCompanion,
    login,
    demoLogin,
    logout,
  } = useDiary();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const displayMembers =
    members.length >= 2
      ? members
      : [
          { id: "user_1", name: "V", username: "v", avatar: "V", role: "member" as const },
          { id: "user_2", name: "K", username: "k", avatar: "K", role: "member" as const },
        ];

  const [selectedUsername, setSelectedUsername] = useState(displayMembers[0].username);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useDialogA11y(loginModalOpen, sheetRef, () => setLoginModalOpen(false));

  useEffect(() => {
    if (!loginModalOpen) return;
    const cleanupAnim = animateGlassSheet(backdropRef.current, sheetRef.current);
    return () => {
      cleanupAnim?.();
    };
  }, [loginModalOpen]);

  if (!loginModalOpen) return null;

  const selectedMember =
    displayMembers.find((m) => m.username === selectedUsername) ?? displayMembers[0];

  const signInWithPin = async (username: string, enteredPin: string) => {
    if (!enteredPin.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const res = await login(username, enteredPin);
      if (!res.ok) {
        setPin("");
        setError(res.error || "Invalid profile or PIN.");
      } else {
        setPin("");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleProfileTap = async (username: string, el: HTMLButtonElement) => {
    springTap(el);
    setSelectedUsername(username);
    setError(null);

    if (allowDemoQuickLogin && demoLogin) {
      setBusy(true);
      try {
        const res = await demoLogin(username);
        if (!res.ok) {
          setError(res.error || "Enter your PIN below to unlock.");
          pinInputRef.current?.focus();
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    setPin("");
    pinInputRef.current?.focus();
  };

  const handlePinChange = (raw: string) => {
    const cleaned = raw.replace(/\s+/g, "").slice(0, 32);
    setPin(cleaned);
    setError(null);
  };

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) setLoginModalOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="switch-modal-title"
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="ios-glass-sheet relative w-full max-w-md rounded-[28px] p-5 sm:p-6"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/25 sm:hidden" />

        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 id="switch-modal-title" className="text-[18px] font-bold text-white">
              Account
            </h2>
            <p className="text-[12px] text-[#A8A8B3]">Switch between V &amp; K</p>
          </div>
          <button
            type="button"
            onClick={() => setLoginModalOpen(false)}
            className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8B3] hover:text-white"
            aria-label="Close account sheet"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {currentUser && (
          <div className="ios-glass-surface mb-4 flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-3">
              <span
                className="text-on-accent flex h-9 w-9 items-center justify-center rounded-full text-[13px] font-bold text-white ring-1 ring-white/25"
                style={{
                  backgroundColor: currentUser.id === "user_2" ? "#0A84FF" : "#FA114F",
                }}
              >
                {currentUser.avatar}
              </span>
              <div>
                <p className="text-[15px] font-semibold text-white">{currentUser.name}</p>
                <p className="text-[12px] text-[#30D158]">Synced</p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                void logout();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#FF453A]/35 bg-[#FF453A]/15 px-3 py-1.5 text-[12px] font-semibold text-[#FF453A] transition hover:bg-[#FF453A]/25"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        )}

        <div className="ios-glass-surface divide-y divide-white/[0.09] overflow-hidden rounded-[16px]">
          {displayMembers.map((m, idx) => {
            const tint = AVATAR_TINTS[idx % AVATAR_TINTS.length];
            const isCurrent = currentUser?.id === m.id;
            const isSelected = selectedUsername === m.username;
            return (
              <button
                key={m.id}
                type="button"
                disabled={busy}
                onClick={(e) => void handleProfileTap(m.username, e.currentTarget)}
                className={`flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-white/[0.08] disabled:opacity-50 ${
                  isSelected ? "bg-white/[0.08]" : ""
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className="text-on-accent flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-bold text-white ring-1 ring-white/25"
                    style={{ backgroundColor: tint }}
                  >
                    {m.avatar}
                  </span>
                  <div>
                    <p className="text-[15px] font-semibold text-white">{m.name}</p>
                    <p className="text-[12px] text-[#A8A8B3]">
                      {isCurrent
                        ? "Active profile"
                        : allowDemoQuickLogin
                          ? "Tap for quick switch"
                          : "Select & enter PIN below"}
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-white/35" />
              </button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void signInWithPin(selectedUsername, pin);
          }}
          className="mt-4 space-y-2"
        >
          <label htmlFor="switch-pin" className="block text-[12px] font-semibold text-[#A8A8B3]">
            PIN for {selectedMember.name}
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A8B3]" />
              <input
                ref={pinInputRef}
                id="switch-pin"
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={pin}
                onChange={(e) => handlePinChange(e.target.value)}
                placeholder="Enter PIN"
                className="ios-glass-input h-10 w-full rounded-[12px] pl-10 pr-3 text-[13px] tracking-widest text-white placeholder:tracking-normal placeholder:text-[#8E8E98] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !pin.trim()}
              className="ios-glass-prominent h-10 rounded-[12px] px-4 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              Unlock
            </button>
          </div>
        </form>

        {error && (
          <p
            role="alert"
            aria-live="polite"
            className="mt-3 rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/15 px-3.5 py-2 text-[13px] font-medium text-[#FF6961]"
          >
            {error}
          </p>
        )}

        <div className="ios-glass-surface mt-4 flex items-center justify-between gap-2 px-3.5 py-2.5 sm:hidden">
          <button
            type="button"
            onClick={() => {
              setLoginModalOpen(false);
              openCompanion("insights");
            }}
            className="ios-glass-pill rounded-full px-3 py-1.5 text-[12px] font-semibold text-[#0A84FF]"
          >
            Open Insights
          </button>
          <button
            type="button"
            onClick={() => toggleCalmMode?.()}
            className={`ios-glass-pill rounded-full px-3 py-1.5 text-[12px] font-semibold ${
              calmMode ? "text-[#30D158]" : "text-[#A8A8B3]"
            }`}
          >
            Calm Mode: {calmMode ? "On" : "Off"}
          </button>
        </div>
      </div>
    </div>
  );
}
