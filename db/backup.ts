import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { getSql } from "../lib/db/client";
import { REAR_ROW_UNLOCK_THRESHOLD } from "../lib/booking/seat-layout";

function formatSqlValue(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "NULL";
  if (val instanceof Date) return `'${val.toISOString()}'`;
  if (typeof val === "object") {
    return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

function buildInsertBlock(
  tableName: string,
  columns: string[],
  rows: Record<string, unknown>[],
  conflictClause = "ON CONFLICT DO NOTHING",
): string {
  if (rows.length === 0) {
    return `-- Table public.${tableName}: 0 rows\n`;
  }
  const quotedCols = columns.map((c) => `"${c}"`).join(", ");
  const valueLines = rows.map(
    (row) => `  (${columns.map((c) => formatSqlValue(row[c])).join(", ")})`,
  );
  return [
    `-- Table public.${tableName}: ${rows.length} rows`,
    `INSERT INTO "public"."${tableName}" (${quotedCols}) VALUES`,
    `${valueLines.join(",\n")}`,
    `${conflictClause};`,
    "",
  ].join("\n");
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str =
    val instanceof Date
      ? val.toISOString()
      : typeof val === "object"
        ? JSON.stringify(val)
        : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const header = columns.map(escapeCsvCell).join(",");
  const lines = rows.map((row) => columns.map((c) => escapeCsvCell(row[c])).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}

async function runBackup() {
  const sql = getSql();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  const backupDir = path.join(process.cwd(), "backups", `knf26-backup-${timestamp}`);
  const csvDir = path.join(backupDir, "csv");
  await mkdir(csvDir, { recursive: true });

  console.log(`Starting KNF26 database backup into ${backupDir} ...`);

  const [
    programs,
    films,
    seats,
    blockedSeats,
    bookingSessions,
    bookings,
    reservations,
    storageBuckets,
    storageObjects,
    migrations,
  ] = await Promise.all([
    sql<Record<string, unknown>[]>`SELECT * FROM public.program ORDER BY sort_order ASC, created_at ASC`,
    sql<Record<string, unknown>[]>`SELECT * FROM public.film ORDER BY program_id ASC, sort_order ASC`,
    sql<Record<string, unknown>[]>`SELECT * FROM public.seat ORDER BY row_name ASC, number ASC`,
    sql<Record<string, unknown>[]>`SELECT * FROM public.blocked_seat ORDER BY program_id ASC, seat_id ASC`,
    sql<Record<string, unknown>[]>`SELECT * FROM public.booking_session ORDER BY created_at ASC`,
    sql<Record<string, unknown>[]>`SELECT * FROM public.booking ORDER BY created_at ASC`,
    sql<Record<string, unknown>[]>`SELECT * FROM public.reservation ORDER BY program_id ASC, seat_id ASC`,
    sql<Record<string, unknown>[]>`SELECT id, name, public, file_size_limit, allowed_mime_types, created_at, updated_at FROM storage.buckets ORDER BY id ASC`.catch(() => []),
    sql<Record<string, unknown>[]>`SELECT id, bucket_id, name, metadata, created_at, updated_at, last_accessed_at FROM storage.objects ORDER BY bucket_id ASC, name ASC`.catch(() => []),
    sql<Record<string, unknown>[]>`SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version ASC`.catch(() => []),
  ]);

  const counts = {
    program: programs.length,
    film: films.length,
    seat: seats.length,
    blocked_seat: blockedSeats.length,
    booking_session: bookingSessions.length,
    booking: bookings.length,
    reservation: reservations.length,
    storage_buckets: storageBuckets.length,
    storage_objects: storageObjects.length,
    schema_migrations: migrations.length,
  };

  // 1. Write full-snapshot.json
  const snapshotPayload = {
    metadata: {
      project: "KNF26 Ticketing (rqnjekzgafyjstnqjgzf)",
      exportedAt: now.toISOString(),
      counts,
    },
    tables: {
      program: programs,
      film: films,
      seat: seats,
      blocked_seat: blockedSeats,
      booking_session: bookingSessions,
      booking: bookings,
      reservation: reservations,
    },
    storage: {
      buckets: storageBuckets,
      objects: storageObjects,
    },
    migrations,
  };
  const jsonPath = path.join(backupDir, "full-snapshot.json");
  await writeFile(jsonPath, JSON.stringify(snapshotPayload, null, 2), "utf8");

  // 2. Write full-restore.sql
  const ddlHeader = [
    `-- KNF26 Full PostgreSQL Database Backup`,
    `-- Generated at: ${now.toISOString()}`,
    `-- Row counts: ${JSON.stringify(counts)}`,
    ``,
    `BEGIN;`,
    ``,
    `DO $$ BEGIN`,
    `  CREATE TYPE "public"."booking_source" AS ENUM('kiosk', 'phone');`,
    `EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    ``,
    `DO $$ BEGIN`,
    `  CREATE TYPE "public"."booking_status" AS ENUM('booked', 'cancelled');`,
    `EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    ``,
    `DO $$ BEGIN`,
    `  CREATE TYPE "public"."reservation_status" AS ENUM('held', 'booked', 'released', 'expired', 'cancelled');`,
    `EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    ``,
  ].join("\n");

  const sqlDump = [
    ddlHeader,
    buildInsertBlock(
      "program",
      [
        "id",
        "slug",
        "title",
        "subtitle",
        "description",
        "show_date",
        "starts_at",
        "ends_at",
        "day_label",
        "poster_path",
        "booking_open",
        "is_published",
        "sort_order",
        "created_at",
        "updated_at",
      ],
      programs,
      `ON CONFLICT ("id") DO UPDATE SET
  "slug" = EXCLUDED."slug",
  "title" = EXCLUDED."title",
  "subtitle" = EXCLUDED."subtitle",
  "description" = EXCLUDED."description",
  "show_date" = EXCLUDED."show_date",
  "starts_at" = EXCLUDED."starts_at",
  "ends_at" = EXCLUDED."ends_at",
  "day_label" = EXCLUDED."day_label",
  "poster_path" = EXCLUDED."poster_path",
  "booking_open" = EXCLUDED."booking_open",
  "is_published" = EXCLUDED."is_published",
  "sort_order" = EXCLUDED."sort_order",
  "updated_at" = EXCLUDED."updated_at"`,
    ),
    buildInsertBlock(
      "film",
      [
        "id",
        "program_id",
        "title",
        "director",
        "duration_min",
        "origin",
        "synopsis",
        "poster_path",
        "still_path",
        "sort_order",
        "created_at",
      ],
      films,
      `ON CONFLICT ("id") DO UPDATE SET
  "program_id" = EXCLUDED."program_id",
  "title" = EXCLUDED."title",
  "director" = EXCLUDED."director",
  "duration_min" = EXCLUDED."duration_min",
  "origin" = EXCLUDED."origin",
  "synopsis" = EXCLUDED."synopsis",
  "poster_path" = EXCLUDED."poster_path",
  "still_path" = EXCLUDED."still_path",
  "sort_order" = EXCLUDED."sort_order"`,
    ),
    buildInsertBlock(
      "seat",
      ["id", "label", "block", "row_name", "number", "x", "y", "rotation", "is_accessible"],
      seats,
      `ON CONFLICT ("id") DO UPDATE SET
  "label" = EXCLUDED."label",
  "block" = EXCLUDED."block",
  "row_name" = EXCLUDED."row_name",
  "number" = EXCLUDED."number",
  "x" = EXCLUDED."x",
  "y" = EXCLUDED."y",
  "rotation" = EXCLUDED."rotation",
  "is_accessible" = EXCLUDED."is_accessible"`,
    ),
    buildInsertBlock(
      "blocked_seat",
      ["id", "program_id", "seat_id", "reason", "created_at"],
      blockedSeats,
      `ON CONFLICT ("id") DO NOTHING`,
    ),
    buildInsertBlock(
      "booking_session",
      ["id", "token_hash", "created_by", "created_at", "expires_at", "revoked_at"],
      bookingSessions,
      `ON CONFLICT ("id") DO NOTHING`,
    ),
    buildInsertBlock(
      "booking",
      [
        "id",
        "program_id",
        "full_name",
        "contact",
        "source",
        "status",
        "idempotency_key",
        "booking_session_id",
        "created_at",
        "cancelled_at",
        "cancelled_reason",
      ],
      bookings,
      `ON CONFLICT ("id") DO UPDATE SET
  "status" = EXCLUDED."status",
  "cancelled_at" = EXCLUDED."cancelled_at",
  "cancelled_reason" = EXCLUDED."cancelled_reason"`,
    ),
    buildInsertBlock(
      "reservation",
      [
        "id",
        "program_id",
        "seat_id",
        "status",
        "hold_token",
        "expires_at",
        "booking_id",
        "updated_at",
      ],
      reservations,
      `ON CONFLICT ("id") DO UPDATE SET
  "status" = EXCLUDED."status",
  "hold_token" = EXCLUDED."hold_token",
  "expires_at" = EXCLUDED."expires_at",
  "booking_id" = EXCLUDED."booking_id",
  "updated_at" = EXCLUDED."updated_at"`,
    ),
    `COMMIT;`,
    ``,
  ].join("\n");

  const sqlPath = path.join(backupDir, "full-restore.sql");
  await writeFile(sqlPath, sqlDump, "utf8");

  // 3. Write per-table CSV files
  const csvSpecs: Array<[string, string[], Record<string, unknown>[]]> = [
    [
      "program.csv",
      [
        "id",
        "slug",
        "title",
        "subtitle",
        "description",
        "show_date",
        "starts_at",
        "ends_at",
        "day_label",
        "poster_path",
        "booking_open",
        "is_published",
        "sort_order",
        "created_at",
        "updated_at",
      ],
      programs,
    ],
    [
      "film.csv",
      [
        "id",
        "program_id",
        "title",
        "director",
        "duration_min",
        "origin",
        "synopsis",
        "poster_path",
        "still_path",
        "sort_order",
        "created_at",
      ],
      films,
    ],
    [
      "seat.csv",
      ["id", "label", "block", "row_name", "number", "x", "y", "rotation", "is_accessible"],
      seats,
    ],
    ["blocked_seat.csv", ["id", "program_id", "seat_id", "reason", "created_at"], blockedSeats],
    [
      "booking_session.csv",
      ["id", "token_hash", "created_by", "created_at", "expires_at", "revoked_at"],
      bookingSessions,
    ],
    [
      "booking.csv",
      [
        "id",
        "program_id",
        "full_name",
        "contact",
        "source",
        "status",
        "idempotency_key",
        "booking_session_id",
        "created_at",
        "cancelled_at",
        "cancelled_reason",
      ],
      bookings,
    ],
    [
      "reservation.csv",
      [
        "id",
        "program_id",
        "seat_id",
        "status",
        "hold_token",
        "expires_at",
        "booking_id",
        "updated_at",
      ],
      reservations,
    ],
    [
      "storage_objects.csv",
      ["id", "bucket_id", "name", "metadata", "created_at", "updated_at", "last_accessed_at"],
      storageObjects,
    ],
  ];

  await Promise.all(
    csvSpecs.map(([fileName, cols, rows]) =>
      writeFile(path.join(csvDir, fileName), toCsv(cols, rows), "utf8"),
    ),
  );

  // 4. Write Human-Readable Excel Workbook (knf26-audience-report.xlsx)
  const programById = new Map(programs.map((p) => [String(p.id), p]));
  const seatById = new Map(seats.map((s) => [String(s.id), s]));
  const reservationByBookingId = new Map(
    reservations
      .filter((r) => r.booking_id)
      .map((r) => [String(r.booking_id), r]),
  );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KNF26 Backup Utility";
  workbook.created = now;

  // Sheet 1: Bookings (Joined)
  const bookingsSheet = workbook.addWorksheet("Bookings (Joined)");
  bookingsSheet.columns = [
    { header: "Booking ID", key: "bookingId", width: 38 },
    { header: "Program Title", key: "programTitle", width: 22 },
    { header: "Program Subtitle", key: "programSubtitle", width: 32 },
    { header: "Day", key: "dayLabel", width: 12 },
    { header: "Time Slot", key: "timeSlot", width: 18 },
    { header: "Seat Label", key: "seatLabel", width: 12 },
    { header: "Full Name", key: "fullName", width: 28 },
    { header: "Contact", key: "contact", width: 26 },
    { header: "Source", key: "source", width: 10 },
    { header: "Status", key: "status", width: 12 },
    { header: "Created At (UTC)", key: "createdAt", width: 26 },
    { header: "Cancelled At (UTC)", key: "cancelledAt", width: 26 },
    { header: "Cancelled Reason", key: "cancelledReason", width: 28 },
  ];

  for (const b of bookings) {
    const prog = programById.get(String(b.program_id));
    const res = reservationByBookingId.get(String(b.id));
    const seat = res ? seatById.get(String(res.seat_id)) : undefined;
    bookingsSheet.addRow({
      bookingId: String(b.id),
      programTitle: prog ? String(prog.title ?? "") : "",
      programSubtitle: prog ? String(prog.subtitle ?? "") : "",
      dayLabel: prog ? String(prog.day_label ?? "") : "",
      timeSlot:
        prog?.starts_at && prog?.ends_at
          ? `${String(prog.starts_at).slice(0, 5)} - ${String(prog.ends_at).slice(0, 5)}`
          : "",
      seatLabel: seat ? String(seat.label ?? res?.seat_id ?? "") : String(res?.seat_id ?? ""),
      fullName: String(b.full_name ?? ""),
      contact: String(b.contact ?? ""),
      source: String(b.source ?? ""),
      status: String(b.status ?? ""),
      createdAt: b.created_at instanceof Date ? b.created_at.toISOString() : String(b.created_at ?? ""),
      cancelledAt:
        b.cancelled_at instanceof Date ? b.cancelled_at.toISOString() : String(b.cancelled_at ?? ""),
      cancelledReason: String(b.cancelled_reason ?? ""),
    });
  }

  // Sheet 2: Program Summary
  const summarySheet = workbook.addWorksheet("Program Summary");
  summarySheet.columns = [
    { header: "Program ID", key: "programId", width: 38 },
    { header: "Slug", key: "slug", width: 32 },
    { header: "Title", key: "title", width: 22 },
    { header: "Subtitle", key: "subtitle", width: 32 },
    { header: "Day", key: "dayLabel", width: 12 },
    { header: "Booked Seats", key: "bookedCount", width: 15 },
    { header: "Active Holds", key: "heldCount", width: 15 },
    { header: "Blocked Rows", key: "blockedCount", width: 15 },
    { header: "Bookable Capacity", key: "capacity", width: 18 },
    { header: "Remaining Seats", key: "remaining", width: 16 },
  ];

  for (const p of programs) {
    const pid = String(p.id);
    const progRes = reservations.filter((r) => String(r.program_id) === pid);
    const bookedCount = progRes.filter((r) => r.status === "booked").length;
    const heldCount = progRes.filter(
      (r) => r.status === "held" && r.expires_at && new Date(String(r.expires_at)) >= now,
    ).length;
    const blockedCount = blockedSeats.filter((bs) => String(bs.program_id) === pid).length;
    const activeCount = bookedCount + heldCount;
    const capacity = activeCount >= REAR_ROW_UNLOCK_THRESHOLD ? 495 : 239;
    summarySheet.addRow({
      programId: pid,
      slug: String(p.slug ?? ""),
      title: String(p.title ?? ""),
      subtitle: String(p.subtitle ?? ""),
      dayLabel: String(p.day_label ?? ""),
      bookedCount,
      heldCount,
      blockedCount,
      capacity,
      remaining: Math.max(0, capacity - activeCount),
    });
  }

  const xlsxPath = path.join(backupDir, "knf26-audience-report.xlsx");
  await workbook.xlsx.writeFile(xlsxPath);

  console.log(
    JSON.stringify(
      {
        status: "BACKUP_COMPLETE",
        backupDir,
        files: [
          "full-restore.sql",
          "full-snapshot.json",
          "knf26-audience-report.xlsx",
          ...csvSpecs.map(([name]) => `csv/${name}`),
        ],
        counts,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

void runBackup().catch((error) => {
  console.error("Backup failed:", error);
  process.exit(1);
});
