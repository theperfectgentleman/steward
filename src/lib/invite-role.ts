import {
  committeeTitleLabel,
  supervisoryTitleLabel,
} from "@/lib/people-directory";
import {
  committeeTitleTemplateKey,
  supervisoryTitleTemplateKey,
} from "@/lib/role-capabilities";
import type {
  CommitteeTitle,
  OrganizationMemberRole,
  SupervisoryTitle,
} from "@/lib/types";

export type InviteTarget =
  | "COMMITTEE"
  | "SUPERVISORY"
  | "ORG_ADMIN"
  | "ORGANIZATION";

const SUPERVISORY_TITLES = new Set<SupervisoryTitle>([
  "HEAD",
  "SECRETARY",
  "MEMBER",
  "CUSTOM",
]);

function isSupervisoryTitle(value: string | null | undefined): value is SupervisoryTitle {
  return !!value && SUPERVISORY_TITLES.has(value as SupervisoryTitle);
}

/** Phrase that follows "as" in "invited as …". */
function asRole(label: string): string {
  const trimmed = label.trim();
  if (/^member$/i.test(trimmed)) return "a member";
  if (/member$/i.test(trimmed)) {
    const article = /^[aeiou]/i.test(trimmed) ? "an" : "a";
    return `${article} ${trimmed}`;
  }
  return trimmed;
}

function templateName(
  templates: { key: string; name: string }[] | undefined,
  key: string,
): string | null {
  const name = templates?.find((t) => t.key === key)?.name?.trim();
  return name || null;
}

export function inviteRolePhrase(input: {
  targetType: InviteTarget;
  title?: CommitteeTitle | null;
  orgRole?: OrganizationMemberRole | null;
  customTitle?: string | null;
  isSupervisoryHead?: boolean;
  supervisoryLabel?: string | null;
  roleTemplates?: { key: string; name: string }[];
}): string | null {
  if (input.targetType === "SUPERVISORY") {
    const title = isSupervisoryTitle(input.customTitle) ? input.customTitle : "MEMBER";
    const key = supervisoryTitleTemplateKey(title, input.isSupervisoryHead === true);
    const name =
      templateName(input.roleTemplates, key) ??
      supervisoryTitleLabel(title, null, input.isSupervisoryHead === true);
    const group = input.supervisoryLabel?.trim();
    const phrase = asRole(name);
    if (group && !name.toLowerCase().includes(group.toLowerCase())) {
      return `${phrase} of the ${group}`;
    }
    return phrase;
  }

  if (input.targetType === "COMMITTEE") {
    const title = input.title ?? "MEMBER";
    if (title === "CUSTOM" && input.customTitle?.trim() && input.customTitle !== "CUSTOM") {
      return asRole(input.customTitle.trim());
    }
    const key = committeeTitleTemplateKey(title);
    const name =
      templateName(input.roleTemplates, key) ??
      committeeTitleLabel(title, input.customTitle);
    return asRole(name);
  }

  if (input.targetType === "ORG_ADMIN" || input.orgRole === "ORG_ADMIN") {
    return "an organization admin";
  }

  if (input.orgRole === "ORG_TECH") return "Org Tech";

  if (input.targetType === "ORGANIZATION") return "a member";

  return null;
}
