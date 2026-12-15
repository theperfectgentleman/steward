import { NextResponse } from "next/server";
import { requireActiveOrg, requireRoles } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transferOrgAdmin } from "@/lib/organizations";
import { assertCommitteeDeletable } from "@/lib/work-context.server";
import { logActivity } from "@/lib/activity";
import { updateOrgSettings } from "@/lib/settings";

export async function GET() {
  const auth = await requireActiveOrg();
  if (auth.error) return auth.error;

  const [group, committees, roleTemplates, memberships] = await Promise.all([
    prisma.supervisoryGroup.findFirst({
      where: { organizationId: auth.org.organizationId },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    }),
    prisma.committee.findMany({
      where: { organizationId: auth.org.organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        },
        _count: { select: { members: true } },
      },
    }),
    prisma.roleTemplate.findMany({
      where: { organizationId: auth.org.organizationId },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.organizationMembership.findMany({
      where: { organizationId: auth.org.organizationId },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    }),
  ]);

  return NextResponse.json({
    organization: {
      id: auth.org.organizationId,
      name: auth.org.organizationName,
      settings: auth.org.settings,
    },
    supervisory: group,
    committees,
    roleTemplates,
    memberships,
  });
}

export async function POST(request: Request) {
  const auth = await requireRoles(["ORG_ADMIN", "ORG_TECH"]);
  if (auth.error) return auth.error;

  const orgId = auth.user.orgContext!.organizationId;
  const body = (await request.json()) as {
    action?:
      | "add_committee"
      | "rename_committee"
      | "rename_supervisory"
      | "delete_committee"
      | "reorder_committees"
      | "ensure_supervisory"
      | "transfer_admin"
      | "upsert_role_template"
      | "delete_role_template";
    name?: string;
    committeeId?: string;
    committeeIds?: string[];
    toUserId?: string;
    template?: {
      id?: string;
      key?: string;
      name?: string;
      description?: string;
      capabilities?: Record<string, boolean>;
      sortOrder?: number;
    };
  };

  switch (body.action) {
    case "add_committee": {
      if (!body.name?.trim()) {
        return NextResponse.json({ error: "name required" }, { status: 400 });
      }
      const count = await prisma.committee.count({
        where: { organizationId: orgId },
      });
      const committee = await prisma.committee.create({
        data: {
          organizationId: orgId,
          name: body.name.trim(),
          sortOrder: count,
          reportingFrequency: "Monthly",
        },
      });
      await logActivity({
        entityType: "STRUCTURE",
        entityId: committee.id,
        action: "COMMITTEE_CREATED",
        actorId: auth.user.id,
        organizationId: orgId,
        metadata: { name: committee.name },
      });
      return NextResponse.json(committee, { status: 201 });
    }
    case "rename_committee": {
      const name = body.name?.trim();
      if (!body.committeeId || !name) {
        return NextResponse.json({ error: "committeeId and name required" }, { status: 400 });
      }
      const existing = await prisma.committee.findFirst({
        where: { id: body.committeeId, organizationId: orgId },
        select: { id: true, name: true },
      });
      if (!existing) {
        return NextResponse.json({ error: "Committee not found" }, { status: 404 });
      }
      if (existing.name !== name) {
        await prisma.committee.update({
          where: { id: existing.id },
          data: { name },
        });
        await logActivity({
          entityType: "STRUCTURE",
          entityId: existing.id,
          action: "COMMITTEE_RENAMED",
          actorId: auth.user.id,
          organizationId: orgId,
          metadata: { from: existing.name, to: name },
        });
      }
      return NextResponse.json({ ok: true, name });
    }
    case "rename_supervisory": {
      const name = body.name?.trim();
      if (!name) {
        return NextResponse.json({ error: "name required" }, { status: 400 });
      }
      await updateOrgSettings(orgId, { supervisoryLabel: name });
      await prisma.supervisoryGroup.updateMany({
        where: { organizationId: orgId },
        data: { name },
      });
      await logActivity({
        entityType: "STRUCTURE",
        entityId: orgId,
        action: "SUPERVISORY_RENAMED",
        actorId: auth.user.id,
        organizationId: orgId,
        metadata: { name },
      });
      return NextResponse.json({ ok: true, name });
    }
    case "delete_committee": {
      if (!body.committeeId) {
        return NextResponse.json({ error: "committeeId required" }, { status: 400 });
      }
      const existing = await prisma.committee.findFirst({
        where: { id: body.committeeId, organizationId: orgId },
        select: { id: true },
      });
      if (!existing) {
        return NextResponse.json({ error: "Committee not found" }, { status: 404 });
      }
      const blocked = await assertCommitteeDeletable(body.committeeId);
      if (blocked) return blocked;
      await prisma.committee.deleteMany({
        where: { id: body.committeeId, organizationId: orgId },
      });
      await logActivity({
        entityType: "STRUCTURE",
        entityId: body.committeeId,
        action: "COMMITTEE_DELETED",
        actorId: auth.user.id,
        organizationId: orgId,
      });
      return NextResponse.json({ ok: true });
    }
    case "reorder_committees": {
      if (!body.committeeIds?.length) {
        return NextResponse.json({ error: "committeeIds required" }, { status: 400 });
      }
      await prisma.$transaction(
        body.committeeIds.map((id, index) =>
          prisma.committee.updateMany({
            where: { id, organizationId: orgId },
            data: { sortOrder: index },
          }),
        ),
      );
      return NextResponse.json({ ok: true });
    }
    case "ensure_supervisory": {
      const label =
        auth.user.orgContext!.settings.supervisoryLabel || "Supervisory Group";
      const existing = await prisma.supervisoryGroup.findFirst({
        where: { organizationId: orgId },
      });
      const group = existing
        ? await prisma.supervisoryGroup.update({
            where: { id: existing.id },
            data: { name: body.name?.trim() || label },
          })
        : await prisma.supervisoryGroup.create({
            data: {
              organizationId: orgId,
              name: body.name?.trim() || label,
            },
          });
      return NextResponse.json(group);
    }
    case "transfer_admin": {
      if (auth.user.orgContext?.orgRole !== "ORG_ADMIN") {
        return NextResponse.json({ error: "Org Admin required" }, { status: 403 });
      }
      if (!body.toUserId) {
        return NextResponse.json({ error: "toUserId required" }, { status: 400 });
      }
      await transferOrgAdmin({
        organizationId: orgId,
        fromUserId: auth.user.id,
        toUserId: body.toUserId,
      });
      return NextResponse.json({ ok: true });
    }
    case "upsert_role_template": {
      if (!body.template?.key || !body.template?.name) {
        return NextResponse.json({ error: "template key and name required" }, { status: 400 });
      }
      const template = await prisma.roleTemplate.upsert({
        where: {
          organizationId_key: {
            organizationId: orgId,
            key: body.template.key,
          },
        },
        create: {
          organizationId: orgId,
          key: body.template.key,
          name: body.template.name,
          description: body.template.description,
          capabilities: body.template.capabilities ?? {},
          sortOrder: body.template.sortOrder ?? 0,
        },
        update: {
          name: body.template.name,
          description: body.template.description,
          capabilities: body.template.capabilities ?? {},
          sortOrder: body.template.sortOrder,
        },
      });
      return NextResponse.json(template);
    }
    case "delete_role_template": {
      if (!body.template?.key) {
        return NextResponse.json({ error: "template key required" }, { status: 400 });
      }
      await prisma.roleTemplate.deleteMany({
        where: { organizationId: orgId, key: body.template.key },
      });
      return NextResponse.json({ ok: true });
    }
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
}
