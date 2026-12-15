import { NextResponse } from "next/server";
import { asPermissionUser, requireActiveOrg } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { absoluteUrl, invitePath } from "@/lib/navigation";
import { requestPublicOrigin } from "@/lib/public-origin";
import { sendInviteEmail } from "@/lib/notify/email";
import { sendInviteSms } from "@/lib/notify/sms";
import { canInviteMembers } from "@/lib/types";
import { INVITE_TTL_MS } from "@/lib/otp";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const auth = await requireActiveOrg();
  if (auth.error) return auth.error;

  const { token } = await params;
  const body = (await request.json()) as {
    action?: "resend" | "revoke" | "cancel";
  };

  const invite = await prisma.invite.findUnique({
    where: { token },
    include: {
      user: true,
      committee: true,
      organization: { select: { name: true } },
    },
  });

  if (!invite) {
    return NextResponse.json({ error: "Invite not found" }, { status: 404 });
  }

  if (invite.organizationId !== auth.org.organizationId) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const perm = asPermissionUser(auth.user);
  if (!canInviteMembers(perm)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  if (body.action === "revoke") {
    await prisma.invite.update({
      where: { id: invite.id },
      data: { revokedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "cancel") {
    const pending = invite.user.status === "PENDING";
    const seatTargeted =
      (invite.targetType === "COMMITTEE" && Boolean(invite.committeeId)) ||
      invite.targetType === "SUPERVISORY";

    await prisma.$transaction(async (tx) => {
      await tx.invite.update({
        where: { id: invite.id },
        data: { revokedAt: new Date() },
      });

      if (!pending) return;

      if (invite.committeeId && invite.targetType === "COMMITTEE") {
        await tx.committeeMember.deleteMany({
          where: {
            userId: invite.userId,
            committeeId: invite.committeeId,
          },
        });
      }

      if (invite.targetType === "SUPERVISORY") {
        await tx.supervisoryMember.deleteMany({
          where: {
            userId: invite.userId,
            group: { organizationId: invite.organizationId },
          },
        });
      }

      const committeeSeats = await tx.committeeMember.count({
        where: {
          userId: invite.userId,
          committee: { organizationId: invite.organizationId },
        },
      });
      const supervisorySeats = await tx.supervisoryMember.count({
        where: {
          userId: invite.userId,
          group: { organizationId: invite.organizationId },
        },
      });

      if (committeeSeats === 0 && supervisorySeats === 0) {
        await tx.organizationMembership.deleteMany({
          where: {
            organizationId: invite.organizationId,
            userId: invite.userId,
            role: "ORG_PARTICIPANT",
          },
        });
      }
    });

    return NextResponse.json({ ok: true, removedSeat: pending && seatTargeted });
  }

  if (body.action === "resend") {
    const updated = await prisma.invite.update({
      where: { id: invite.id },
      data: {
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        revokedAt: null,
      },
    });

    const origin = requestPublicOrigin(request);
    const inviteUrl = absoluteUrl(invitePath(token), origin);

    await sendInviteEmail({
      to: invite.user.email,
      name: invite.user.name,
      committeeName: invite.committee?.name,
      organizationName: invite.organization.name,
      inviteUrl,
    });
    if (invite.user.phone) {
      await sendInviteSms({
        to: invite.user.phone,
        committeeName: invite.committee?.name,
        organizationName: invite.organization.name,
        inviteUrl,
      });
    }

    return NextResponse.json({ ok: true, expiresAt: updated.expiresAt, inviteUrl });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
