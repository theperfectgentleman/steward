"use client";

import { useEffect, useState } from "react";
import { TouchButton } from "@/components/TouchButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { InviteMemberSheet } from "@/components/InviteMemberSheet";
import { EditOrgSheet } from "@/components/EditOrgSheet";
import { PeoplePickerField } from "@/components/people/PeoplePickerField";
import { useApp } from "@/providers/AppProvider";
import { USER_ROLE_LABELS, isOrgAdmin, SUPERVISORY_TITLE_LABELS, type SupervisoryTitle, type UserRole } from "@/lib/types";
import { toPermissionUser } from "@/lib/permissions-client";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { formatDateTime } from "@/lib/dates";
import { FormSelect } from "@/components/FormSelect";
import { FORM_FIELD_CLASS } from "@/lib/form-field";
import { Check } from "lucide-react";

type User = {
  id: string;
  name: string;
  email?: string;
  role: UserRole;
  orgRole?: UserRole;
};

type Committee = {
  id: string;
  charterLetter: string | null;
  name: string;
  budget?: number | null;
  reportingFrequency?: string | null;
  description?: string | null;
};

const REPORTING_OPTIONS = ["Weekly", "Biweekly", "Monthly", "Quarterly"];

export function AdminView() {
  const { user, appSettings, refreshAppSettings } = useApp();
  const budgetsEnabled = appSettings?.committeeBudgetsEnabled === true;
  const canToggleBudgets = user ? isOrgAdmin(toPermissionUser(user)) : false;
  const [users, setUsers] = useState<User[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [selectedCommittees, setSelectedCommittees] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState<"CHAIR" | "SECRETARY" | "MEMBER">("MEMBER");
  const [form, setForm] = useState({ name: "", email: "", phone: "", role: "ORG_PARTICIPANT" as UserRole });
  const [userActionError, setUserActionError] = useState("");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [existingAdded, setExistingAdded] = useState(false);
  const [supervisoryRoster, setSupervisoryRoster] = useState<{
    members: {
      id: string;
      isHead: boolean;
      title?: SupervisoryTitle;
      customTitle?: string | null;
      canViewAll?: boolean;
      canApproveOptional?: boolean;
      user: User;
    }[];
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<{ id: string; action: string; createdAt: string; actor: { name: string } }[]>([]);
  const [saving, setSaving] = useState(false);
  const [editingCommittee, setEditingCommittee] = useState<string | null>(null);
  const [metaForm, setMetaForm] = useState({
    budget: "",
    reportingFrequency: "Monthly",
    description: "",
  });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCommitteeId, setInviteCommitteeId] = useState<string | null>(null);
  const [editOrgOpen, setEditOrgOpen] = useState(false);

  const refresh = () => {
    fetch("/api/users").then((r) => r.json()).then(setUsers);
    fetch("/api/committees?scope=all&meta=true")
      .then((r) => r.json())
      .then(setCommittees);
    fetch("/api/supervisory").then((r) => r.json()).then(setSupervisoryRoster).catch(() => undefined);
    fetch("/api/audit?limit=20").then((r) => r.json()).then(setAuditLogs).catch(() => undefined);
  };

  useEffect(() => {
    refresh();
  }, []);

  const addUser = async (mode: "invite" | "create") => {
    if (!form.email.trim() && !form.phone.trim()) return;
    setSaving(true);
    setUserActionError("");
    setInviteUrl(null);
    setTemporaryPassword(null);
    setExistingAdded(false);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not add user");
      if (data.type === "invite") {
        setInviteUrl(data.inviteUrl ?? null);
      } else if (data.type === "created") {
        setTemporaryPassword(data.temporaryPassword ?? null);
      } else if (data.type === "existing") {
        setExistingAdded(true);
      }
      setForm({ name: "", email: "", phone: "", role: "ORG_PARTICIPANT" });
      refresh();
    } catch (e) {
      setUserActionError(e instanceof Error ? e.message : "Could not add user");
    } finally {
      setSaving(false);
    }
  };

  const assignCommittees = async () => {
    if (!selectedUser || selectedCommittees.size === 0) return;
    setSaving(true);
    try {
      await Promise.all(
        [...selectedCommittees].map((committeeId) =>
          fetch("/api/committees/members", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: selectedUser, committeeId, title }),
          }),
        ),
      );
      setSelectedCommittees(new Set());
      refresh();
    } finally {
      setSaving(false);
    }
  };

  const toggleCommittee = (id: string) => {
    setSelectedCommittees((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openMetaEditor = (c: Committee) => {
    setEditingCommittee(c.id);
    setMetaForm({
      budget: c.budget != null ? String(c.budget) : "",
      reportingFrequency: c.reportingFrequency ?? "Monthly",
      description: c.description ?? "",
    });
  };

  const saveMeta = async () => {
    if (!editingCommittee) return;
    setSaving(true);
    try {
      await fetch("/api/committees", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingCommittee,
          ...(budgetsEnabled && {
            budget: metaForm.budget === "" ? null : Number(metaForm.budget),
          }),
          reportingFrequency: metaForm.reportingFrequency,
          description: metaForm.description || null,
        }),
      });
      setEditingCommittee(null);
      refresh();
    } finally {
      setSaving(false);
    }
  };

  const toggleBudgets = async () => {
    if (!canToggleBudgets) return;
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          committeeBudgetsEnabled: !budgetsEnabled,
        }),
      });
      if (res.ok) {
        refreshAppSettings();
        refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const supervisoryLabel =
    user?.organization?.settings.supervisoryLabel ?? "Governance";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-charcoal tracking-tight">Admin</h1>
        <p className="text-muted mt-0.5 text-sm font-medium">
          Users, structure, RBAC, supervisory roster & committee config
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditOrgOpen(true)}
            className="rounded-xl border border-charcoal/15 px-4 py-2 text-sm font-semibold hover:bg-surface cursor-pointer transition-colors"
          >
            Edit organization
          </button>
          <a
            href="/admin/structure"
            className="rounded-xl border border-charcoal/15 px-4 py-2 text-sm font-semibold"
          >
            Structure builder
          </a>
          <a
            href="/admin/rbac"
            className="rounded-xl border border-charcoal/15 px-4 py-2 text-sm font-semibold"
          >
            RBAC & policies
          </a>
        </div>
      </div>

      {canToggleBudgets && (
        <section className="rounded-xl border border-charcoal/10 bg-white p-4 shadow-xs">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-charcoal uppercase tracking-wider text-accent">
                Feature settings
              </h2>
              <p className="text-sm text-muted mt-1 max-w-xl">
                Committee budgets are hidden by default. Enable this to show
                operational budget amounts on committee overviews and in admin
                configuration.
              </p>
            </div>
            <TouchButton
              variant={budgetsEnabled ? "primary" : "ghost"}
              disabled={saving}
              onClick={toggleBudgets}
              className="shrink-0"
            >
              {budgetsEnabled ? "Budgets enabled" : "Enable budgets"}
            </TouchButton>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-accent/20 bg-accent/5 p-4">
        <h2 className="text-sm font-bold text-charcoal">Member invites</h2>
        <p className="text-sm text-muted mt-2">
          Invite committee members by email, SMS, or shareable link. They confirm their
          details, verify via OTP, and set a password.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {committees.slice(0, 6).map((c) => (
            <TouchButton
              key={c.id}
              size="md"
              variant="secondary"
              onClick={() => {
                setInviteCommitteeId(c.id);
                setInviteOpen(true);
              }}
            >
              Invite to {c.charterLetter ? c.charterLetter.toUpperCase() : c.name}
            </TouchButton>
          ))}
        </div>
      </section>

      <InviteMemberSheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        committeeId={inviteCommitteeId ?? ""}
        committeeName={
          committees.find((c) => c.id === inviteCommitteeId)?.name
        }
      />

      <EditOrgSheet
        open={editOrgOpen}
        onClose={() => setEditOrgOpen(false)}
      />

      <section className="rounded-2xl border border-accent/20 bg-accent/5 p-4">
        <h2 className="text-sm font-bold text-charcoal">Planned</h2>
        <ul className="text-sm text-muted mt-2 space-y-1 list-disc pl-5">
          <li>SMS notifications</li>
        </ul>
      </section>

      <section className="bg-white rounded-xl border border-charcoal/5 p-4 space-y-3 shadow-xs">
        <h2 className="font-bold text-charcoal text-sm uppercase tracking-wider text-accent">
          {supervisoryLabel} Roster
        </h2>
        <ul className="space-y-2">
          {(supervisoryRoster?.members ?? []).map((m) => {
            const titleLabel =
              m.customTitle ||
              SUPERVISORY_TITLE_LABELS[(m.title as SupervisoryTitle) ?? "MEMBER"];
            return (
            <li key={m.id} className="flex flex-col gap-2 p-3 rounded-xl border border-charcoal/10 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <span className="font-medium text-charcoal block">
                  {m.user.name} {m.isHead && <span className="text-xs text-accent">(Head)</span>}
                </span>
                <span className="text-xs text-muted">{titleLabel}</span>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted">
                  {m.canViewAll ? <span>View all committees</span> : null}
                  {m.canApproveOptional ? <span>Optional approver</span> : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <FormSelect
                  value={(m.title as SupervisoryTitle) ?? "MEMBER"}
                  onChange={(e) =>
                    fetch("/api/supervisory", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "update",
                        userId: m.user.id,
                        title: e.target.value,
                      }),
                    }).then(refresh)
                  }
                  className="text-xs"
                >
                  {Object.entries(SUPERVISORY_TITLE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </FormSelect>
                <label className="flex items-center gap-1 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={!!m.canViewAll}
                    onChange={(e) =>
                      fetch("/api/supervisory", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "update",
                          userId: m.user.id,
                          canViewAll: e.target.checked,
                        }),
                      }).then(refresh)
                    }
                  />
                  View all
                </label>
                {!m.isHead && (
                  <TouchButton
                    size="md"
                    variant="secondary"
                    onClick={() =>
                      fetch("/api/supervisory", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "set_head", userId: m.user.id }),
                      }).then(refresh)
                    }
                  >
                    Set head
                  </TouchButton>
                )}
                <TouchButton
                  size="md"
                  variant="ghost"
                  onClick={() =>
                    fetch("/api/supervisory", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "remove", userId: m.user.id }),
                    }).then(refresh)
                  }
                >
                  Remove
                </TouchButton>
              </div>
            </li>
            );
          })}
        </ul>
        <PeoplePickerField
          mode="single"
          excludeIds={
            supervisoryRoster?.members.map((m) => m.user.id) ?? []
          }
          placeholder={`Add ${supervisoryLabel} member…`}
          title={`Add ${supervisoryLabel} member`}
          onConfirm={(ids) => {
            const userId = ids[0];
            if (!userId) return;
            fetch("/api/supervisory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId, action: "add" }),
            }).then(refresh);
          }}
        />
      </section>

      <section className="bg-white rounded-xl border border-charcoal/5 p-4 space-y-3 shadow-xs">
        <h2 className="font-bold text-charcoal text-sm uppercase tracking-wider text-accent">Audit Log</h2>
        {auditLogs.length === 0 ? (
          <p className="text-sm text-muted">No activity logged yet.</p>
        ) : (
          <ul className="space-y-2 max-h-48 overflow-y-auto text-sm">
            {auditLogs.map((log) => (
              <li key={log.id} className="text-charcoal">
                <span className="font-medium">{log.actor.name}</span> — {log.action}
                <time className="text-xs text-muted block">
                  {formatDateTime(log.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2 items-start">
        {/* Left Column: Create User and Assign Committee */}
        <div className="space-y-4">
          <section className="bg-white rounded-xl border border-charcoal/5 p-4 space-y-3 shadow-xs">
            <h2 className="font-bold text-charcoal text-sm uppercase tracking-wider text-accent">Add user</h2>
            <p className="text-sm text-muted">
              Look up by email or phone. Existing people get invited into this
              org. New people get an invite to create an account, or you can
              create the account and give them a temporary password.
            </p>
            <div className="space-y-3">
              {(["name", "email", "phone"] as const).map((field) => (
                <input
                  key={field}
                  type={field === "email" ? "email" : "text"}
                  placeholder={
                    field === "name"
                      ? "Name (required for new people)"
                      : field.charAt(0).toUpperCase() + field.slice(1)
                  }
                  value={form[field]}
                  onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                  className={FORM_FIELD_CLASS}
                />
              ))}
              <FormSelect
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
              >
                {Object.entries(USER_ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </FormSelect>
              {userActionError && (
                <p className="text-sm text-accent bg-accent/10 rounded-xl p-3">
                  {userActionError}
                </p>
              )}
              {existingAdded && (
                <p className="text-sm text-charcoal bg-primary/10 rounded-xl p-3">
                  That person already has an account. They&apos;ve been added to
                  this organization.
                </p>
              )}
              {inviteUrl && (
                <div className="space-y-2">
                  <p className="text-sm text-muted">
                    Invite sent. You can also copy the link.
                  </p>
                  <CopyLinkButton url={inviteUrl} label="Copy invite link" />
                </div>
              )}
              {temporaryPassword && (
                <p className="text-sm text-charcoal bg-primary/10 rounded-xl p-3 break-all">
                  Account created. Temporary password:{" "}
                  <span className="font-mono font-semibold">{temporaryPassword}</span>
                  . They must change it on first sign-in.
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <TouchButton
                  size="lg"
                  className="w-full"
                  disabled={saving || (!form.email.trim() && !form.phone.trim())}
                  onClick={() => addUser("invite")}
                >
                  Send invite
                </TouchButton>
                <TouchButton
                  size="lg"
                  variant="secondary"
                  className="w-full"
                  disabled={
                    saving ||
                    !form.name.trim() ||
                    (!form.email.trim() && !form.phone.trim())
                  }
                  onClick={() => addUser("create")}
                >
                  Create account
                </TouchButton>
              </div>
            </div>
          </section>

          <section className="bg-white rounded-xl border border-charcoal/5 p-4 space-y-3 shadow-xs">
            <h2 className="font-bold text-charcoal text-sm uppercase tracking-wider text-accent">Assign Committee</h2>
            <FormSelect
              value={selectedUser ?? ""}
              onChange={(e) => setSelectedUser(e.target.value || null)}
            >
              <option value="">Select user…</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} — {USER_ROLE_LABELS[u.orgRole ?? u.role]}
                </option>
              ))}
            </FormSelect>

            <div>
              <p className="text-xs font-bold text-charcoal-muted uppercase tracking-wider mb-2.5">Committee title</p>
              <SegmentedControl
                options={[
                  { value: "CHAIR" as const, label: "Chair" },
                  { value: "SECRETARY" as const, label: "Secretary" },
                  { value: "MEMBER" as const, label: "Member" },
                ]}
                value={title}
                onChange={setTitle}
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-charcoal-muted uppercase tracking-wider">Select Committees</p>
              <ul className="space-y-2 max-h-64 overflow-y-auto border border-charcoal/5 rounded-xl p-3 bg-slate-50/50">
                {committees.map((c) => {
                  const selected = selectedCommittees.has(c.id);
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => toggleCommittee(c.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-all text-left cursor-pointer ${
                          selected
                            ? "border-primary bg-primary/10 shadow-2xs font-bold text-charcoal"
                            : "border-charcoal/5 bg-white hover:border-charcoal/20 text-charcoal-muted"
                        }`}
                      >
                        <span className="font-extrabold text-accent uppercase w-6 shrink-0">
                          {c.charterLetter}
                        </span>
                        <span className="flex-1 font-semibold text-sm truncate">{c.name}</span>
                        {selected && <Check className="h-5 w-5 text-primary-dark shrink-0" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <TouchButton
              size="lg"
              className="w-full mt-2"
              disabled={!selectedUser || selectedCommittees.size === 0 || saving}
              onClick={assignCommittees}
            >
              Save memberships
            </TouchButton>
          </section>
        </div>

        {/* Right Column: Committee Configuration */}
        <div className="space-y-4">
          <section className="bg-white rounded-xl border border-charcoal/5 p-4 space-y-3 shadow-xs">
            <h2 className="font-bold text-charcoal text-sm uppercase tracking-wider text-accent">Committee Configuration</h2>
            <p className="text-xs text-muted font-medium">
              Set reporting frequencies{budgetsEnabled ? " and budgets" : ""} for
              each of the 19 committees.
            </p>
            <ul className="space-y-2.5 max-h-[700px] overflow-y-auto pr-1">
              {committees.map((c) => (
                <li key={c.id}>
                  {editingCommittee === c.id ? (
                    <div className="rounded-xl border border-primary bg-primary/5 p-4 space-y-4">
                      <p className="font-bold text-charcoal text-sm">
                        <span className="text-accent uppercase font-extrabold">{c.charterLetter}</span>{" "}
                        {c.name}
                      </p>
                      <label className="block">
                        <span className="text-xs font-bold text-charcoal-muted uppercase tracking-wider">Reporting Frequency</span>
                        <div className="mt-2">
                          <SegmentedControl
                            options={REPORTING_OPTIONS.map((o) => ({
                              value: o,
                              label: o,
                            }))}
                            value={metaForm.reportingFrequency}
                            onChange={(v) =>
                              setMetaForm({ ...metaForm, reportingFrequency: v })
                            }
                          />
                        </div>
                      </label>
                      {budgetsEnabled && (
                        <label className="block">
                          <span className="text-xs font-bold text-charcoal-muted uppercase tracking-wider">
                            Operational Budget ($)
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={100}
                            value={metaForm.budget}
                            onChange={(e) =>
                              setMetaForm({ ...metaForm, budget: e.target.value })
                            }
                            className={`mt-2 ${FORM_FIELD_CLASS}`}
                            placeholder="e.g. 5000"
                          />
                        </label>
                      )}
                      <label className="block">
                        <span className="text-xs font-bold text-charcoal-muted uppercase tracking-wider">Description</span>
                        <input
                          type="text"
                          value={metaForm.description}
                          onChange={(e) =>
                            setMetaForm({ ...metaForm, description: e.target.value })
                          }
                          className={`mt-2 ${FORM_FIELD_CLASS}`}
                        />
                      </label>
                      <div className="flex gap-3 pt-2">
                        <TouchButton className="flex-1" disabled={saving} onClick={saveMeta}>
                          Save
                        </TouchButton>
                        <TouchButton
                          variant="ghost"
                          className="flex-1"
                          onClick={() => setEditingCommittee(null)}
                        >
                          Cancel
                        </TouchButton>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openMetaEditor(c)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border border-charcoal/5 bg-white hover:border-accent hover:shadow-2xs transition-all text-left cursor-pointer"
                    >
                      <span className="font-extrabold text-accent uppercase w-6 shrink-0 text-center bg-accent/5 rounded-lg py-1">
                        {c.charterLetter}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm text-charcoal truncate">{c.name}</p>
                        <p className="text-xs text-muted font-semibold mt-1">
                          {c.reportingFrequency ?? "No frequency"}
                          {budgetsEnabled && c.budget != null
                            ? ` · Budget $${c.budget.toLocaleString()}`
                            : ""}
                        </p>
                      </div>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
