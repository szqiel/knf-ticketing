import { connection, NextResponse } from "next/server";
import { getSql } from "@/lib/db/client";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

async function checkDatabase() {
  const sql = getSql();
  await sql`SELECT 1 AS ok`;
}

export async function GET() {
  await connection();
  try {
    await checkDatabase();
    return NextResponse.json(
      {
        ok: true,
        service: "knf-ticketing",
        db: "connected",
        timestamp: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Health check DB ping failed:", error);
    return NextResponse.json(
      {
        ok: false,
        service: "knf-ticketing",
        db: "error",
        timestamp: new Date().toISOString(),
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function HEAD() {
  await connection();
  try {
    await checkDatabase();
    return new NextResponse(null, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("Health check HEAD DB ping failed:", error);
    return new NextResponse(null, { status: 503, headers: NO_STORE_HEADERS });
  }
}
