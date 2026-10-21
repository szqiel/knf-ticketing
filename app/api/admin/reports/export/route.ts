import { NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/admin/require-admin";
import { getReportRows } from "@/lib/admin/service";
import { createExcel, createPdf } from "@/lib/admin/report-export";

function parseFilters(url: URL) {
  const programId = url.searchParams.get("programId");
  return {
    programId: programId && programId !== "all" ? programId : undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  };
}

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export async function GET(request: Request) {
  await connection();
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const url = new URL(request.url);
  const report = await getReportRows(parseFilters(url));
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const dateSuffix = new Date().toISOString().slice(0, 10);

  if (format === "pdf") {
    const pdfBytes = await createPdf(report);
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        ...NO_CACHE_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="knf26-official-booking-report-${dateSuffix}.pdf"`,
      },
    });
  }

  const xlsxBytes = await createExcel(report);
  return new NextResponse(Buffer.from(xlsxBytes), {
    headers: {
      ...NO_CACHE_HEADERS,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="knf26-official-booking-report-${dateSuffix}.xlsx"`,
    },
  });
}
