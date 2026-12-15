import { NextResponse } from "next/server";
import { asPermissionUser, requireActiveOrg, requireRoles } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canManageSupervisoryRoster } from "@/lib/types";
import {
  capsFromTemplates,
  supervisoryTitleTemplateKey,
} from "@/lib/role-capabilities";
import { logActivity } from "@/lib/activity";

async function getOrCreateGroup(organizationId: string, label: string) {
  let group = await prisma.supervisoryGroup.findFirst({
    where: { organizationId },
    include: {
      members: {
        include: {
          user: {
            select: { id: true, name: true, email: true, role: true },
          },
        },
        orderBy: [{ isHead: "desc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!group) {
    group = await prisma.supervisoryGroup.create({
      data: { name: label, organizationId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
        },
      },
    });
  }

  return group;
}

export async function GET() {
  const auth = await requireActiveOrg();
  if (auth.error) return auth.error;

  const group = await getOrCreateGroup(
    auth.org.organizationId,
    auth.org.settings.supervisoryLabel,
  );
  return NextResponse.json(group);
}

export async function POST(request: Request) {
  const auth = await requireRoles(["ORG_ADMIN"]);
  if (auth.error) return auth.error;

  const perm = asPermissionUser(auth.user);
  if (!canManageSupervisoryRoster(perm)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const orgId = auth.user.orgContext!.organizationId;
  const label =
    auth.user.orgContext!.settings.supervisoryLabel || "Supervisory Group";

  const body = (await request.json()) as {
    userId?: string;
    isHead?: boolean;
    action?: "add" | "remove" | "set_head" | "update";
    title?: import("@/lib/types").SupervisoryTitle;
    customTitle?: string | null;
    canViewAll?: boolean;
    canApproveOptional?: boolean;
  };

  const group = await getOrCreateGroup(orgId, label);

  if (body.action === "remove" && body.userId) {
    await prisma.$transaction([
      prisma.supervisoryMember.deleteMany({
        where: { userId: body.userId, groupId: group.id },
      }),
      prisma.invite.updateMany({
        where: {
          userId: body.userId,
          organizationId: orgId,
          targetType: "SUPERVISORY",
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    ]);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "set_head" && body.userId) {
    await prisma.supervisoryMember.updateMany({
      where: { groupId: group.id },
      data: { isHead: false },
    });
    await prisma.supervisoryMember.updateMany({
      where: { userId: body.userId, groupId: group.id },
      data: {
        isHead: true,
        title: "HEAD",
        roleTemplateKey: "SUPERVISORY_HEAD",
      },
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "update" && body.userId) {
    const nextTitle = body.title;
    const nextIsHead = body.isHead;
    const roleTemplateKey =
      nextTitle !== undefined || nextIsHead !== undefined
        ? supervisoryTitleTemplateKey(
            nextTitle ?? "MEMBER",
            nextIsHead ?? nextTitle === "HEAD",
          )
        : undefined;
    await prisma.supervisoryMember.updateMany({
      where: { userId: body.userId, groupId: group.id },
      data: {
        ...(body.title !== undefined && { title: body.title }),
        ...(body.customTitle !== undefined && {
          customTitle: body.customTitle?.trim() || null,
        }),
        ...(body.canViewAll !== undefined && { canViewAll: body.canViewAll }),
        ...(body.canApproveOptional !== undefined && {
          canApproveOptional: body.canApproveOptional,
        }),
        ...(body.isHead !== undefined && { isHead: body.isHead }),
        ...(roleTemplateKey ? { roleTemplateKey } : {}),
      },
    });
    return NextResponse.json({ ok: true });
  }

  if (!body.userId) {
    return NextResponse.json({ error: "userId required" }, { status: 400 });
  }

  const title = body.title ?? (body.isHead ? "HEAD" : "MEMBER");
  const isHead = body.isHead ?? title === "HEAD";
  const roleTemplateKey = supervisoryTitleTemplateKey(title, isHead);
  const templates = await prisma.roleTemplate.findMany({
    where: { organizationId: orgId },
    select: { key: true, capabilities: true },
  });
  const caps = capsFromTemplates(templates, roleTemplateKey);

  await prisma.supervisoryMember.upsert({
    where: {
      userId_groupId: { userId: body.userId, groupId: group.id },
    },
    create: {
      userId: body.userId,
      groupId: group.id,
      isHead,
      title,
      customTitle: body.customTitle?.trim() || null,
      roleTemplateKey,
      canViewAll: body.canViewAll ?? caps.canViewAll,
      canApproveOptional: body.canApproveOptional ?? caps.canApproveOptional,
    },
    update: {
      isHead,
      title,
      roleTemplateKey,
      ...(body.customTitle !== undefined && {
        customTitle: body.customTitle?.trim() || null,
      }),
      canViewAll: body.canViewAll ?? caps.canViewAll,
      canApproveOptional: body.canApproveOptional ?? caps.canApproveOptional,
    },
  });

  await logActivity({
    entityType: "STRUCTURE",
    entityId: group.id,
    action: "GOVERNANCE_MEMBER_ADDED",
    actorId: auth.user.id,
    organizationId: orgId,
    metadata: { userId: body.userId, title },
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}
