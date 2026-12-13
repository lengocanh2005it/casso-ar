import type {
  TopOverdueReportItem,
  WeeklyCollectionReport,
} from '../domain/weekly-collection-report';

export interface WeeklyCollectionReportEmailContent {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const escaped: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return escaped[character] ?? character;
  });
}

function formatVnd(value: string): string {
  const normalized = value.replace(/^0+(?=\d)/, '') || '0';
  const groups: string[] = [];
  for (let end = normalized.length; end > 0; end -= 3) {
    groups.unshift(normalized.slice(Math.max(0, end - 3), end));
  }
  return `${groups.join('.')} ₫`;
}

function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function topOverdueText(item: TopOverdueReportItem): string {
  const invoice = item.invoiceNumber ? ` · ${item.invoiceNumber}` : '';
  return `${item.customerName}${invoice}: ${formatVnd(item.remainingAmount)} (hạn ${formatDate(item.dueDate)})`;
}

export function renderWeeklyCollectionReportEmail(
  report: WeeklyCollectionReport,
  organizationName: string,
): WeeklyCollectionReportEmailContent {
  const periodLabel = `${formatDate(report.weekStart)}–${formatDate(report.weekEnd)}`;
  const subject = `Báo cáo thu hồi tuần ${formatDate(report.weekStart)} — ${organizationName}`;
  const metrics = [
    ['Lượt Copilot', String(report.copilotTurnCount)],
    ['Nháp đã tạo', String(report.draftsCreated)],
    ['Nháp đã gửi', String(report.draftsSent)],
    ['Tiền đã thu', formatVnd(report.collectedAmount)],
    ['Công nợ còn lại', formatVnd(report.outstandingAmount)],
    ['Exception Queue', String(report.exceptionQueueCount)],
  ];
  const topOverdue = report.topOverdue.length
    ? report.topOverdue.map(topOverdueText)
    : ['Không có khoản quá hạn.'];
  const metricRows = metrics
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px;border-bottom:1px solid #e5ece8;">${escapeHtml(label)}</td><td style="padding:8px;border-bottom:1px solid #e5ece8;text-align:right;font-weight:600;">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  const overdueHtml = topOverdue
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');
  const html = `<!doctype html><html lang="vi"><body style="font-family:Arial,sans-serif;color:#22312a;line-height:1.6;"><h1>${escapeHtml(subject)}</h1><p>${escapeHtml(organizationName)} · Kỳ ${escapeHtml(periodLabel)}</p><table style="border-collapse:collapse;width:100%;max-width:600px;">${metricRows}</table><h2>Top 5 khoản quá hạn</h2><ol>${overdueHtml}</ol><p>Đây là báo cáo tự động từ Casso AR.</p></body></html>`;
  const text = [
    subject,
    `${organizationName} · Kỳ ${periodLabel}`,
    ...metrics.map(([label, value]) => `${label}: ${value}`),
    'Top 5 khoản quá hạn:',
    ...topOverdue.map((item) => `- ${item}`),
    'Đây là báo cáo tự động từ Casso AR.',
  ].join('\n');

  return { subject, html, text };
}
