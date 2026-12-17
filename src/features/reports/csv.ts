import { formatOrderItemQuantity } from "@/features/orders/schemas";
import { formatCentsInput } from "@/lib/money";

import type { ReportsSnapshot } from "./schemas";

function escapeCsvCell(raw: string | number): string {
  let str = String(raw);
  // Neutralize spreadsheet formula injection if exported data starts with a formula prefix.
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(cells: ReadonlyArray<string | number>): string {
  return cells.map(escapeCsvCell).join(",");
}

/**
 * Generates an Excel-friendly UTF-8 CSV (with BOM) summarizing the report snapshot.
 */
export function buildReportsCsv(report: ReportsSnapshot): string {
  const lines: string[] = [];

  lines.push(csvRow(["Lavandería Luz Estela — Reporte de Ventas y Operación"]));
  lines.push(csvRow(["Periodo", `${report.fromDate} a ${report.toDate}`]));
  lines.push("");

  lines.push(csvRow(["RESUMEN GENERAL"]));
  lines.push(csvRow(["Métrica", "Monto / Valor"]));
  lines.push(csvRow(["Total cobrado (MXN)", formatCentsInput(report.summary.totalCollectedCents)]));
  lines.push(csvRow(["Efectivo (MXN)", formatCentsInput(report.summary.cashCents)]));
  lines.push(csvRow(["Tarjeta (MXN)", formatCentsInput(report.summary.cardCents)]));
  lines.push(csvRow(["Transferencia (MXN)", formatCentsInput(report.summary.transferCents)]));
  lines.push(csvRow(["Órdenes recibidas", report.summary.ordersCreated]));
  lines.push(csvRow(["Facturado (MXN)", formatCentsInput(report.summary.ordersBilledCents)]));
  lines.push(
    csvRow(["Ticket promedio (MXN)", formatCentsInput(report.summary.averageTicketCents)]),
  );
  lines.push(
    csvRow(["Por cobrar total (MXN)", formatCentsInput(report.operations.totalReceivablesCents)]),
  );
  if (report.operations.deliveredBalanceCents > 0) {
    lines.push(
      csvRow([
        "Por cobrar fiado / entregadas (MXN)",
        formatCentsInput(report.operations.deliveredBalanceCents),
      ]),
    );
  }
  lines.push("");

  lines.push(csvRow(["VENTAS POR DÍA"]));
  lines.push(
    csvRow([
      "Fecha",
      "Órdenes",
      "Efectivo (MXN)",
      "Tarjeta (MXN)",
      "Transferencia (MXN)",
      "Total cobrado (MXN)",
    ]),
  );
  for (const row of report.dailySales) {
    lines.push(
      csvRow([
        row.date,
        row.ordersCreated,
        formatCentsInput(row.cashCents),
        formatCentsInput(row.cardCents),
        formatCentsInput(row.transferCents),
        formatCentsInput(row.totalCents),
      ]),
    );
  }
  lines.push("");

  lines.push(csvRow(["SERVICIOS MÁS PEDIDOS"]));
  lines.push(csvRow(["Servicio", "Órdenes", "Volumen", "Ingresos (MXN)"]));
  for (const svc of report.topServices) {
    lines.push(
      csvRow([
        svc.serviceName,
        svc.orderCount,
        formatOrderItemQuantity(svc.pricingType, svc.totalQuantityOrGrams),
        formatCentsInput(svc.totalRevenueCents),
      ]),
    );
  }
  lines.push("");

  lines.push(csvRow(["TOP CLIENTES DEL PERIODO"]));
  lines.push(csvRow(["Cliente", "Teléfono", "Órdenes", "Facturado (MXN)", "Saldo (MXN)"]));
  for (const cust of report.customers.topCustomers) {
    lines.push(
      csvRow([
        cust.customerName,
        cust.customerPhone,
        cust.orderCount,
        formatCentsInput(cust.totalBilledCents),
        formatCentsInput(cust.pendingBalanceCents),
      ]),
    );
  }
  lines.push("");

  lines.push(csvRow(["ÓRDENES SIN RECOGER EN RESGUARDO"]));
  lines.push(
    csvRow(["Folio", "Cliente", "Teléfono", "Ubicación", "Días sin recoger", "Saldo (MXN)"]),
  );
  for (const item of report.unclaimed.oldestItems) {
    lines.push(
      csvRow([
        item.folio,
        item.customerName,
        item.customerPhone,
        item.location || "Sin asignar",
        item.daysWaiting,
        formatCentsInput(item.balanceCents),
      ]),
    );
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function downloadReportsCsv(report: ReportsSnapshot): void {
  const csv = buildReportsCsv(report);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `reporte-luz-estela-${report.fromDate}_a_${report.toDate}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
