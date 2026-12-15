"use client";

import { useEffect, useRef, useState } from "react";
import { TouchButton } from "@/components/TouchButton";
import { BottomSheet } from "@/components/BottomSheet";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { FormSelect } from "@/components/FormSelect";
import { FORM_FIELD_CLASS } from "@/lib/form-field";
import { SUPERVISORY_TITLE_LABELS, type SupervisoryTitle } from "@/lib/types";
import { Check } from "lucide-react";

type CommitteeInviteTitle = "CHAIR" | "SECRETARY" | "MEMBER";
type SupervisoryInviteTitle = "HEAD" | "SECRETARY" | "MEMBER";

type InviteCommitteeOption = {
  id: string;
  name: string;
  charterLetter?: string | null;
};

type InviteMemberSheetProps = {
  open: boolean;
  onClose: () => void;
  committeeId?: string | null;
  committeeName?: string;
  /** When no committee is preselected, the sheet asks the inviter to pick one. */
  committees?: InviteCommitteeOption[];
  targetType?: "COMMITTEE" | "SUPERVISORY";
  supervisoryLabel?: string;
  governanceTitles?: { value: SupervisoryTitle; label: string }[];
  /** Title selected when the sheet opens. Omitted callers stay on Member. */
  initialTitle?: CommitteeInviteTitle;
  /** Supervisory title selected when the sheet opens. Omitted callers stay on Member. */
  initialSupervisoryTitle?: SupervisoryInviteTitle;
  onSuccess?: () => void;
};

function blankForm(
  title: CommitteeInviteTitle,
  supervisoryTitle: SupervisoryInviteTitle,
): {
  name: string;
  email: string;
  phone: string;
  title: CommitteeInviteTitle;
  supervisoryTitle: SupervisoryTitle;
} {
  return {
    name: "",
    email: "",
    phone: "",
    title,
    supervisoryTitle,
  };
}

export function InviteMemberSheet({
  open,
  onClose,
  committeeId,
  committeeName,
  committees,
  targetType = "COMMITTEE",
  supervisoryLabel,
  governanceTitles,
  initialTitle,
  initialSupervisoryTitle,
  onSuccess,
}: InviteMemberSheetProps) {
  const isGovernance = targetType === "SUPERVISORY";
  const titlePreset = initialTitle ?? "MEMBER";
  const supervisoryPreset = initialSupervisoryTitle ?? "MEMBER";
  const [form, setForm] = useState(() =>
    blankForm(titlePreset, supervisoryPreset),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [existingAdded, setExistingAdded] = useState(false);
  const [pickedCommitteeId, setPickedCommitteeId] = useState(committeeId ?? "");
  const appliedPreset = useRef<string | null>(null);
  const needsCommitteePick = !isGovernance && !committeeId;
  const effectiveCommitteeId = committeeId || pickedCommitteeId || "";
  const resolvedCommitteeName =
    committeeName ||
    committees?.find((c) => c.id === effectiveCommitteeId)?.name;

  const reset = () => {
    setForm(blankForm(titlePreset, supervisoryPreset));
    setPickedCommitteeId(committeeId ?? "");
    setError("");
    setInviteUrl(null);
    setExistingAdded(false);
  };

  // Apply the preset once per open. Later edits in this session stay put,
  // and a missing preset stays on Member for callers that do not pass one.
  useEffect(() => {
    if (!open) {
      appliedPreset.current = null;
      return;
    }
    const key = `${titlePreset}|${supervisoryPreset}`;
    if (appliedPreset.current === key) return;
    appliedPreset.current = key;
    setForm((current) => ({
      ...current,
      title: titlePreset,
      supervisoryTitle: supervisoryPreset,
    }));
  }, [open, titlePreset, supervisoryPreset]);

  useEffect(() => {
    if (!open) return;
    setPickedCommitteeId(committeeId ?? "");
  }, [open, committeeId]);

  const submit = async (sendNotifications: boolean) => {
    if (!form.name.trim() || !form.email.trim()) return;
    if (!isGovernance && !effectiveCommitteeId) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          phone: form.phone,
          sendNotifications,
          ...(isGovernance
            ? {
                targetType: "SUPERVISORY",
                supervisoryTitle: form.supervisoryTitle,
              }
            : {
                committeeId: effectiveCommitteeId,
                title: form.title,
              }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not invite member");

      if (data.type === "existing") {
        setExistingAdded(true);
      }
      if (typeof data.inviteUrl === "string" && data.inviteUrl) {
        setInviteUrl(data.inviteUrl);
      }
      onSuccess?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not invite member");
    } finally {
      setSubmitting(false);
    }
  };

  const titles =
    governanceTitles ??
    (["HEAD", "SECRETARY", "MEMBER"] as const).map((value) => ({
      value,
      label: SUPERVISORY_TITLE_LABELS[value],
    }));

  const sheetTitle = isGovernance
    ? `Invite to ${supervisoryLabel ?? "governance"}`
    : resolvedCommitteeName
      ? `Invite to ${resolvedCommitteeName}`
      : "Invite member";
  const canSubmit =
    !submitting &&
    !!form.name.trim() &&
    !!form.email.trim() &&
    (isGovernance || !!effectiveCommitteeId);

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={sheetTitle}
    >
      {inviteUrl ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {existingAdded
              ? "They already have an account. Share this link so they can sign in and open the group:"
              : "Invite created. Share this link via WhatsApp or any channel:"}
          </p>
          <p className="text-xs break-all bg-surface rounded-xl p-3 border border-charcoal/10">
            {inviteUrl}
          </p>
          <CopyLinkButton url={inviteUrl} label="Copy invite link" />
          <TouchButton
            className="w-full"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Done
          </TouchButton>
        </div>
      ) : existingAdded ? (
        <div className="space-y-4 text-center">
          <div className="flex justify-center">
            <Check className="h-10 w-10 text-primary" />
          </div>
          <p className="text-sm text-charcoal">
            They already have an account and were added. We sent them a
            notification.
          </p>
          <TouchButton
            className="w-full"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Done
          </TouchButton>
        </div>
      ) : (
        <div className="space-y-4">
          {needsCommitteePick && (
            <label className="block">
              <span className="text-xs font-bold text-charcoal-muted uppercase tracking-wider">
                Committee
              </span>
              <div className="mt-2">
                <FormSelect
                  value={pickedCommitteeId}
                  aria-label="Committee"
                  onChange={(e) => setPickedCommitteeId(e.target.value)}
                >
                  <option value="">Select a committee…</option>
                  {(committees ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.charterLetter
                        ? `${c.charterLetter.toUpperCase()} — ${c.name}`
                        : c.name}
                    </option>
                  ))}
                </FormSelect>
              </div>
            </label>
          )}
          <input
            placeholder="Full name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            className={FORM_FIELD_CLASS}
          />
          <input
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            className={FORM_FIELD_CLASS}
          />
          <input
            type="tel"
            placeholder="Phone (for SMS)"
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            className={FORM_FIELD_CLASS}
          />
          {isGovernance ? (
            <FormSelect
              value={form.supervisoryTitle}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  supervisoryTitle: e.target.value as SupervisoryTitle,
                }))
              }
            >
              {titles.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </FormSelect>
          ) : (
            <FormSelect
              value={form.title}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  title: e.target.value as "CHAIR" | "SECRETARY" | "MEMBER",
                }))
              }
            >
              <option value="MEMBER">Member</option>
              <option value="SECRETARY">Secretary</option>
              <option value="CHAIR">Chair</option>
            </FormSelect>
          )}
          {error && (
            <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">{error}</p>
          )}
          <TouchButton
            className="w-full"
            disabled={!canSubmit}
            onClick={() => submit(true)}
          >
            Send email & SMS
          </TouchButton>
          <TouchButton
            variant="secondary"
            className="w-full"
            disabled={!canSubmit}
            onClick={() => submit(false)}
          >
            Create invite link only
          </TouchButton>
        </div>
      )}
    </BottomSheet>
  );
}
