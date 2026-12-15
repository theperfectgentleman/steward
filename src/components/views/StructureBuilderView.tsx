"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { TouchButton } from "@/components/TouchButton";
import { FORM_FIELD_CLASS } from "@/lib/form-field";
import { SUPERVISORY_TITLE_LABELS, type SupervisoryTitle } from "@/lib/types";
import { useApp } from "@/providers/AppProvider";
import { InviteMemberSheet } from "@/components/InviteMemberSheet";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { absoluteUrl, invitePath } from "@/lib/navigation";
import {
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";

type StructurePayload = {
  organization: {
    id: string;
    name: string;
    settings: {
      supervisoryLabel: string;
      committeeLabel: string;
    };
  };
  supervisory: {
    id: string;
    name: string;
    members: {
      id: string;
      isHead: boolean;
      title?: SupervisoryTitle;
      customTitle?: string | null;
      user: { id: string; name: string; email?: string };
    }[];
  } | null;
  committees: {
    id: string;
    name: string;
    sortOrder: number;
    _count: { members: number };
    members: {
      id: string;
      title: string;
      customTitle?: string | null;
      user: { id: string; name: string };
    }[];
  }[];
  roleTemplates: {
    id: string;
    key: string;
    name: string;
    capabilities: Record<string, boolean>;
  }[];
};

type NameEdit =
  | { kind: "supervisory"; value: string }
  | { kind: "committee"; id: string; value: string };

type OpenInvite = {
  id: string;
  token: string;
  targetType: "COMMITTEE" | "SUPERVISORY";
  committeeId: string | null;
  acceptedAt: string | null;
  expiresAt: string;
  user: { id: string; name: string; email?: string | null };
};

export function StructureBuilderView() {
  const { user, appSettings, refreshSession, refreshAppSettings } = useApp();
  const [data, setData] = useState<StructurePayload | null>(null);
  const [newCommittee, setNewCommittee] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    supervisory: true,
  });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCommitteeId, setInviteCommitteeId] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [nameEdit, setNameEdit] = useState<NameEdit | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [invites, setInvites] = useState<OpenInvite[]>([]);
  const saveLock = useRef(false);
  const cancelLock = useRef(false);

  const supervisoryLabel =
    data?.organization.settings.supervisoryLabel ||
    appSettings?.supervisoryLabel ||
    "Supervisory Group";
  const committeeLabel =
    data?.organization.settings.committeeLabel ||
    appSettings?.committeeLabel ||
    "Committee";

  const refresh = useCallback(() => {
    fetch("/api/structure")
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (payload) setData(payload);
      })
      .catch(() => undefined);
    fetch("/api/invites")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: OpenInvite[]) => {
        setInvites(
          Array.isArray(rows) ? rows.filter((invite) => !invite.acceptedAt) : [],
        );
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addCommittee = async () => {
    if (!newCommittee.trim()) return;
    setSaving(true);
    try {
      await fetch("/api/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_committee",
          name: newCommittee.trim(),
        }),
      });
      setNewCommittee("");
      refresh();
    } finally {
      setSaving(false);
    }
  };

  const deleteCommittee = async (committeeId: string) => {
    if (!confirm("Delete this committee and its work?")) return;
    setSaving(true);
    try {
      await fetch("/api/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_committee", committeeId }),
      });
      refresh();
    } finally {
      setSaving(false);
    }
  };

  const openInvite = (committeeId: string | null) => {
    setInviteCommitteeId(committeeId);
    setInviteOpen(true);
  };

  const beginRename = (edit: NameEdit) => {
    cancelLock.current = false;
    setNameError(null);
    setNameEdit(edit);
  };

  const cancelRename = () => {
    cancelLock.current = true;
    setNameError(null);
    setNameEdit(null);
  };

  const saveName = async () => {
    if (saveLock.current || cancelLock.current || !nameEdit || !data) return;
    const edit = nameEdit;
    const name = edit.value.trim();
    if (!name) {
      cancelRename();
      return;
    }
    const current =
      edit.kind === "supervisory"
        ? supervisoryLabel
        : data.committees.find((c) => c.id === edit.id)?.name;
    if (name === current) {
      cancelRename();
      return;
    }

    saveLock.current = true;
    setSaving(true);
    setNameError(null);
    try {
      const res = await fetch("/api/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          edit.kind === "supervisory"
            ? { action: "rename_supervisory", name }
            : { action: "rename_committee", committeeId: edit.id, name },
        ),
      });
      if (cancelLock.current) return;
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setNameError(body?.error || "Could not save name");
        return;
      }
      setNameEdit((current) => {
        if (!current) return null;
        if (edit.kind === "supervisory") {
          return current.kind === "supervisory" ? null : current;
        }
        return current.kind === "committee" && current.id === edit.id
          ? null
          : current;
      });
      if (edit.kind === "supervisory") refreshAppSettings();
      void refreshSession();
      refresh();
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const governanceTitles = (data?.roleTemplates ?? [])
    .filter((t) => t.key.startsWith("SUPERVISORY_"))
    .map((t) => ({
      value: (t.key === "SUPERVISORY_HEAD"
        ? "HEAD"
        : t.key === "SUPERVISORY_SECRETARY"
          ? "SECRETARY"
          : "MEMBER") as SupervisoryTitle,
      label: t.name,
    }));

  if (!data) {
    return (
      <div className="p-4 text-sm text-muted">Loading structure…</div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-28">
      <div>
        <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">
          Org Admin
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-xl font-semibold text-ink">
          <GitBranch className="h-5 w-5" />
          Structure builder
        </h1>
        <p className="mt-1 text-sm text-muted">
          Visual tree for {data.organization.name}. Click a node to invite
          people into roles, or the pencil to fix a name.
        </p>
      </div>

      {/* Root org node */}
      <div className="rounded-2xl border border-border bg-surface-raised p-4">
        <p className="text-sm font-medium text-muted">Organization</p>
        <p className="text-xl font-semibold text-ink">{data.organization.name}</p>
        <p className="text-sm text-muted">
          You: {user?.organization?.orgRole ?? "Member"}
        </p>
      </div>

      <div className="ml-4 border-l-2 border-dashed border-border pl-4 space-y-4">
        {/* Supervisory node */}
        <div className="rounded-2xl border border-amber-200/60 bg-amber-50/40 p-4">
          <StructureNodeHeader
            expanded={!!expanded.supervisory}
            onToggle={() =>
              setExpanded((e) => ({ ...e, supervisory: !e.supervisory }))
            }
            name={supervisoryLabel}
            meta={`${data.supervisory?.members.length ?? 0} members`}
            editing={nameEdit?.kind === "supervisory"}
            draft={nameEdit?.kind === "supervisory" ? nameEdit.value : supervisoryLabel}
            error={nameEdit?.kind === "supervisory" ? nameError : null}
            saving={saving}
            renameLabel={`Rename ${supervisoryLabel}`}
            onDraftChange={(value) =>
              setNameEdit({ kind: "supervisory", value })
            }
            onBeginEdit={() =>
              beginRename({ kind: "supervisory", value: supervisoryLabel })
            }
            onSave={() => void saveName()}
            onCancel={cancelRename}
            trailing={
              <TouchButton onClick={() => openInvite(null)}>
                <UserPlus className="h-4 w-4" />
                Invite
              </TouchButton>
            }
          />
          {expanded.supervisory && (
            <ul className="mt-3 space-y-2">
              {(data.supervisory?.members ?? []).map((m) => (
                <PersonLine
                  key={m.id}
                  name={m.user.name}
                  role={
                    m.isHead
                      ? "Head"
                      : m.customTitle
                        ? m.customTitle
                        : m.title
                          ? SUPERVISORY_TITLE_LABELS[m.title]
                          : "Member"
                  }
                  invite={latestOpenInvite(
                    invites,
                    m.user.id,
                    (invite) => invite.targetType === "SUPERVISORY",
                  )}
                  tone="soft"
                />
              ))}
              {unmatchedInvites(
                invites,
                new Set(
                  (data.supervisory?.members ?? []).map((m) => m.user.id),
                ),
                (invite) => invite.targetType === "SUPERVISORY",
              ).map((invite) => (
                <PersonLine
                  key={invite.id}
                  name={invite.user.name}
                  role="Invited"
                  invite={invite}
                  tone="soft"
                />
              ))}
              {!data.supervisory?.members.length &&
                !invites.some(
                  (invite) =>
                    invite.targetType === "SUPERVISORY" && !invite.acceptedAt,
                ) && <li className="text-sm text-muted">No members yet</li>}
            </ul>
          )}
        </div>

        {/* Committees */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-ink">{committeeLabel}s</h2>
          </div>
          {data.committees.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl border border-border bg-surface-raised p-4"
            >
              <StructureNodeHeader
                expanded={!!expanded[c.id]}
                onToggle={() =>
                  setExpanded((e) => ({ ...e, [c.id]: !e[c.id] }))
                }
                name={c.name}
                meta={`${c._count.members} members`}
                editing={nameEdit?.kind === "committee" && nameEdit.id === c.id}
                draft={
                  nameEdit?.kind === "committee" && nameEdit.id === c.id
                    ? nameEdit.value
                    : c.name
                }
                error={
                  nameEdit?.kind === "committee" && nameEdit.id === c.id
                    ? nameError
                    : null
                }
                saving={saving}
                renameLabel={`Rename ${c.name}`}
                onDraftChange={(value) =>
                  setNameEdit({ kind: "committee", id: c.id, value })
                }
                onBeginEdit={() =>
                  beginRename({ kind: "committee", id: c.id, value: c.name })
                }
                onSave={() => void saveName()}
                onCancel={cancelRename}
                trailing={
                  <>
                    <TouchButton onClick={() => openInvite(c.id)}>
                      <UserPlus className="h-4 w-4" />
                    </TouchButton>
                    <button
                      type="button"
                      className="rounded-xl p-3 text-red-600"
                      aria-label={`Delete ${c.name}`}
                      onClick={() => deleteCommittee(c.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                }
              />
              {expanded[c.id] && (
                <ul className="mt-3 space-y-2">
                  {c.members.map((m) => (
                    <PersonLine
                      key={m.id}
                      name={m.user.name}
                      role={m.customTitle || m.title}
                      invite={latestOpenInvite(
                        invites,
                        m.user.id,
                        (invite) => invite.committeeId === c.id,
                      )}
                      tone="plain"
                    />
                  ))}
                  {unmatchedInvites(
                    invites,
                    new Set(c.members.map((m) => m.user.id)),
                    (invite) => invite.committeeId === c.id,
                  ).map((invite) => (
                    <PersonLine
                      key={invite.id}
                      name={invite.user.name}
                      role="Invited"
                      invite={invite}
                      tone="plain"
                    />
                  ))}
                  {!c.members.length &&
                    !invites.some(
                      (invite) => invite.committeeId === c.id && !invite.acceptedAt,
                    ) && (
                      <li className="text-sm text-muted">No members yet</li>
                    )}
                </ul>
              )}
            </div>
          ))}

          <div className="flex flex-wrap gap-2 rounded-2xl border border-dashed border-border p-4">
            <input
              className={`${FORM_FIELD_CLASS} flex-1`}
              placeholder={`New ${committeeLabel.toLowerCase()} name`}
              value={newCommittee}
              onChange={(e) => setNewCommittee(e.target.value)}
            />
            <TouchButton onClick={addCommittee} disabled={saving}>
              <Plus className="h-4 w-4" />
              Add
            </TouchButton>
          </div>
        </div>
      </div>

      {inviteOpen && (
        <InviteMemberSheet
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          committeeId={inviteCommitteeId}
          committeeName={
            data.committees.find((c) => c.id === inviteCommitteeId)?.name
          }
          targetType={inviteCommitteeId ? "COMMITTEE" : "SUPERVISORY"}
          supervisoryLabel={supervisoryLabel}
          governanceTitles={
            governanceTitles.length > 0 ? governanceTitles : undefined
          }
          onSuccess={refresh}
        />
      )}
    </div>
  );
}

function latestOpenInvite(
  invites: OpenInvite[],
  userId: string,
  matches: (invite: OpenInvite) => boolean,
) {
  return (
    invites.find(
      (invite) =>
        invite.user.id === userId && !invite.acceptedAt && matches(invite),
    ) ?? null
  );
}

function unmatchedInvites(
  invites: OpenInvite[],
  memberUserIds: Set<string>,
  matches: (invite: OpenInvite) => boolean,
) {
  const seen = new Set<string>();
  return invites.filter((invite) => {
    if (invite.acceptedAt || !matches(invite)) return false;
    if (memberUserIds.has(invite.user.id)) return false;
    if (seen.has(invite.user.id)) return false;
    seen.add(invite.user.id);
    return true;
  });
}

function PersonLine({
  name,
  role,
  invite,
  tone,
}: {
  name: string;
  role: string;
  invite: OpenInvite | null;
  tone: "plain" | "soft";
}) {
  const expired =
    invite != null && new Date(invite.expiresAt).getTime() <= Date.now();
  return (
    <li
      className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm ${
        tone === "soft" ? "bg-white/70" : "bg-black/5"
      }`}
    >
      <span className="min-w-0">
        <span className="text-ink">{name}</span>
        <span className="text-muted"> · {role}</span>
        {invite ? (
          <span className="text-muted">
            {expired ? " · Invite expired" : " · Invite pending"}
          </span>
        ) : null}
      </span>
      {invite ? (
        <CopyLinkButton
          url={absoluteUrl(invitePath(invite.token))}
          label="Copy invite link"
          className="shrink-0"
        />
      ) : null}
    </li>
  );
}

function StructureNodeHeader({
  expanded,
  onToggle,
  name,
  meta,
  editing,
  draft,
  error,
  saving,
  renameLabel,
  onDraftChange,
  onBeginEdit,
  onSave,
  onCancel,
  trailing,
}: {
  expanded: boolean;
  onToggle: () => void;
  name: string;
  meta: string;
  editing: boolean;
  draft: string;
  error: string | null;
  saving: boolean;
  renameLabel: string;
  onDraftChange: (value: string) => void;
  onBeginEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  trailing: ReactNode;
}) {
  return (
    <div className="flex w-full items-center gap-2">
      <button
        type="button"
        className="shrink-0 rounded-lg p-1 text-ink"
        aria-expanded={expanded}
        aria-label={expanded ? "Collapse" : "Expand"}
        onClick={onToggle}
      >
        {expanded ? (
          <ChevronDown className="h-5 w-5" />
        ) : (
          <ChevronRight className="h-5 w-5" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            autoFocus
            disabled={saving}
            aria-label={renameLabel}
            className="w-full rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-base font-semibold text-ink outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15 disabled:opacity-50"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onSave();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onCancel();
              }
            }}
            onBlur={(e) => {
              if (!e.currentTarget.isConnected) return;
              const next = e.relatedTarget as HTMLElement | null;
              if (next?.closest("[data-rename-cancel], [data-rename-save]")) {
                return;
              }
              onSave();
            }}
            ref={(el) => {
              if (!el || el.dataset.placed) return;
              el.dataset.placed = "1";
              const end = el.value.length;
              el.setSelectionRange(end, end);
            }}
          />
        ) : (
          <button
            type="button"
            className="block w-full truncate text-left font-semibold text-ink"
            onClick={onToggle}
          >
            {name}
          </button>
        )}
        <p className="text-sm text-muted">{meta}</p>
        {editing && error ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : null}
      </div>
      {editing ? (
        <>
          <TouchButton
            data-rename-save=""
            onMouseDown={(e) => e.preventDefault()}
            onClick={onSave}
            disabled={saving || !draft.trim()}
            aria-label="Save name"
          >
            <Check className="h-4 w-4" />
          </TouchButton>
          <button
            type="button"
            data-rename-cancel=""
            className="rounded-xl p-3 text-muted"
            aria-label="Cancel rename"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onCancel}
          >
            <X className="h-4 w-4" />
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="rounded-xl p-3 text-muted hover:text-ink"
            aria-label={renameLabel}
            title={renameLabel}
            onClick={onBeginEdit}
          >
            <Pencil className="h-4 w-4" />
          </button>
          {trailing}
        </>
      )}
    </div>
  );
}
