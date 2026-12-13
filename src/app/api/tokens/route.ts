import { NextResponse } from "next/server";
import { runRadar } from "@/lib/radar";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await runRadar());
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { tokens: [], error: "Radar failed" },
      { status: 500 }
    );
  }
}
