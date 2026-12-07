import type {AppPreferences, LoanSummary, PortfolioView} from './engine.js';
import {formatInr, todayIst} from './money.js';
import {buildSafeUpiUri, generateQrSvgDataUrl} from './qrOffline.js';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function paiseDecimal(p: bigint): string {
  const sign = p < 0n ? '-' : '';
  const abs = p < 0n ? -p : p;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

function rateString(rateScaled: bigint): string {
  const whole = rateScaled / 10000n;
  const frac = rateScaled % 10000n;
  return frac === 0n ? whole.toString() : `${whole}.${String(frac).padStart(4, '0').replace(/0+$/, '')}`;
}

export function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[ \t\r]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildMonthlyCsvContent(portfolio: PortfolioView, activeYm: string): string {
  const lines: string[] = [];
  lines.push([
    'क्र.', 'ग्राहक नाव', 'स्थिती', 'मोबाईल', 'जामीनदार', 'सध्याचे मुद्दल (₹)', 'दर (%)',
    'प्रकार', `${activeYm} व्याज (₹)`, 'बाकी व्याज (₹)', 'वॉलेट (₹)', 'सुरुवात दिनांक', 'शेरा'
  ].map(csvCell).join(','));

  portfolio.loans.forEach((l, idx) => {
    lines.push([
      idx + 1,
      l.meta.name,
      l.meta.closed ? 'बंद' : (l.due === 0n ? 'पूर्ण जमा' : 'बाकी'),
      l.meta.mobile,
      l.meta.guarantor,
      paiseDecimal(l.actualPrincipal),
      rateString(l.terms.rate),
      `${l.terms.period}/${l.terms.method}`,
      paiseDecimal(l.monthInterest),
      paiseDecimal(l.due),
      paiseDecimal(l.wallet),
      l.startDate,
      l.meta.note
    ].map(csvCell).join(','));
  });

  if (portfolio.udhaari.length > 0) {
    lines.push('');
    lines.push(['क्र.', 'उधारी व्यक्ती', 'मोबाईल', 'दिनांक', 'दिलेली (₹)', 'परत (₹)', 'बाकी (₹)', 'स्थिती', ''].map(csvCell).join(','));
    portfolio.udhaari.forEach((u, idx) => {
      lines.push([
        idx + 1, u.name, u.mobile, u.date,
        paiseDecimal(u.given), paiseDecimal(u.repaid), paiseDecimal(u.outstanding), u.status, ''
      ].map(csvCell).join(','));
    });
  }
  return '\uFEFF' + lines.join('\r\n');
}

function triggerCsvDownload(filename: string, lines: string[][]): void {
  const bomContent = '\uFEFF' + lines.map(row => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([bomContent], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCashbookCsv(portfolio: PortfolioView, activeYm: string): void {
  const rows: string[][] = [['दिनांक', 'जर्नल ID', 'खाते', 'आवक (Debit ₹)', 'जावक (Credit ₹)']];
  for (const e of portfolio.entries) {
    for (const p of e.postings) {
      rows.push([e.date, e.id, p.account, paiseDecimal(p.debit), paiseDecimal(p.credit)]);
    }
  }
  triggerCsvDownload(`vyaj-cashbook-${activeYm}.csv`, rows);
}

export function exportAuditCsv(portfolio: PortfolioView, activeYm: string): void {
  const rows: string[][] = [['क्र.', 'इव्हेंट ID', 'दिनांक', 'प्रकार', 'उपकला', 'खाते संदर्भ', 'तपशील', 'रक्कम (₹)']];
  for (const a of portfolio.auditLog) {
    rows.push([String(a.seq), a.id, a.date, a.kind, a.subKind, a.refId, a.label, paiseDecimal(a.amountPaise)]);
  }
  triggerCsvDownload(`vyaj-audit-log-${activeYm}.csv`, rows);
}

export function exportMonthlyCsv(portfolio: PortfolioView, activeYm: string): void {
  const content = buildMonthlyCsvContent(portfolio, activeYm);
  const blob = new Blob([content], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vyaj-hishob-${activeYm}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printHtmlA4(htmlContent: string): void {
  let area = document.getElementById('printArea');
  if (!area) {
    area = document.createElement('div');
    area.id = 'printArea';
    document.body.appendChild(area);
  }
  area.innerHTML = htmlContent;
  window.print();
}

export function buildMasterMonthlyA4Html(portfolio: PortfolioView, prefs: AppPreferences, activeYm: string): string {
  const rowsHtml = portfolio.loans.map((l, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td><strong>${esc(l.meta.name)}</strong>${l.meta.mobile ? `<br><small>${esc(l.meta.mobile)}</small>` : ''}</td>
      <td class="pw-num">${esc(formatInr(l.actualPrincipal, false))}</td>
      <td class="pw-num">${esc(rateString(l.terms.rate))}% (${esc(l.terms.period)})</td>
      <td class="pw-num">${esc(formatInr(l.monthInterest, false))}</td>
      <td class="pw-num">${esc(formatInr(l.due, false))}</td>
      <td class="pw-num">${esc(formatInr(l.wallet, false))}</td>
      <td>${l.meta.closed ? 'बंद' : (l.due === 0n ? 'पूर्ण जमा' : 'बाकी')}</td>
    </tr>
  `).join('');

  const udRows = portfolio.udhaari.map((u, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td><strong>${esc(u.name)}</strong>${u.mobile ? `<br><small>${esc(u.mobile)}</small>` : ''}</td>
      <td>${esc(u.date)}</td>
      <td class="pw-num">${esc(formatInr(u.given, false))}</td>
      <td class="pw-num">${esc(formatInr(u.repaid, false))}</td>
      <td class="pw-num">${esc(formatInr(u.outstanding, false))}</td>
      <td>${esc(u.status)}</td>
    </tr>
  `).join('');

  return `
    <div class="pw-head">
      <div>
        <div class="pw-title">${esc(prefs.bizName)} — मासिक मास्टर अहवाल (${esc(activeYm)})</div>
        <div class="pw-sub">${esc(prefs.ownerName)} · दिनांक: ${esc(todayIst())} · खाती: ${portfolio.loans.length}</div>
      </div>
    </div>
    <div class="pw-kpi">
      <span>एकूण मुद्दल: <strong>${esc(formatInr(portfolio.totalPrincipal, false))}</strong></span>
      <span>बाकी व्याज: <strong>${esc(formatInr(portfolio.totalDue, false))}</strong></span>
      <span>व्याज उत्पन्न: <strong>${esc(formatInr(portfolio.interestIncome, false))}</strong></span>
      <span>वॉलेट: <strong>${esc(formatInr(portfolio.totalWallet, false))}</strong></span>
      <span>उधारी बाकी: <strong>${esc(formatInr(portfolio.totalUdhaariOutstanding, false))}</strong></span>
    </div>
    <table class="pw-tbl">
      <thead><tr><th>क्र.</th><th>ग्राहक (मोबाईल)</th><th>मुद्दल</th><th>दर</th><th>${esc(activeYm)} व्याज</th><th>बाकी व्याज</th><th>वॉलेट</th><th>स्थिती</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="8">कोणतीही कर्जे नाहीत</td></tr>'}</tbody>
      <tfoot><tr><td colspan="2"><strong>एकूण</strong></td><td class="pw-num"><strong>${esc(formatInr(portfolio.totalPrincipal, false))}</strong></td><td></td><td></td><td class="pw-num"><strong>${esc(formatInr(portfolio.totalDue, false))}</strong></td><td class="pw-num"><strong>${esc(formatInr(portfolio.totalWallet, false))}</strong></td><td></td></tr></tfoot>
    </table>
    ${portfolio.udhaari.length ? `
      <div class="pw-sec-title">स्वतंत्र उधारी अहवाल (${portfolio.udhaari.length})</div>
      <table class="pw-tbl">
        <thead><tr><th>क्र.</th><th>व्यक्ती</th><th>दिनांक</th><th>दिलेली</th><th>परत</th><th>येणे बाकी</th><th>स्थिती</th></tr></thead>
        <tbody>${udRows}</tbody>
      </table>
    ` : ''}
  `;
}

export function buildPassbookA4Html(
  loan: LoanSummary,
  prefs: AppPreferences,
  filter: 'all' | 'principal' | 'interest'
): string {
  const filtered = loan.events.filter(ev => {
    if (filter === 'principal') return ev.kind === 'open-loan' || ev.kind === 'convert-udhaari' || ev.principalDelta !== 0n;
    if (filter === 'interest') return ev.kind === 'assess' || ev.kind === 'collect' || ev.kind === 'terms';
    return true;
  });
  const rows = filtered.map((ev, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(ev.date)}</td>
      <td>${esc(ev.label)}</td>
      <td class="pw-num">${esc(formatInr(ev.amountPaise, false))}</td>
    </tr>
  `).join('');

  return `
    <div class="pw-head">
      <div>
        <div class="pw-title">${esc(prefs.bizName)} — ग्राहक पासबुक (${esc(filter.toUpperCase())})</div>
        <div class="pw-sub">ग्राहक: ${esc(loan.meta.name)} ${loan.meta.mobile ? `(${esc(loan.meta.mobile)})` : ''} · दिनांक: ${esc(todayIst())}</div>
      </div>
    </div>
    <div class="pw-kpi">
      <span>सध्याचे मुद्दल: <strong>${esc(formatInr(loan.actualPrincipal, false))}</strong></span>
      <span>बाकी व्याज: <strong>${esc(formatInr(loan.due, false))}</strong></span>
      <span>वॉलेट: <strong>${esc(formatInr(loan.wallet, false))}</strong></span>
    </div>
    <table class="pw-tbl">
      <thead><tr><th>क्र.</th><th>दिनांक</th><th>तपशील</th><th>रक्कम</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4">नोंदी नाहीत</td></tr>'}</tbody>
    </table>
  `;
}

export function buildVachanChitthiA4Html(loan: LoanSummary, prefs: AppPreferences): string {
  return `
    <div class="pw-head">
      <div class="pw-title">वचनचिट्ठी (Promissory Note) — ${esc(prefs.bizName)}</div>
      <div class="pw-sub">दिनांक: ${esc(todayIst())}</div>
    </div>
    <p style="line-height:1.8;font-size:13pt;">
      मी, <strong>${esc(loan.meta.name)}</strong>
      ${loan.meta.mobile ? `(मो. ${esc(loan.meta.mobile)})` : ''}
      यांस कळवितो की, मी <strong>${esc(prefs.ownerName)}</strong> (${esc(prefs.bizName)}) यांचेकडून
      दिनांक <strong>${esc(loan.startDate)}</strong> रोजी रक्कम
      <strong>${esc(formatInr(loan.actualPrincipal, false))}</strong> व्याजाने घेतली आहे.
      ${loan.meta.guarantor ? `जामीनदार: <strong>${esc(loan.meta.guarantor)}</strong>.` : ''}
      सदर रक्कम व देय व्याज मागणीप्रमाणे परत करण्याचे मान्य आहे.
    </p>
    <div style="display:flex;justify-content:space-between;margin-top:48px;">
      <div>घेणाऱ्याची सही: __________________</div>
      <div>जामीनदाराची सही: __________________</div>
    </div>
  `;
}

export function buildReceiptQr(prefs: AppPreferences, loanName: string, amountPaise: bigint): {uri: string; svgUrl: string} {
  if (!prefs.upiId.trim()) return {uri: '', svgUrl: ''};
  const uri = buildSafeUpiUri({
    upiId: prefs.upiId,
    payeeName: prefs.bizName,
    amountPaise,
    note: `${loanName} Vyaj`
  });
  return {uri, svgUrl: generateQrSvgDataUrl(uri)};
}

export function buildFyStatementA4Html(
  prefs: AppPreferences,
  fyLabel: string,
  startDate: string,
  endDate: string,
  stats: {
    disbursed: bigint;
    recovered: bigint;
    interestAssessed: bigint;
    udGiven: bigint;
    udRepaid: bigint;
    expense: bigint;
    netLiquid: bigint;
    closingPrincipal: bigint;
  }
): string {
  return `
    <div class="pw-head">
      <div class="pw-title">${esc(prefs.bizName)} — वार्षिक आर्थिक विवरणपत्र (${esc(fyLabel)})</div>
      <div class="pw-sub">कालावधी: ${esc(startDate)} ते ${esc(endDate)} · मालक: ${esc(prefs.ownerName)} · प्रिंट: ${esc(todayIst())}</div>
    </div>
    <table class="pw-tbl">
      <thead><tr><th>तपशील</th><th class="pw-num">रक्कम</th></tr></thead>
      <tbody>
        <tr><td>नवीन / अतिरिक्त मुद्दल वाटप (Disbursed)</td><td class="pw-num">${esc(formatInr(stats.disbursed, false))}</td></tr>
        <tr><td>आकारलेले एकूण व्याज (Assessed Interest)</td><td class="pw-num">${esc(formatInr(stats.interestAssessed, false))}</td></tr>
        <tr><td>एकूण वसुली जमा (Recovered)</td><td class="pw-num">${esc(formatInr(stats.recovered, false))}</td></tr>
        <tr><td>उधारी दिलेली रक्कम</td><td class="pw-num">${esc(formatInr(stats.udGiven, false))}</td></tr>
        <tr><td>उधारी परत जमा</td><td class="pw-num">${esc(formatInr(stats.udRepaid, false))}</td></tr>
        <tr><td>कार्यालयीन खर्च (Expense)</td><td class="pw-num">${esc(formatInr(stats.expense, false))}</td></tr>
        <tr><td>बंद सक्रिय मुद्दल (Closing Principal)</td><td class="pw-num">${esc(formatInr(stats.closingPrincipal, false))}</td></tr>
        <tr><td>निव्वळ रोख + बँक शिल्लक (Net Liquid)</td><td class="pw-num"><strong>${esc(formatInr(stats.netLiquid, false))}</strong></td></tr>
      </tbody>
    </table>
  `;
}

export function buildDetailedMasterA4Html(portfolio: PortfolioView, prefs: AppPreferences, activeYm: string): string {
  const rowsHtml = portfolio.loans.map((l, idx) => {
    const pastDue = l.duesByMonth.filter(d => d.month < activeYm).reduce((s, d) => s + d.due, 0n);
    const curDue = l.duesByMonth.find(d => d.month === activeYm)?.due ?? 0n;
    const prom = l.meta.promises.find(p => p.status === 'pending')?.date ?? '-';
    return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(l.meta.name)}</strong>${l.meta.mobile ? `<br><small>${esc(l.meta.mobile)}</small>` : ''}</td>
        <td>${esc(l.meta.guarantor || '-')}</td>
        <td class="pw-num">${esc(formatInr(l.actualPrincipal, false))}</td>
        <td class="pw-num">${esc(rateString(l.terms.rate))}%</td>
        <td class="pw-num">${esc(formatInr(pastDue, false))}</td>
        <td class="pw-num">${esc(formatInr(curDue, false))}</td>
        <td class="pw-num">${esc(formatInr(l.due, false))}</td>
        <td class="pw-num">${esc(formatInr(l.wallet, false))}</td>
        <td>${esc(prom)}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="pw-head">
      <div>
        <div class="pw-title">${esc(prefs.bizName)} — विस्तृत पोर्टफोलिओ अहवाल (${esc(activeYm)})</div>
        <div class="pw-sub">मालक: ${esc(prefs.ownerName)} · दिनांक: ${esc(todayIst())} · एकूण खाती: ${portfolio.loans.length}</div>
      </div>
    </div>
    <div class="pw-kpi">
      <span>रोख: <strong>${esc(formatInr(portfolio.cashBalance, false))}</strong></span>
      <span>बँक: <strong>${esc(formatInr(portfolio.bankBalance, false))}</strong></span>
      <span>भांडवल: <strong>${esc(formatInr(portfolio.capitalBalance, false))}</strong></span>
      <span>खर्च: <strong>${esc(formatInr(portfolio.expenseBalance, false))}</strong></span>
      <span>व्याज उत्पन्न: <strong>${esc(formatInr(portfolio.interestIncome, false))}</strong></span>
    </div>
    <table class="pw-tbl">
      <thead><tr><th>क्र.</th><th>ग्राहक</th><th>जामीनदार</th><th>मुद्दल</th><th>दर</th><th>मागील बाकी</th><th>चालू बाकी</th><th>एकूण बाकी</th><th>वॉलेट</th><th>पुढील वायदा</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="10">नोंदी नाहीत</td></tr>'}</tbody>
    </table>
  `;
}

export async function downloadDigitalReceiptPng(
  prefs: AppPreferences,
  loan: LoanSummary,
  qrSvgDataUrl: string
): Promise<void> {
  const w = 720;
  const h = qrSvgDataUrl ? 540 : 340;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, w, 76);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(prefs.bizName || 'VYAJ INFINITY X', 28, 42);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px sans-serif';
  ctx.fillText(`डिजिटल पावती · दिनांक: ${todayIst()}`, 28, 66);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(`ग्राहक: ${loan.meta.name}`, 28, 122);
  ctx.font = '18px sans-serif';
  ctx.fillText(`सध्याचे मुद्दल: ${formatInr(loan.actualPrincipal, false)}`, 28, 162);
  ctx.fillText(`बाकी व्याज (Due): ${formatInr(loan.due, false)}`, 28, 196);
  ctx.fillText(`अ‍ॅडव्हान्स वॉलेट: ${formatInr(loan.wallet, false)}`, 28, 230);
  if (prefs.upiId) {
    ctx.fillStyle = '#0369a1';
    ctx.fillText(`UPI ID: ${prefs.upiId}`, 28, 268);
  }

  if (qrSvgDataUrl) {
    await new Promise<void>(resolve => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 260, 290, 200, 200);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = qrSvgDataUrl;
    });
  }

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `receipt-${loan.meta.name.replace(/\s+/g, '_')}-${todayIst()}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
