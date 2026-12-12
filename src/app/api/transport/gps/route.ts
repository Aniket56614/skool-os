import { NextResponse } from "next/server";
import { gpsPayloadSchema } from "@/lib/validations/transport";
import { recordGpsPings, schoolForGpsKey } from "@/lib/transport/gps";

export const dynamic = "force-dynamic";

/**
 * Ingest endpoint for GPS trackers/gateways.
 * POST { deviceId, latitude, longitude, speedKph?, heading?, recordedAt? }
 *   or { pings: [ ...up to 100 of the above ] }
 * Header: Authorization: Bearer <the school's GPS key>
 *
 * Each school makes its own key on the Transport → Vehicles page, so a key
 * only ever reaches that school's vehicles.
 */
export async function POST(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const schoolId = header.startsWith("Bearer ") ? await schoolForGpsKey(header.slice("Bearer ".length).trim()) : null;
  if (!schoolId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON." }, { status: 400 });
  }

  const parsed = gpsPayloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload." }, { status: 400 });
  }

  const list = "pings" in parsed.data ? parsed.data.pings : [parsed.data];
  const result = await recordGpsPings(
    schoolId,
    list.map((p) => ({ ...p, recordedAt: p.recordedAt ? new Date(p.recordedAt) : undefined }))
  );
  return NextResponse.json(result);
}
