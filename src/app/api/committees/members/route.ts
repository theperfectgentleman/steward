import { NextResponse } from "next/server";
import {
  assertCommitteeAccess,
  requireRoles,
  requireUser,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";

export async function GET(request: Request) {
  const auth = await requireUser();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const committeeId = searchParams.get("committeeId");

  if (!committeeId) {
    return NextResponse.json({ error: "committeeId required" }, { status: 400 });
  }

  const access = assertCommitteeAccess(auth.user, committeeId);
  if (access) return access;

  const members = await prisma.committeeMember.findMany({
    where: { committeeId },
    include: {
      user: { select: { id: true, name: true, email: true, role: true } },
    },
    orderBy: { title: "asc" },
  });

  return NextResponse.json(
    members.map((m) => ({
      id: m.user.id,
      name: m.user.name,
      email: m.user.email,
      role: m.user.role,
      title: m.title,
      membershipId: m.id,
    })),
  );
}

export async function POST(request: Request) {
  const auth = await requireRoles(["ORG_ADMIN"]);
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    action?: "remove";
    userId?: string;
    committeeId?: string;
    title?: "CHAIR" | "SECRETARY" | "MEMBER";
  };

  if (body.action === "remove") {
    if (!body.userId || !body.committeeId) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const committee = await prisma.committee.findFirst({
      where: {
        id: body.committeeId,
        organizationId: auth.user.orgContext!.organizationId,
      },
    });
    if (!committee) {
      return NextResponse.json({ error: "Committee not found" }, { status: 404 });
    }

    const membership = await prisma.committeeMember.findUnique({
      where: {
        userId_committeeId: {
          userId: body.userId,
          committeeId: body.committeeId,
        },
      },
    });

    await prisma.$transaction([
      prisma.committeeMember.deleteMany({
        where: {
          userId: body.userId,
          committeeId: body.committeeId,
        },
      }),
      prisma.invite.updateMany({
        where: {
          userId: body.userId,
          committeeId: body.committeeId,
          organizationId: committee.organizationId,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    await logActivity({
      entityType: "STRUCTURE",
      entityId: membership?.id ?? committee.id,
      action: "COMMITTEE_MEMBER_REMOVED",
      actorId: auth.user.id,
      organizationId: committee.organizationId,
      metadata: {
        userId: body.userId,
        committeeId: body.committeeId,
        ...(membership ? { title: membership.title } : {}),
      },
    });

    return NextResponse.json({ ok: true });
  }

  if (!body.userId || !body.committeeId || !body.title) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const committee = await prisma.committee.findFirst({
    where: {
      id: body.committeeId,
      organizationId: auth.user.orgContext!.organizationId,
    },
  });
  if (!committee) {
    return NextResponse.json({ error: "Committee not found" }, { status: 404 });
  }

  const membership = await prisma.committeeMember.upsert({
    where: {
      userId_committeeId: {
        userId: body.userId,
        committeeId: body.committeeId,
      },
    },
    create: {
      userId: body.userId,
      committeeId: body.committeeId,
      title: body.title,
    },
    update: { title: body.title },
  });

  await logActivity({
    entityType: "STRUCTURE",
    entityId: membership.id,
    action: "COMMITTEE_MEMBER_ADDED",
    actorId: auth.user.id,
    organizationId: committee.organizationId,
    metadata: { userId: body.userId, committeeId: body.committeeId, title: body.title },
  });

  return NextResponse.json(membership);
}
