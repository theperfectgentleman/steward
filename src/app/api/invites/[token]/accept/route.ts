import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { setActiveOrgCookie } from "@/lib/session";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const auth = await requireUser();
  if (auth.error) return auth.error;

  const { token } = await params;
  const invite = await prisma.invite.findUnique({
    where: { token },
    select: {
      id: true,
      userId: true,
      organizationId: true,
      revokedAt: true,
      acceptedAt: true,
      expiresAt: true,
    },
  });

  if (!invite || invite.revokedAt) {
    return NextResponse.json({ error: "This invite is no longer valid" }, { status: 410 });
  }
  if (invite.expiresAt < new Date() && !invite.acceptedAt) {
    return NextResponse.json({ error: "This invite has expired" }, { status: 410 });
  }
  if (invite.userId !== auth.user.id) {
    return NextResponse.json(
      { error: "Sign in as the invited person to continue" },
      { status: 403 },
    );
  }

  if (!invite.acceptedAt) {
    await prisma.invite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });
  }

  const response = NextResponse.json({
    ok: true,
    organizationId: invite.organizationId,
  });
  setActiveOrgCookie(response, invite.organizationId);
  return response;
}
