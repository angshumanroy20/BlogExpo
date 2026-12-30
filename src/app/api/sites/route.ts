import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { createSiteWithOwner, listUserSites } from "@/lib/sites/repository";
import { createSiteSchema } from "@/lib/sites/validation";

export async function GET(): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const sites = await listUserSites(getDb(), session?.user.id);
    return NextResponse.json({ sites }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    if (!session?.user.id) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const rawBody: unknown = await request.json().catch(() => null);
    const input = createSiteSchema.parse(rawBody);
    const site = await createSiteWithOwner(getDb(), session.user.id, input);

    return NextResponse.json({ site }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
