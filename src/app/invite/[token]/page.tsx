"use client";

import { use, useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import { TouchButton } from "@/components/TouchButton";
import { useApp } from "@/providers/AppProvider";
import { FORM_FIELD_CLASS } from "@/lib/form-field";
import { homePath } from "@/lib/navigation";

type InviteData = {
  token: string;
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  emailRaw: string;
  phoneRaw: string | null;
  organizationId: string;
  organizationName: string;
  committee: { id: string; name: string } | null;
  needsPassword: boolean;
  roleLabel?: string | null;
};

type Step =
  | "loading"
  | "error"
  | "confirm"
  | "channel"
  | "otp"
  | "password"
  | "ready"
  | "done";

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();
  const { user, login, establishSession, enterOrganization } = useApp();

  const [step, setStep] = useState<Step>("loading");
  const [invite, setInvite] = useState<InviteData | null>(null);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [channel, setChannel] = useState<"EMAIL" | "SMS">("EMAIL");
  const [otpCode, setOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch(`/api/invites/${token}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error ?? "Invalid invite");
        return data as InviteData;
      })
      .then((data) => {
        setInvite(data);
        setEmail(data.emailRaw);
        setPhone(data.phoneRaw ?? "");
        setStep(data.needsPassword ? "confirm" : "ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setStep("error");
      });
  }, [token]);

  const confirmContacts = async () => {
    if (!invite) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/invites/${token}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, phone: phone || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save details");
      setStep("channel");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save details");
    } finally {
      setSubmitting(false);
    }
  };

  const sendOtp = async () => {
    if (!invite) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: invite.userId,
          channel,
          purpose: "INVITE",
          inviteToken: token,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not send code");
      setStep("otp");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send code");
    } finally {
      setSubmitting(false);
    }
  };

  const verifyOtp = async () => {
    if (!invite) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: invite.userId,
          code: otpCode.trim(),
          purpose: "INVITE",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Invalid code");
      setStep("password");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid code");
    } finally {
      setSubmitting(false);
    }
  };

  const enterInvitedOrg = async () => {
    if (!invite) return;
    const res = await fetch(`/api/invites/${token}/accept`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Could not open this invitation");
    if (invite.committee?.id) {
      localStorage.setItem("unitycommit-committee", invite.committee.id);
    }
    if (invite.organizationId) {
      await enterOrganization(invite.organizationId);
    }
    router.replace(homePath(invite.committee?.id));
  };

  const continueSignedIn = async () => {
    if (!invite) return;
    setSubmitting(true);
    setError("");
    try {
      await enterInvitedOrg();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not continue");
    } finally {
      setSubmitting(false);
    }
  };

  const signInAndContinue = async () => {
    if (!invite) return;
    setSubmitting(true);
    setError("");
    try {
      await login(email.trim(), newPassword);
      await enterInvitedOrg();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const finishSetup = async () => {
    if (!invite) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: invite.userId,
          password: newPassword,
          purpose: "INVITE",
          inviteToken: token,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not set password");
      setStep("done");
      if (invite.committee?.id) {
        localStorage.setItem("unitycommit-committee", invite.committee.id);
      }
      establishSession(data);
      if (invite.organizationId) {
        await enterOrganization(invite.organizationId);
      }
      router.replace(homePath(invite.committee?.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not set password");
    } finally {
      setSubmitting(false);
    }
  };

  const place = invite?.committee?.name ?? invite?.organizationName;

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-8 bg-surface">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <BrandLogo size={72} />
          </div>
          <h1 className="text-2xl font-bold text-charcoal">Join Steward</h1>
          {invite && place && (
            <p className="text-muted text-sm">
              {invite.roleLabel
                ? `You've been invited to ${place} as ${invite.roleLabel}.`
                : `You've been invited to ${place}.`}
            </p>
          )}
        </div>

        <div className="bg-white rounded-3xl border-2 border-charcoal/10 p-6 space-y-4 shadow-sm">
          {step === "loading" && (
            <p className="text-sm text-muted">Loading your invitation…</p>
          )}

          {step === "error" && (
            <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">{error}</p>
          )}

          {step === "ready" && invite && (
            <>
              <p className="text-sm font-semibold text-charcoal">
                {invite.roleLabel
                  ? `Hi ${invite.name}, you've been added to ${place} as ${invite.roleLabel}. Sign in to open it.`
                  : `Hi ${invite.name}, you've been added to ${place}. Sign in to open it.`}
              </p>
              {user?.id === invite.userId ? (
                <TouchButton
                  size="lg"
                  className="w-full"
                  disabled={submitting}
                  onClick={continueSignedIn}
                >
                  Continue
                </TouchButton>
              ) : (
                <>
                  {user && (
                    <p className="text-sm text-muted">
                      You&apos;re signed in as {user.name}. Sign in as{" "}
                      {invite.name} to accept this invitation.
                    </p>
                  )}
                  <label className="block text-xs font-bold text-muted uppercase">
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={FORM_FIELD_CLASS}
                  />
                  <label className="block text-xs font-bold text-muted uppercase">
                    Password
                  </label>
                  <div className="relative w-full">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={`${FORM_FIELD_CLASS} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-charcoal/45 hover:text-charcoal focus:outline-none p-2"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                    </button>
                  </div>
                  {error && (
                    <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">
                      {error}
                    </p>
                  )}
                  <TouchButton
                    size="lg"
                    className="w-full"
                    disabled={submitting || !email.trim() || !newPassword}
                    onClick={signInAndContinue}
                  >
                    Sign in
                  </TouchButton>
                </>
              )}
            </>
          )}

          {step === "confirm" && invite && (
            <>
              <p className="text-sm font-semibold text-charcoal">
                {invite.roleLabel
                  ? `Hi ${invite.name}, you're invited as ${invite.roleLabel}. Confirm your email and phone to create your account.`
                  : `Hi ${invite.name}, confirm your email and phone to create your account.`}
              </p>
              <label className="block text-xs font-bold text-muted uppercase">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={FORM_FIELD_CLASS}
              />
              <label className="block text-xs font-bold text-muted uppercase">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="For SMS verification"
                className={FORM_FIELD_CLASS}
              />
              {error && (
                <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">{error}</p>
              )}
              <TouchButton
                size="lg"
                className="w-full"
                disabled={submitting}
                onClick={confirmContacts}
              >
                Yes, continue
              </TouchButton>
            </>
          )}

          {step === "channel" && (
            <>
              <p className="text-sm font-semibold text-charcoal">
                Where should we send your verification code?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!email}
                  onClick={() => setChannel("EMAIL")}
                  className={`flex-1 h-14 rounded-xl border font-semibold ${
                    channel === "EMAIL"
                      ? "border-primary bg-primary/10"
                      : "border-charcoal/10"
                  }`}
                >
                  Email
                </button>
                <button
                  type="button"
                  disabled={!phone}
                  onClick={() => setChannel("SMS")}
                  className={`flex-1 h-14 rounded-xl border font-semibold ${
                    channel === "SMS"
                      ? "border-primary bg-primary/10"
                      : "border-charcoal/10"
                  }`}
                >
                  SMS
                </button>
              </div>
              {error && (
                <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">{error}</p>
              )}
              <TouchButton
                size="lg"
                className="w-full"
                disabled={submitting || (channel === "SMS" && !phone)}
                onClick={sendOtp}
              >
                Send code
              </TouchButton>
            </>
          )}

          {step === "otp" && (
            <>
              <p className="text-sm text-muted">
                Enter the 6-digit code we sent via {channel === "EMAIL" ? "email" : "SMS"}.
              </p>
              <input
                type="text"
                inputMode="numeric"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                className={`${FORM_FIELD_CLASS} tracking-widest text-center text-lg`}
              />
              {error && (
                <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">{error}</p>
              )}
              <TouchButton
                size="lg"
                className="w-full"
                disabled={otpCode.trim().length < 6 || submitting}
                onClick={verifyOtp}
              >
                Verify
              </TouchButton>
            </>
          )}

          {step === "password" && (
            <>
              <p className="text-sm font-semibold text-charcoal">Create your password</p>
              <div className="relative w-full">
                <input
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={`${FORM_FIELD_CLASS} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-charcoal/45 hover:text-charcoal focus:outline-none p-2"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {error && (
                <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">{error}</p>
              )}
              <TouchButton
                size="lg"
                className="w-full"
                disabled={newPassword.length < 8 || submitting}
                onClick={finishSetup}
              >
                Finish setup
              </TouchButton>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
