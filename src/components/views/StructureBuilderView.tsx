"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { TouchButton } from "@/components/TouchButton";
import { FormSelect } from "@/components/FormSelect";
import { PeoplePickerField } from "@/components/people/PeoplePickerField";
import { FORM_FIELD_CLASS, FORM_FILTER_CLASS } from "@/lib/form-field";
import {
  COMMITTEE_TITLE_LABELS,
  ORG_MEMBER_ROLE_LABELS,
  SUPERVISORY_TITLE_LABELS,
  type CommitteeTitle,
  type SupervisoryTitle,
} from "@/lib/types";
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
  UserPlus,
  X,
} from "lucide-react";

type CommitteeInviteTitle = "CHAIR" | "SECRETARY" | "MEMBER";
type SupervisoryInviteTitle = "HEAD" | "SECRETARY" | "MEMBER";

type AddMemberTarget =
  | { kind: "supervisory"; title: SupervisoryInviteTitle }
  | { kind: "committee"; id: string; title: CommitteeInviteTitle };

const COMMITTEE_TITLE_VALUES = ["CHAIR", "SECRETARY", "MEMBER"] as const;
const SUPERVISORY_TITLE_VALUES = ["HEAD", "SECRETARY", "MEMBER"] as const;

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
  user: {
    id: string;
    name: string;
    email?: string | null;
    status?: "PENDING" | "ACTIVE" | "DISABLED" | null;
  };
};

type JsonBody = { error?: string; ok?: boolean; id?: string } | null;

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
  const [inviteTitle, setInviteTitle] = useState<
    CommitteeInviteTitle | undefined
  >();
  const [inviteSupervisoryTitle, setInviteSupervisoryTitle] = useState<
    SupervisoryInviteTitle | undefined
  >();
  const [saving, setSaving] = useState(false);
  const [nameEdit, setNameEdit] = useState<NameEdit | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [committeeErrors, setCommitteeErrors] = useState<
    Record<string, string>
  >({});
  const [invites, setInvites] = useState<OpenInvite[]>([]);
  const [asOf, setAsOf] = useState(0);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [titleDraft, setTitleDraft] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const saveLock = useRef(false);
  const cancelLock = useRef(false);
  const actionLock = useRef(false);
  const [committeeQuery, setCommitteeQuery] = useState("");
  const [addMember, setAddMember] = useState<AddMemberTarget | null>(null);
  const [addMemberError, setAddMemberError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);

  const supervisoryLabel =
    data?.organization.settings.supervisoryLabel ||
    appSettings?.supervisoryLabel ||
    "Supervisory Group";
  const committeeLabel =
    data?.organization.settings.committeeLabel ||
    appSettings?.committeeLabel ||
    "Committee";

  const refresh = useCallback(() => {
    const structure = fetch("/api/structure")
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (payload) setData(payload);
      })
      .catch(() => undefined);
    const inviteReq = fetch("/api/invites")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: OpenInvite[]) => {
        setInvites(
          Array.isArray(rows) ? rows.filter((invite) => !invite.acceptedAt) : [],
        );
        setAsOf(Date.now());
      })
      .catch(() => undefined);
    return Promise.all([structure, inviteReq]);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const clearCommitteeError = (committeeId: string) => {
    setCommitteeErrors((prev) => {
      if (!prev[committeeId]) return prev;
      const next = { ...prev };
      delete next[committeeId];
      return next;
    });
  };

  const addCommittee = async () => {
    const name = newCommittee.trim();
    if (!name || saving) return;
    setSaving(true);
    setAddError(null);
    try {
      const res = await fetch("/api/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add_committee", name }),
      });
      const body = await readJson(res);
      if (!res.ok) {
        setAddError(body?.error || "Could not add this committee");
        return;
      }
      setNewCommittee("");
      if (typeof body?.id === "string") {
        const id = body.id;
        setExpanded((current) => ({ ...current, [id]: true }));
      }
      void refresh();
    } finally {
      setSaving(false);
    }
  };

  const deleteCommittee = async (
    committeeId: string,
    name: string,
    memberCount: number,
  ) => {
    if (saving) return;
    const confirmed = confirm(
      `Delete ${name}? This removes the committee and its ${countMembers(memberCount)}.`,
    );
    if (!confirmed) return;
    setSaving(true);
    clearCommitteeError(committeeId);
    try {
      const res = await fetch("/api/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_committee", committeeId }),
      });
      const body = await readJson(res);
      if (!res.ok) {
        setCommitteeErrors((prev) => ({
          ...prev,
          [committeeId]: body?.error || "Could not delete this committee",
        }));
        return;
      }
      clearCommitteeError(committeeId);
      void refresh();
    } finally {
      setSaving(false);
    }
  };

  const openInvite = (
    committeeId: string | null,
    preset?: {
      title?: CommitteeInviteTitle;
      supervisoryTitle?: SupervisoryInviteTitle;
    },
  ) => {
    setInviteCommitteeId(committeeId);
    setInviteTitle(preset?.title);
    setInviteSupervisoryTitle(preset?.supervisoryTitle);
    setInviteOpen(true);
  };

  const runRowAction = async (key: string, task: () => Promise<void>) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setPendingAction(key);
    setRowError((current) => (current?.key === key ? null : current));
    try {
      await task();
      setRowError((current) => (current?.key === key ? null : current));
    } catch (err) {
      setRowError({
        key,
        message: err instanceof Error ? err.message : "Something went wrong",
      });
    } finally {
      actionLock.current = false;
      setPendingAction(null);
      setTitleDraft((draft) => (draft?.key === key ? null : draft));
    }
  };

  const resendInvite = (invite: OpenInvite, rowKey: string) => {
    void runRowAction(rowKey, async () => {
      await postJson(`/api/invites/${encodeURIComponent(invite.token)}/manage`, {
        action: "resend",
      });
      await refresh();
    });
  };

  const cancelInvite = (invite: OpenInvite, groupName: string, rowKey: string) => {
    const name = invite.user.name;
    const message = inviteCancelRemovesSeat(invite)
      ? `Cancel ${name}'s invite to ${groupName}? They will be removed from the group and the link will stop working.`
      : `Cancel ${name}'s invite to ${groupName}? The link will stop working and they will stay on the group.`;
    if (!confirm(message)) return;
    void runRowAction(rowKey, async () => {
      await postJson(`/api/invites/${encodeURIComponent(invite.token)}/manage`, {
        action: "cancel",
      });
      await refresh();
    });
  };

  const removeSupervisoryMember = (userId: string, name: string, rowKey: string) => {
    if (!confirm(`Remove ${name} from ${supervisoryLabel}?`)) return;
    void runRowAction(rowKey, async () => {
      await postJson("/api/supervisory", { action: "remove", userId });
      await refresh();
    });
  };

  const removeCommitteeMember = (
    userId: string,
    name: string,
    committeeId: string,
    committeeName: string,
    rowKey: string,
  ) => {
    if (!confirm(`Remove ${name} from ${committeeName}?`)) return;
    void runRowAction(rowKey, async () => {
      await postJson("/api/committees/members", {
        action: "remove",
        userId,
        committeeId,
      });
      await refresh();
    });
  };

  const changeSupervisoryTitle = (userId: string, title: string, rowKey: string) => {
    if (!isSupervisoryTitleChoice(title)) {
      setTitleDraft((draft) => (draft?.key === rowKey ? null : draft));
      return;
    }
    if (actionLock.current) return;
    setTitleDraft({ key: rowKey, value: title });
    void runRowAction(rowKey, async () => {
      if (title === "HEAD") {
        await postJson("/api/supervisory", { action: "set_head", userId });
      } else {
        await postJson("/api/supervisory", {
          action: "update",
          userId,
          title,
          isHead: false,
        });
      }
      await refresh();
    });
  };

  const changeCommitteeTitle = (
    userId: string,
    committeeId: string,
    title: string,
    rowKey: string,
  ) => {
    if (!isCommitteeTitleChoice(title)) {
      setTitleDraft((draft) => (draft?.key === rowKey ? null : draft));
      return;
    }
    if (actionLock.current) return;
    setTitleDraft({ key: rowKey, value: title });
    void runRowAction(rowKey, async () => {
      await postJson("/api/committees/members", { userId, committeeId, title });
      await refresh();
    });
  };

  const openAddMember = (target: AddMemberTarget) => {
    setAddMemberError(null);
    setAddMember(target);
    setExpanded((current) =>
      target.kind === "supervisory"
        ? { ...current, supervisory: true }
        : { ...current, [target.id]: true },
    );
  };

  const addExistingMember = async (userId: string) => {
    if (!userId || !addMember || addingMember || actionLock.current) return;
    const target = addMember;
    actionLock.current = true;
    setAddingMember(true);
    setAddMemberError(null);
    try {
      if (target.kind === "committee") {
        await postJson("/api/committees/members", {
          userId,
          committeeId: target.id,
          title: target.title,
        });
      } else {
        await postJson("/api/supervisory", {
          userId,
          title: target.title,
        });
        if (target.title === "HEAD") {
          await postJson("/api/supervisory", { action: "set_head", userId });
        }
      }
      setAddMember(null);
      await refresh();
    } catch (err) {
      setAddMemberError(
        err instanceof Error ? err.message : "Could not add member",
      );
      void refresh();
    } finally {
      actionLock.current = false;
      setAddingMember(false);
    }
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
        const body = await readJson(res);
        setNameError(body?.error || "Could not save name");
        return;
      }
      setNameEdit((currentEdit) => {
        if (!currentEdit) return null;
        if (edit.kind === "supervisory") {
          return currentEdit.kind === "supervisory" ? null : currentEdit;
        }
        return currentEdit.kind === "committee" && currentEdit.id === edit.id
          ? null
          : currentEdit;
      });
      if (edit.kind === "supervisory") refreshAppSettings();
      void refreshSession();
      void refresh();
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

  const now = asOf;
  const supervisoryMembers = data.supervisory?.members ?? [];
  const hasHead = supervisoryMembers.some(
    (member) => member.isHead || member.title === "HEAD",
  );
  const hasSecretary = supervisoryMembers.some(
    (member) => member.title === "SECRETARY",
  );
  const supervisoryInviteCounts = countInviteStates(
    invites,
    (invite) => invite.targetType === "SUPERVISORY",
    now,
  );
  const allInviteCounts = countInviteStates(invites, () => true, now);
  const committeesMissingChair = data.committees.filter(
    (committee) => !committee.members.some((member) => member.title === "CHAIR"),
  );
  const summary = structureSummary({
    supervisoryLabel,
    committeeLabel,
    hasHead,
    committeesMissingChair,
    waiting: allInviteCounts.pending,
    expired: allInviteCounts.expired,
  });
  const supervisoryChips = statusChips({
    memberCount: supervisoryMembers.length,
    noHead: !hasHead,
    pendingInvites: supervisoryInviteCounts.pending,
    expiredInvites: supervisoryInviteCounts.expired,
  });
  const supervisoryMemberIds = new Set(
    supervisoryMembers.map((member) => member.user.id),
  );
  const rowBusy = pendingAction !== null;
  const committeeQueryNormalized = committeeQuery.trim().toLowerCase();
  const visibleCommittees = committeeQueryNormalized
    ? data.committees.filter((committee) =>
        committee.name.toLowerCase().includes(committeeQueryNormalized),
      )
    : data.committees;
  const setAllNodesExpanded = (open: boolean) => {
    setExpanded((current) => {
      const next: Record<string, boolean> = { ...current, supervisory: open };
      for (const committee of data.committees) next[committee.id] = open;
      return next;
    });
  };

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
          Visual tree for {data.organization.name}. Click a node to expand it.
          Use Invite to add someone, or the pencil to rename.
        </p>
        <p className="mt-1 text-sm text-ink">{summary}</p>
      </div>

      <div className="rounded-2xl border border-border bg-surface-raised p-4">
        <p className="text-sm font-medium text-muted">Organization</p>
        <p className="text-xl font-semibold text-ink">{data.organization.name}</p>
        <p className="text-sm text-muted">
          You: {orgRoleLabel(user?.organization?.orgRole)}
        </p>
      </div>

      <div className="ml-4 space-y-4 border-l-2 border-dashed border-border pl-4">
        <div className="rounded-2xl border border-amber-200/60 bg-amber-50/40 p-4">
          <StructureNodeHeader
            expanded={!!expanded.supervisory}
            onToggle={() =>
              setExpanded((e) => ({ ...e, supervisory: !e.supervisory }))
            }
            name={supervisoryLabel}
            meta={countMembers(supervisoryMembers.length)}
            chips={supervisoryChips}
            editing={nameEdit?.kind === "supervisory"}
            draft={
              nameEdit?.kind === "supervisory" ? nameEdit.value : supervisoryLabel
            }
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
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <TouchButton onClick={() => openInvite(null)}>
                  <UserPlus className="h-4 w-4" />
                  Invite
                </TouchButton>
                <TouchButton
                  variant="ghost"
                  onClick={() =>
                    openAddMember({ kind: "supervisory", title: "MEMBER" })
                  }
                >
                  Add member
                </TouchButton>
              </div>
            }
          />
          {addMember?.kind === "supervisory" ? (
            <AddExistingMemberPanel
              title={addMember.title}
              options={SUPERVISORY_TITLE_VALUES.map((value) => ({
                value,
                label: SUPERVISORY_TITLE_LABELS[value],
              }))}
              excludeIds={supervisoryMembers.map((member) => member.user.id)}
              pickerTitle={`Add member to ${supervisoryLabel}`}
              busy={addingMember}
              error={addMemberError}
              onTitleChange={(title) => {
                if (!isSupervisoryTitleChoice(title)) return;
                setAddMember({ kind: "supervisory", title });
              }}
              onConfirm={(ids) => {
                const userId = ids[0];
                if (userId) void addExistingMember(userId);
              }}
              onCancel={() => {
                setAddMember(null);
                setAddMemberError(null);
              }}
            />
          ) : null}
          {expanded.supervisory && (
            <ul className="mt-3 space-y-2">
              {!hasHead && (
                <EmptyRoleRow
                  label="Head"
                  tone="soft"
                  onInvite={() =>
                    openInvite(null, { supervisoryTitle: "HEAD" })
                  }
                  onAdd={() =>
                    openAddMember({ kind: "supervisory", title: "HEAD" })
                  }
                />
              )}
              {!hasSecretary && (
                <EmptyRoleRow
                  label="Secretary"
                  tone="soft"
                  onInvite={() =>
                    openInvite(null, { supervisoryTitle: "SECRETARY" })
                  }
                  onAdd={() =>
                    openAddMember({ kind: "supervisory", title: "SECRETARY" })
                  }
                />
              )}
              {supervisoryMembers.map((m) => {
                const rowKey = `sup:${m.user.id}`;
                const serverTitle = supervisorySelectValue(m);
                const invite = latestOpenInvite(
                  invites,
                  m.user.id,
                  (item) => item.targetType === "SUPERVISORY",
                );
                return (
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
                    invite={invite}
                    now={now}
                    tone="soft"
                    titleValue={
                      titleDraft?.key === rowKey ? titleDraft.value : serverTitle
                    }
                    titleOptions={titleChoices(
                      SUPERVISORY_TITLE_VALUES,
                      SUPERVISORY_TITLE_LABELS,
                      serverTitle,
                    )}
                    onTitleChange={(title) =>
                      changeSupervisoryTitle(m.user.id, title, rowKey)
                    }
                    onResend={
                      invite ? () => resendInvite(invite, rowKey) : undefined
                    }
                    onCancel={
                      invite
                        ? () => cancelInvite(invite, supervisoryLabel, rowKey)
                        : undefined
                    }
                    onRemove={() =>
                      removeSupervisoryMember(m.user.id, m.user.name, rowKey)
                    }
                    busy={rowBusy}
                    error={rowError?.key === rowKey ? rowError.message : null}
                  />
                );
              })}
              {unmatchedInvites(
                invites,
                supervisoryMemberIds,
                (invite) => invite.targetType === "SUPERVISORY",
              ).map((invite) => {
                const rowKey = `sup-invite:${invite.id}`;
                return (
                  <PersonLine
                    key={invite.id}
                    name={invite.user.name}
                    role="Invited"
                    invite={invite}
                    now={now}
                    tone="soft"
                    onResend={() => resendInvite(invite, rowKey)}
                    onCancel={() =>
                      cancelInvite(invite, supervisoryLabel, rowKey)
                    }
                    busy={rowBusy}
                    error={rowError?.key === rowKey ? rowError.message : null}
                  />
                );
              })}
              {!supervisoryMembers.length &&
                supervisoryInviteCounts.pending + supervisoryInviteCounts.expired ===
                  0 && <li className="text-sm text-muted">No members yet</li>}
            </ul>
          )}
        </div>

        <div className="ml-6 space-y-3 border-l-2 border-dashed border-border pl-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold text-ink">{committeeLabel}s</h2>
            <input
              className={`${FORM_FILTER_CLASS} min-w-[10rem] flex-1`}
              placeholder={`Find a ${committeeLabel.toLowerCase()}`}
              aria-label={`Find a ${committeeLabel.toLowerCase()}`}
              value={committeeQuery}
              onChange={(e) => setCommitteeQuery(e.target.value)}
            />
            <button
              type="button"
              className="h-10 px-1 text-sm font-medium text-ink"
              onClick={() => setAllNodesExpanded(true)}
            >
              Expand all
            </button>
            <button
              type="button"
              className="h-10 px-1 text-sm font-medium text-ink"
              onClick={() => setAllNodesExpanded(false)}
            >
              Collapse all
            </button>
          </div>
          {committeeQuery.trim() && visibleCommittees.length === 0 ? (
            <p className="text-sm text-muted">
              No {committeeLabel.toLowerCase()} matches.
            </p>
          ) : null}
          {visibleCommittees.map((c) => {
            const hasChair = c.members.some((member) => member.title === "CHAIR");
            const committeeInviteCounts = countInviteStates(
              invites,
              (invite) => invite.committeeId === c.id,
              now,
            );
            const chips = statusChips({
              memberCount: c._count.members,
              noChair: !hasChair,
              pendingInvites: committeeInviteCounts.pending,
              expiredInvites: committeeInviteCounts.expired,
            });
            const memberIds = new Set(c.members.map((member) => member.user.id));
            return (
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
                  meta={countMembers(c._count.members)}
                  chips={chips}
                  note={hasChair ? chairLine(c.members) : undefined}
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
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <TouchButton onClick={() => openInvite(c.id)}>
                        <UserPlus className="h-4 w-4" />
                        Invite
                      </TouchButton>
                      <TouchButton
                        variant="ghost"
                        onClick={() =>
                          openAddMember({
                            kind: "committee",
                            id: c.id,
                            title: "MEMBER",
                          })
                        }
                      >
                        Add member
                      </TouchButton>
                    </div>
                  }
                />
                {committeeErrors[c.id] ? (
                  <p className="mt-2 text-sm text-red-600" role="alert">
                    {committeeErrors[c.id]}
                  </p>
                ) : null}
                {addMember?.kind === "committee" && addMember.id === c.id ? (
                  <AddExistingMemberPanel
                    title={addMember.title}
                    options={COMMITTEE_TITLE_VALUES.map((value) => ({
                      value,
                      label: COMMITTEE_TITLE_LABELS[value],
                    }))}
                    excludeIds={c.members.map((member) => member.user.id)}
                    pickerTitle={`Add member to ${c.name}`}
                    busy={addingMember}
                    error={addMemberError}
                    onTitleChange={(title) => {
                      if (!isCommitteeTitleChoice(title)) return;
                      setAddMember({ kind: "committee", id: c.id, title });
                    }}
                    onConfirm={(ids) => {
                      const userId = ids[0];
                      if (userId) void addExistingMember(userId);
                    }}
                    onCancel={() => {
                      setAddMember(null);
                      setAddMemberError(null);
                    }}
                  />
                ) : null}
                {expanded[c.id] && (
                  <ul className="mt-3 space-y-2">
                    {!hasChair && (
                      <EmptyRoleRow
                        label="Chair"
                        tone="plain"
                        onInvite={() => openInvite(c.id, { title: "CHAIR" })}
                        onAdd={() =>
                          openAddMember({
                            kind: "committee",
                            id: c.id,
                            title: "CHAIR",
                          })
                        }
                      />
                    )}
                    {c.members.map((m) => {
                      const rowKey = `com:${c.id}:${m.user.id}`;
                      const invite = latestOpenInvite(
                        invites,
                        m.user.id,
                        (item) => item.committeeId === c.id,
                      );
                      return (
                        <PersonLine
                          key={m.id}
                          name={m.user.name}
                          role={committeeRoleLabel(m.title, m.customTitle)}
                          invite={invite}
                          now={now}
                          tone="plain"
                          titleValue={
                            titleDraft?.key === rowKey ? titleDraft.value : m.title
                          }
                          titleOptions={titleChoices(
                            COMMITTEE_TITLE_VALUES,
                            COMMITTEE_TITLE_LABELS,
                            m.title,
                          )}
                          onTitleChange={(title) =>
                            changeCommitteeTitle(m.user.id, c.id, title, rowKey)
                          }
                          onResend={
                            invite ? () => resendInvite(invite, rowKey) : undefined
                          }
                          onCancel={
                            invite
                              ? () => cancelInvite(invite, c.name, rowKey)
                              : undefined
                          }
                          onRemove={() =>
                            removeCommitteeMember(
                              m.user.id,
                              m.user.name,
                              c.id,
                              c.name,
                              rowKey,
                            )
                          }
                          busy={rowBusy}
                          error={
                            rowError?.key === rowKey ? rowError.message : null
                          }
                        />
                      );
                    })}
                    {unmatchedInvites(
                      invites,
                      memberIds,
                      (invite) => invite.committeeId === c.id,
                    ).map((invite) => {
                      const rowKey = `com-invite:${invite.id}`;
                      return (
                        <PersonLine
                          key={invite.id}
                          name={invite.user.name}
                          role="Invited"
                          invite={invite}
                          now={now}
                          tone="plain"
                          onResend={() => resendInvite(invite, rowKey)}
                          onCancel={() => cancelInvite(invite, c.name, rowKey)}
                          busy={rowBusy}
                          error={
                            rowError?.key === rowKey ? rowError.message : null
                          }
                        />
                      );
                    })}
                    {!c.members.length &&
                      committeeInviteCounts.pending +
                        committeeInviteCounts.expired ===
                        0 && (
                        <li className="text-sm text-muted">No members yet</li>
                      )}
                  </ul>
                )}
                <div className="mt-3 flex justify-end border-t border-border pt-3">
                  <button
                    type="button"
                    className="text-sm font-medium text-red-600 disabled:opacity-50"
                    disabled={saving}
                    aria-label={`Delete ${c.name}`}
                    onClick={() =>
                      void deleteCommittee(c.id, c.name, c._count.members)
                    }
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap gap-2 rounded-2xl border border-dashed border-border p-4">
            <input
              className={`${FORM_FIELD_CLASS} flex-1`}
              placeholder={`New ${committeeLabel.toLowerCase()} name`}
              value={newCommittee}
              onChange={(e) => {
                setNewCommittee(e.target.value);
                if (addError) setAddError(null);
              }}
            />
            <TouchButton
              onClick={() => void addCommittee()}
              disabled={saving || !newCommittee.trim()}
            >
              <Plus className="h-4 w-4" />
              Add
            </TouchButton>
            {addError ? (
              <p className="w-full text-sm text-red-600" role="alert">
                {addError}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {inviteOpen && (
        <InviteMemberSheet
          key={`${inviteCommitteeId ?? "supervisory"}:${inviteTitle ?? ""}:${inviteSupervisoryTitle ?? ""}`}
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
          initialTitle={inviteCommitteeId ? inviteTitle : undefined}
          initialSupervisoryTitle={
            inviteCommitteeId ? undefined : inviteSupervisoryTitle
          }
          onSuccess={refresh}
        />
      )}
    </div>
  );
}

function countMembers(count: number) {
  return `${count} ${count === 1 ? "member" : "members"}`;
}

function chairLine(members: { title: string; user: { name: string } }[]) {
  const names = members
    .filter((member) => member.title === "CHAIR")
    .map((member) => member.user.name);
  return names.length ? `Chair: ${names.join(", ")}` : "";
}

function inviteCount(count: number) {
  return `${count} ${count === 1 ? "invite" : "invites"}`;
}

function structureSummary(input: {
  supervisoryLabel: string;
  committeeLabel: string;
  hasHead: boolean;
  committeesMissingChair: { name: string }[];
  waiting: number;
  expired: number;
}) {
  const notes: string[] = [];
  if (!input.hasHead) {
    notes.push(`${input.supervisoryLabel} has no head`);
  }
  if (input.committeesMissingChair.length === 1) {
    notes.push(`${input.committeesMissingChair[0].name} has no chair`);
  } else if (input.committeesMissingChair.length > 1) {
    notes.push(
      `${input.committeesMissingChair.length} ${input.committeeLabel.toLowerCase()}s have no chair`,
    );
  }
  if (input.waiting > 0 && input.expired > 0) {
    notes.push(
      `${inviteCount(input.waiting)} waiting, ${inviteCount(input.expired)} expired`,
    );
  } else if (input.waiting > 0) {
    notes.push(`${inviteCount(input.waiting)} waiting`);
  } else if (input.expired > 0) {
    notes.push(`${inviteCount(input.expired)} expired`);
  }
  if (notes.length === 0) {
    return "Ready. The head is set and every committee has a chair.";
  }
  return `${notes.join(". ")}.`;
}

function statusChips(flags: {
  memberCount: number;
  noHead?: boolean;
  noChair?: boolean;
  pendingInvites: number;
  expiredInvites: number;
}) {
  const chips: string[] = [];
  if (flags.memberCount === 0) chips.push("Empty");
  if (flags.noChair) chips.push("No chair");
  if (flags.noHead) chips.push("No head");
  if (flags.pendingInvites > 0) chips.push("Invite pending");
  if (flags.expiredInvites > 0) chips.push("Invite expired");
  return chips;
}

function countInviteStates(
  invites: OpenInvite[],
  matches: (invite: OpenInvite) => boolean,
  now: number,
) {
  let pending = 0;
  let expired = 0;
  for (const invite of invites) {
    if (invite.acceptedAt || !matches(invite)) continue;
    if (new Date(invite.expiresAt).getTime() <= now) expired += 1;
    else pending += 1;
  }
  return { pending, expired };
}

function orgRoleLabel(role: string | null | undefined) {
  if (!role) return "Member";
  if (Object.prototype.hasOwnProperty.call(ORG_MEMBER_ROLE_LABELS, role)) {
    return ORG_MEMBER_ROLE_LABELS[role as keyof typeof ORG_MEMBER_ROLE_LABELS];
  }
  return role;
}

function committeeRoleLabel(title: string, customTitle?: string | null) {
  if (customTitle) return customTitle;
  if (Object.prototype.hasOwnProperty.call(COMMITTEE_TITLE_LABELS, title)) {
    return COMMITTEE_TITLE_LABELS[title as CommitteeTitle];
  }
  return title;
}

function titleChoices<T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
  current: string,
) {
  const options: { value: string; label: string }[] = values.map((value) => ({
    value,
    label: labels[value],
  }));
  if (current && !values.some((value) => value === current)) {
    const known = Object.prototype.hasOwnProperty.call(labels, current);
    options.push({
      value: current,
      label: known ? labels[current as T] : current,
    });
  }
  return options;
}

function supervisorySelectValue(member: {
  isHead: boolean;
  title?: SupervisoryTitle;
}) {
  if (member.isHead || member.title === "HEAD") return "HEAD";
  if (
    member.title === "SECRETARY" ||
    member.title === "MEMBER" ||
    member.title === "CUSTOM"
  ) {
    return member.title;
  }
  return "MEMBER";
}

function isCommitteeTitleChoice(
  title: string,
): title is CommitteeInviteTitle {
  return title === "CHAIR" || title === "SECRETARY" || title === "MEMBER";
}

function isSupervisoryTitleChoice(
  title: string,
): title is SupervisoryInviteTitle {
  return title === "HEAD" || title === "SECRETARY" || title === "MEMBER";
}

/** Pending accounts, and invites with no status that were never accepted, lose the seat. */
function inviteCancelRemovesSeat(invite: OpenInvite) {
  const status = invite.user.status;
  if (status === "PENDING") return true;
  if (status == null || status === "") return !invite.acceptedAt;
  return false;
}

async function readJson(res: Response): Promise<JsonBody> {
  return (await res.json().catch(() => null)) as JsonBody;
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await readJson(res);
  if (!res.ok) {
    throw new Error(data?.error || "Request failed");
  }
  return data;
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

function EmptyRoleRow({
  label,
  tone,
  onInvite,
  onAdd,
}: {
  label: string;
  tone: "plain" | "soft";
  onInvite: () => void;
  onAdd?: () => void;
}) {
  return (
    <li
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ${
        tone === "soft" ? "bg-white/70" : "bg-black/5"
      }`}
    >
      <span className="text-muted">{label} — empty</span>
      <div className="flex flex-wrap items-center gap-2">
        <TouchButton onClick={onInvite}>
          <UserPlus className="h-4 w-4" />
          Invite
        </TouchButton>
        {onAdd ? (
          <TouchButton variant="ghost" onClick={onAdd}>
            Add member
          </TouchButton>
        ) : null}
      </div>
    </li>
  );
}

function PersonLine({
  name,
  role,
  invite,
  now,
  tone,
  titleValue,
  titleOptions,
  onTitleChange,
  onResend,
  onCancel,
  onRemove,
  busy,
  error,
}: {
  name: string;
  role: string;
  invite: OpenInvite | null;
  now: number;
  tone: "plain" | "soft";
  titleValue?: string;
  titleOptions?: { value: string; label: string }[];
  onTitleChange?: (title: string) => void;
  onResend?: () => void;
  onCancel?: () => void;
  onRemove?: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  const expired =
    invite != null && new Date(invite.expiresAt).getTime() <= now;
  return (
    <li
      className={`rounded-xl px-3 py-2 text-sm ${
        tone === "soft" ? "bg-white/70" : "bg-black/5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="text-ink">{name}</span>
          <span className="text-muted"> · {role}</span>
          {invite ? (
            <span className="text-muted">
              {expired ? " · Invite expired" : " · Invite pending"}
            </span>
          ) : null}
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {invite ? (
            <CopyLinkButton
              url={absoluteUrl(invitePath(invite.token))}
              label="Copy invite link"
              className="shrink-0"
            />
          ) : null}
          {invite && onResend ? (
            <RowButton onClick={onResend} disabled={busy}>
              Resend
            </RowButton>
          ) : null}
          {invite && onCancel ? (
            <RowButton onClick={onCancel} disabled={busy} tone="danger">
              Cancel invite
            </RowButton>
          ) : null}
          {titleOptions && titleValue != null && onTitleChange ? (
            <select
              aria-label={`Title for ${name}`}
              disabled={busy}
              className={`${FORM_FILTER_CLASS} w-auto max-w-full`}
              value={titleValue}
              onChange={(e) => onTitleChange(e.target.value)}
            >
              {titleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : null}
          {onRemove ? (
            <RowButton onClick={onRemove} disabled={busy} tone="danger">
              Remove
            </RowButton>
          ) : null}
        </div>
      </div>
      {error ? (
        <p className="mt-1 text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function RowButton({
  children,
  onClick,
  disabled,
  tone = "default",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center text-sm font-medium touch-target disabled:opacity-50 ${
        tone === "danger" ? "text-red-600" : "text-primary hover:text-primary/80"
      }`}
    >
      {children}
    </button>
  );
}

function StructureNodeHeader({
  expanded,
  onToggle,
  name,
  meta,
  chips,
  note,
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
  chips?: string[];
  note?: string;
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
    <div className="flex w-full flex-wrap items-center gap-2">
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
      <div className="min-w-[8rem] flex-1">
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
        <p className="text-sm text-muted">
          {meta}
          {!expanded && note ? (
            <span className="text-ink"> · {note}</span>
          ) : null}
        </p>
        {!expanded && chips && chips.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {chips.map((chip) => (
              <span
                key={chip}
                className="rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-medium text-ink"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : null}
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

function AddExistingMemberPanel({
  title,
  options,
  excludeIds,
  pickerTitle,
  busy,
  error,
  onTitleChange,
  onConfirm,
  onCancel,
}: {
  title: string;
  options: { value: string; label: string }[];
  excludeIds: string[];
  pickerTitle: string;
  busy: boolean;
  error: string | null;
  onTitleChange: (title: string) => void;
  onConfirm: (userIds: string[]) => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-border bg-white/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">Add an existing member</p>
        <button
          type="button"
          className="text-sm font-medium text-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">Title</span>
        <FormSelect
          aria-label="Title"
          value={title}
          disabled={busy}
          onChange={(e) => onTitleChange(e.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </FormSelect>
      </label>
      <PeoplePickerField
        mode="single"
        excludeIds={excludeIds}
        placeholder="Choose a person…"
        title={pickerTitle}
        disabled={busy}
        onConfirm={(ids) => onConfirm(ids)}
      />
      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
