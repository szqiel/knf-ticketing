import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import React from "react";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { requireAdmin } from "@/lib/admin/require-admin";
import { getReportRows } from "@/lib/admin/service";

type ReportData = Awaited<ReturnType<typeof getReportRows>>;

function parseFilters(url: URL) {
  const programId = url.searchParams.get("programId");
  return {
    programId: programId && programId !== "all" ? programId : undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  };
}

function formatWibDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function buildFilterSummaryText(report: ReportData): string {
  const parts: string[] = [];
  if (report.filters.programId && report.programSummary.length === 1) {
    const p = report.programSummary[0]!;
    parts.push(`Program: ${p.title}${p.subtitle ? ` — ${p.subtitle}` : ""}`);
  } else {
    parts.push(`Program: All Programs (${report.programSummary.length} sessions)`);
  }
  if (report.filters.from || report.filters.to) {
    parts.push(`Date Range: ${report.filters.from ?? "Start"} to ${report.filters.to ?? "Now"}`);
  }
  return parts.join("  •  ");
}

async function createExcel(report: ReportData) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KNF 2026 Ticketing System";
  workbook.created = new Date();

  const generatedAtStr = `${formatWibDateTime(new Date().toISOString())} WIB`;
  const filterText = buildFilterSummaryText(report);

  // ============================================================================
  // Sheet 1: Audience Bookings (Complete Roster)
  // ============================================================================
  const sheet = workbook.addWorksheet("Audience Bookings", {
    views: [{ state: "frozen", ySplit: 6 }],
  });

  sheet.columns = [
    { key: "no", width: 7 },
    { key: "bookingId", width: 38 },
    { key: "fullName", width: 28 },
    { key: "contact", width: 26 },
    { key: "programTitle", width: 18 },
    { key: "programSubtitle", width: 32 },
    { key: "dayLabel", width: 12 },
    { key: "timeSlot", width: 16 },
    { key: "seatLabel", width: 10 },
    { key: "status", width: 14 },
    { key: "source", width: 12 },
    { key: "createdAt", width: 22 },
    { key: "cancelledAt", width: 22 },
    { key: "cancelledReason", width: 28 },
  ];

  // Title & Metadata Banner
  const titleRow = sheet.addRow(["KNF 2026 — OFFICIAL AUDIENCE & BOOKING REPORT"]);
  titleRow.font = { bold: true, size: 15, color: { argb: "FF0F172A" } };
  sheet.mergeCells("A1:N1");

  const metaRow = sheet.addRow([`Generated: ${generatedAtStr}   |   ${filterText}`]);
  metaRow.font = { size: 10, color: { argb: "FF475569" } };
  sheet.mergeCells("A2:N2");

  sheet.addRow([]);

  const kpiRow = sheet.addRow([
    "Total Records:",
    report.summary.total,
    "Confirmed (BOOKED):",
    report.summary.valid,
    "Cancelled:",
    report.summary.cancelled,
    "Sessions Included:",
    report.programSummary.length,
  ]);
  kpiRow.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };

  sheet.addRow([]);

  const headers = [
    "No.",
    "Booking ID",
    "Attendee Full Name",
    "No. Telp / Instagram",
    "Program",
    "Session Subtitle",
    "Day",
    "Time Slot",
    "Seat",
    "Status",
    "Source",
    "Booked At (WIB)",
    "Cancelled At (WIB)",
    "Cancelled Reason",
  ];
  const headerRow = sheet.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F172A" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF0F172A" } },
      bottom: { style: "thin", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FF334155" } },
      right: { style: "thin", color: { argb: "FF334155" } },
    };
  });

  report.rows.forEach((row, index) => {
    const isBooked = row.status === "booked";
    const dataRow = sheet.addRow([
      index + 1,
      row.bookingId,
      row.fullName,
      row.contact,
      row.programTitle,
      row.programSubtitle ?? "—",
      row.programDayLabel ?? "—",
      row.programTimeSlot ?? "—",
      row.seatLabel ?? "—",
      row.status.toUpperCase(),
      row.source.toUpperCase(),
      formatWibDateTime(row.createdAt),
      row.cancelledAt ? formatWibDateTime(row.cancelledAt) : "—",
      row.cancelledReason ?? "—",
    ]);

    const bgArgb = index % 2 === 1 ? "FFF8FAFC" : "FFFFFFFF";
    dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: bgArgb },
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      cell.font = { size: 10, color: { argb: "FF1E293B" } };
      cell.alignment = {
        vertical: "middle",
        horizontal: colNumber === 1 || colNumber === 9 || colNumber === 10 || colNumber === 11 ? "center" : "left",
      };

      if (colNumber === 3) {
        cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
      } else if (colNumber === 9) {
        cell.font = { bold: true, size: 10, color: { argb: "FF0284C7" } };
      } else if (colNumber === 10) {
        cell.font = {
          bold: true,
          size: 10,
          color: { argb: isBooked ? "FF166534" : "FF991B1B" },
        };
      }
    });
  });

  sheet.autoFilter = {
    from: { row: 6, column: 1 },
    to: { row: Math.max(6, 6 + report.rows.length), column: headers.length },
  };

  // ============================================================================
  // Sheet 2: Program Summary
  // ============================================================================
  const progSheet = workbook.addWorksheet("Program Summary", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  progSheet.columns = [
    { key: "no", width: 7 },
    { key: "title", width: 20 },
    { key: "subtitle", width: 34 },
    { key: "dayLabel", width: 12 },
    { key: "timeSlot", width: 18 },
    { key: "capacity", width: 16 },
    { key: "valid", width: 18 },
    { key: "cancelled", width: 16 },
    { key: "occupancy", width: 16 },
    { key: "status", width: 16 },
  ];

  const progTitle = progSheet.addRow(["KNF 2026 — PER-PROGRAM SESSION BREAKDOWN"]);
  progTitle.font = { bold: true, size: 14, color: { argb: "FF0F172A" } };
  progSheet.mergeCells("A1:J1");

  const progMeta = progSheet.addRow([`Generated: ${generatedAtStr}   |   ${filterText}`]);
  progMeta.font = { size: 10, color: { argb: "FF475569" } };
  progSheet.mergeCells("A2:J2");

  progSheet.addRow([]);

  const progHeaders = [
    "No.",
    "Program",
    "Session Subtitle",
    "Day",
    "Time Slot",
    "Hall Capacity",
    "Confirmed Active",
    "Cancelled",
    "Occupancy Rate",
    "Session Status",
  ];
  const progHeaderRow = progSheet.addRow(progHeaders);
  progHeaderRow.height = 24;
  progHeaderRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F172A" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      top: { style: "thin", color: { argb: "FF0F172A" } },
      bottom: { style: "thin", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FF334155" } },
      right: { style: "thin", color: { argb: "FF334155" } },
    };
  });

  report.programSummary.forEach((p, idx) => {
    const r = progSheet.addRow([
      idx + 1,
      p.title,
      p.subtitle ?? "—",
      p.dayLabel,
      p.timeSlot,
      p.capacity,
      p.valid,
      p.cancelled,
      `${p.occupancyRate}%`,
      p.bookingOpen ? "OPEN" : "CLOSED",
    ]);
    const bgArgb = idx % 2 === 1 ? "FFF8FAFC" : "FFFFFFFF";
    r.eachCell((cell, colNumber) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: bgArgb },
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      cell.font = {
        bold: colNumber === 2 || colNumber === 7,
        size: 10,
        color: { argb: "FF1E293B" },
      };
    });
  });

  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

const pdfStyles = StyleSheet.create({
  page: {
    paddingTop: 26,
    paddingBottom: 42,
    paddingHorizontal: 26,
    fontSize: 8.5,
    color: "#0f172a",
    backgroundColor: "#ffffff",
  },
  banner: {
    backgroundColor: "#0f172a",
    borderRadius: 6,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#ffffff",
    marginBottom: 3,
  },
  bannerSub: {
    fontSize: 8.5,
    color: "#94a3b8",
  },
  bannerMetaRight: {
    alignItems: "flex-end",
  },
  bannerMetaText: {
    fontSize: 8,
    color: "#cbd5e1",
    marginBottom: 2,
  },
  kpiGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 5,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  kpiLabel: {
    fontSize: 7.5,
    color: "#475569",
    marginBottom: 3,
    textTransform: "uppercase",
  },
  kpiValue: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#0f172a",
  },
  kpiValueValid: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#0284c7",
  },
  kpiValueCancelled: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#dc2626",
  },
  sectionHeading: {
    fontSize: 10.5,
    fontWeight: "bold",
    color: "#0f172a",
    marginBottom: 6,
    marginTop: 4,
  },
  table: {
    width: "100%",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 4,
    marginBottom: 14,
  },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#0f172a",
    borderBottomWidth: 1,
    borderBottomColor: "#0f172a",
    minHeight: 22,
    alignItems: "center",
  },
  tableHeaderCell: {
    color: "#ffffff",
    fontSize: 7.5,
    fontWeight: "bold",
    paddingVertical: 5,
    paddingHorizontal: 5,
    borderRightWidth: 1,
    borderRightColor: "#334155",
  },
  tableHeaderCellLast: {
    color: "#ffffff",
    fontSize: 7.5,
    fontWeight: "bold",
    paddingVertical: 5,
    paddingHorizontal: 5,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    minHeight: 21,
    alignItems: "stretch",
    backgroundColor: "#ffffff",
  },
  tableRowZebra: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    minHeight: 21,
    alignItems: "stretch",
    backgroundColor: "#f8fafc",
  },
  cell: {
    paddingVertical: 4.5,
    paddingHorizontal: 5,
    borderRightWidth: 1,
    borderRightColor: "#e2e8f0",
    justifyContent: "center",
  },
  cellLast: {
    paddingVertical: 4.5,
    paddingHorizontal: 5,
    justifyContent: "center",
  },
  primaryText: {
    fontSize: 8,
    fontWeight: "bold",
    color: "#0f172a",
  },
  secondaryText: {
    fontSize: 7,
    color: "#475569",
    marginTop: 1,
  },
  contactText: {
    fontSize: 8,
    color: "#0369a1",
    fontWeight: "bold",
  },
  seatPill: {
    backgroundColor: "#e0f2fe",
    color: "#0369a1",
    fontWeight: "bold",
    fontSize: 8,
    paddingVertical: 2,
    paddingHorizontal: 4,
    borderRadius: 3,
    textAlign: "center",
  },
  statusBooked: {
    backgroundColor: "#dcfce7",
    color: "#166534",
    fontWeight: "bold",
    fontSize: 7,
    paddingVertical: 2,
    paddingHorizontal: 4,
    borderRadius: 3,
    textAlign: "center",
  },
  statusCancelled: {
    backgroundColor: "#fee2e2",
    color: "#991b1b",
    fontWeight: "bold",
    fontSize: 7,
    paddingVertical: 2,
    paddingHorizontal: 4,
    borderRadius: 3,
    textAlign: "center",
  },
  emptyBox: {
    padding: 16,
    textAlign: "center",
    color: "#64748b",
    fontSize: 9,
  },
  footer: {
    position: "absolute",
    bottom: 16,
    left: 26,
    right: 26,
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
    paddingTop: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: "#64748b",
  },
});

// Column Widths for Table 1 (Program Summary) = 100%
const PROG_COLS = {
  no: "5%",
  title: "18%",
  subtitle: "27%",
  schedule: "18%",
  capacity: "8%",
  valid: "8%",
  cancelled: "8%",
  occupancy: "8%",
} as const;

// Column Widths for Table 2 (Audience Roster) = 100%
const ROSTER_COLS = {
  no: "4%",
  ticketId: "8%",
  fullName: "16%",
  contact: "16%",
  program: "19%",
  schedule: "11%",
  seat: "5%",
  source: "5%",
  status: "8%",
  createdAt: "8%",
} as const;

async function createPdf(report: ReportData) {
  const generatedAtStr = `${formatWibDateTime(new Date().toISOString())} WIB`;
  const filterText = buildFilterSummaryText(report);

  // Header Banner
  const headerBanner = React.createElement(
    View,
    { style: pdfStyles.banner },
    React.createElement(
      View,
      null,
      React.createElement(
        Text,
        { style: pdfStyles.bannerTitle },
        "KNF 2026 — OFFICIAL AUDIENCE & BOOKING REPORT",
      ),
      React.createElement(Text, { style: pdfStyles.bannerSub }, filterText),
    ),
    React.createElement(
      View,
      { style: pdfStyles.bannerMetaRight },
      React.createElement(
        Text,
        { style: pdfStyles.bannerMetaText },
        `Exported: ${generatedAtStr}`,
      ),
      React.createElement(
        Text,
        { style: pdfStyles.bannerMetaText },
        `Total Records: ${report.summary.total} (${report.summary.valid} Active / ${report.summary.cancelled} Cancelled)`,
      ),
    ),
  );

  // KPI Cards
  const kpiSection = React.createElement(
    View,
    { style: pdfStyles.kpiGrid },
    React.createElement(
      View,
      { style: pdfStyles.kpiCard },
      React.createElement(Text, { style: pdfStyles.kpiLabel }, "Total Audience Records"),
      React.createElement(Text, { style: pdfStyles.kpiValue }, String(report.summary.total)),
    ),
    React.createElement(
      View,
      { style: pdfStyles.kpiCard },
      React.createElement(Text, { style: pdfStyles.kpiLabel }, "Confirmed Active (BOOKED)"),
      React.createElement(Text, { style: pdfStyles.kpiValueValid }, String(report.summary.valid)),
    ),
    React.createElement(
      View,
      { style: pdfStyles.kpiCard },
      React.createElement(Text, { style: pdfStyles.kpiLabel }, "Cancelled Tickets"),
      React.createElement(
        Text,
        { style: pdfStyles.kpiValueCancelled },
        String(report.summary.cancelled),
      ),
    ),
    React.createElement(
      View,
      { style: pdfStyles.kpiCard },
      React.createElement(Text, { style: pdfStyles.kpiLabel }, "Programs Included"),
      React.createElement(
        Text,
        { style: pdfStyles.kpiValue },
        `${report.programSummary.length} Sessions`,
      ),
    ),
  );

  // Table 1: Program Summary Table
  const programTableHeader = React.createElement(
    View,
    { style: pdfStyles.tableHeaderRow },
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.no, textAlign: "center" }] },
      "No.",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.title }] },
      "Program",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.subtitle }] },
      "Session Subtitle",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.schedule }] },
      "Schedule",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.capacity, textAlign: "center" }] },
      "Capacity",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.valid, textAlign: "center" }] },
      "Confirmed",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: PROG_COLS.cancelled, textAlign: "center" }] },
      "Cancelled",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCellLast, { width: PROG_COLS.occupancy, textAlign: "center" }] },
      "Occupancy",
    ),
  );

  const programTableRows = report.programSummary.map((p, idx) =>
    React.createElement(
      View,
      {
        key: p.id,
        wrap: false,
        style: idx % 2 === 1 ? pdfStyles.tableRowZebra : pdfStyles.tableRow,
      },
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.no, alignItems: "center" }] },
        React.createElement(Text, null, String(idx + 1)),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.title }] },
        React.createElement(Text, { style: pdfStyles.primaryText }, p.title),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.subtitle }] },
        React.createElement(Text, null, p.subtitle ?? "—"),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.schedule }] },
        React.createElement(Text, null, `${p.dayLabel} • ${p.timeSlot}`),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.capacity, alignItems: "center" }] },
        React.createElement(Text, null, String(p.capacity)),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.valid, alignItems: "center" }] },
        React.createElement(
          Text,
          { style: [pdfStyles.primaryText, { color: "#0284c7" }] },
          String(p.valid),
        ),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cell, { width: PROG_COLS.cancelled, alignItems: "center" }] },
        React.createElement(
          Text,
          { style: { color: p.cancelled > 0 ? "#dc2626" : "#64748b" } },
          String(p.cancelled),
        ),
      ),
      React.createElement(
        View,
        { style: [pdfStyles.cellLast, { width: PROG_COLS.occupancy, alignItems: "center" }] },
        React.createElement(Text, { style: pdfStyles.primaryText }, `${p.occupancyRate}%`),
      ),
    ),
  );

  // Table 2: Complete Audience Booking Roster Table
  const rosterTableHeader = React.createElement(
    View,
    { style: pdfStyles.tableHeaderRow, fixed: true },
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.no, textAlign: "center" }] },
      "No.",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.ticketId }] },
      "Booking ID",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.fullName }] },
      "Attendee Name",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.contact }] },
      "No. Telp / Instagram",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.program }] },
      "Program & Subtitle",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.schedule }] },
      "Schedule",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.seat, textAlign: "center" }] },
      "Seat",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.source, textAlign: "center" }] },
      "Source",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCell, { width: ROSTER_COLS.status, textAlign: "center" }] },
      "Status",
    ),
    React.createElement(
      Text,
      { style: [pdfStyles.tableHeaderCellLast, { width: ROSTER_COLS.createdAt }] },
      "Booked (WIB)",
    ),
  );

  const rosterTableRows =
    report.rows.length > 0
      ? report.rows.map((row, idx) => {
          const isBooked = row.status === "booked";
          return React.createElement(
            View,
            {
              key: row.bookingId,
              wrap: false,
              style: idx % 2 === 1 ? pdfStyles.tableRowZebra : pdfStyles.tableRow,
            },
            // 1. No.
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.no, alignItems: "center" }] },
              React.createElement(Text, null, String(idx + 1)),
            ),
            // 2. Booking ID
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.ticketId }] },
              React.createElement(
                Text,
                { style: pdfStyles.secondaryText },
                `#${row.bookingId.slice(0, 8).toUpperCase()}`,
              ),
            ),
            // 3. Full Name
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.fullName }] },
              React.createElement(Text, { style: pdfStyles.primaryText }, row.fullName),
            ),
            // 4. No. Telp / Instagram (contact)
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.contact }] },
              React.createElement(
                Text,
                { style: pdfStyles.contactText },
                row.contact || "—",
              ),
            ),
            // 5. Program & Subtitle
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.program }] },
              React.createElement(Text, { style: pdfStyles.primaryText }, row.programTitle),
              row.programSubtitle
                ? React.createElement(
                    Text,
                    { style: pdfStyles.secondaryText },
                    row.programSubtitle,
                  )
                : null,
            ),
            // 6. Schedule
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.schedule }] },
              React.createElement(
                Text,
                null,
                row.programDayLabel ? `${row.programDayLabel}` : "—",
              ),
              row.programTimeSlot
                ? React.createElement(
                    Text,
                    { style: pdfStyles.secondaryText },
                    row.programTimeSlot,
                  )
                : null,
            ),
            // 7. Seat Label
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.seat, alignItems: "center" }] },
              React.createElement(
                Text,
                { style: pdfStyles.seatPill },
                row.seatLabel ?? "—",
              ),
            ),
            // 8. Source
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.source, alignItems: "center" }] },
              React.createElement(
                Text,
                { style: pdfStyles.secondaryText },
                row.source.toUpperCase(),
              ),
            ),
            // 9. Status (+ Cancelled Reason)
            React.createElement(
              View,
              { style: [pdfStyles.cell, { width: ROSTER_COLS.status, alignItems: "center" }] },
              React.createElement(
                Text,
                { style: isBooked ? pdfStyles.statusBooked : pdfStyles.statusCancelled },
                row.status.toUpperCase(),
              ),
              !isBooked && row.cancelledReason
                ? React.createElement(
                    Text,
                    { style: [pdfStyles.secondaryText, { textAlign: "center" }] },
                    row.cancelledReason,
                  )
                : null,
            ),
            // 10. Booked At (WIB)
            React.createElement(
              View,
              { style: [pdfStyles.cellLast, { width: ROSTER_COLS.createdAt }] },
              React.createElement(
                Text,
                { style: { fontSize: 7.5 } },
                formatWibDateTime(row.createdAt),
              ),
            ),
          );
        })
      : [
          React.createElement(
            View,
            { key: "empty", style: pdfStyles.emptyBox },
            React.createElement(Text, null, "No booking records match the selected filters."),
          ),
        ];

  const footer = React.createElement(
    View,
    { style: pdfStyles.footer, fixed: true },
    React.createElement(
      Text,
      null,
      `KNF 2026 Ticketing System • Official Export (${generatedAtStr})`,
    ),
    React.createElement(Text, {
      render: ({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`,
    }),
  );

  const document = React.createElement(
    Document,
    {
      title: "KNF 2026 Official Booking Report",
      author: "KNF 2026 Admin",
      subject: "Festival Audience & Booking Roster",
    },
    React.createElement(
      Page,
      { size: "A4", orientation: "landscape", style: pdfStyles.page },
      headerBanner,
      kpiSection,
      React.createElement(
        Text,
        { style: pdfStyles.sectionHeading },
        "1. Program Session Summary",
      ),
      React.createElement(
        View,
        { style: pdfStyles.table },
        programTableHeader,
        ...programTableRows,
      ),
      React.createElement(
        Text,
        { style: pdfStyles.sectionHeading },
        `2. Complete Audience Booking Roster (${report.rows.length} Records)`,
      ),
      React.createElement(
        View,
        { style: pdfStyles.table },
        rosterTableHeader,
        ...rosterTableRows,
      ),
      footer,
    ),
  );

  return new Uint8Array(await renderToBuffer(document));
}

export async function GET(request: Request) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const url = new URL(request.url);
  const report = await getReportRows(parseFilters(url));
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const dateSuffix = new Date().toISOString().slice(0, 10);

  if (format === "pdf") {
    return new NextResponse(await createPdf(report), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="knf26-booking-report-${dateSuffix}.pdf"`,
      },
    });
  }

  return new NextResponse(await createExcel(report), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="knf26-booking-report-${dateSuffix}.xlsx"`,
    },
  });
}
