import {type LoanSummary, type PortfolioView} from './engine.js';
import {todayIst} from './money.js';

export interface CustomerRiskResult {
  level: 'low' | 'medium' | 'high' | 'closed';
  label: string;
  color: string;
  score: number;
  reasons: string[];
}

/**
 * Computes customer credit risk (0-100) strictly from BigInt dues, repayment history,
 * and promise discipline. Deliberately excludes jobType/occupation to prevent bias.
 */
export function computeCustomerRisk(loan: LoanSummary, activeYm: string, todayIso = todayIst()): CustomerRiskResult {
  if (loan.meta.closed) {
    return {level: 'closed', label: 'बंद खाते', color: 'var(--muted)', score: 0, reasons: ['खाते बंद आहे']};
  }

  let score = 0;
  const reasons: string[] = [];
  const pastDueMonths = loan.duesByMonth.filter(d => d.month < activeYm && d.due > 0n);
  const pastDueTotal = pastDueMonths.reduce((s, d) => s + d.due, 0n);

  if (pastDueMonths.length >= 3) {
    score += 55;
    reasons.push(`${pastDueMonths.length} महिन्यांची मोठी थकबाकी`);
  } else if (pastDueMonths.length === 2) {
    score += 40;
    reasons.push('२ महिन्यांची थकबाकी');
  } else if (pastDueMonths.length === 1 || pastDueTotal > 0n) {
    score += 24;
    reasons.push('मागील थकबाकी बाकी आहे');
  }

  const curMonthDue = loan.duesByMonth.find(d => d.month === activeYm)?.due ?? 0n;
  if (curMonthDue > 0n) {
    score += 12;
    reasons.push('चालू महिन्याचे व्याज बाकी');
  }

  let expiredPromises = 0;
  let hasUpcoming = false;
  for (const p of loan.meta.promises) {
    if (p.status === 'done') continue;
    if (p.date < todayIso) expiredPromises += 1;
    else hasUpcoming = true;
  }
  if (loan.due > 0n && expiredPromises > 0) {
    const weight = hasUpcoming ? 1 : 2;
    score += Math.min(25, expiredPromises * 8 * weight);
    reasons.push(`${expiredPromises} वायदे वेळेवर पूर्ण झाले नाहीत`);
  }

  const paidEvents = loan.events.filter(e => e.kind === 'collect' && e.label.includes('जमा')).length;
  if (paidEvents >= 3 && pastDueTotal === 0n) {
    score = Math.max(0, score - 10);
    reasons.push('नियमित वसुली इतिहास');
  }

  score = Math.max(0, Math.min(100, score));
  if (score >= 60) return {level: 'high', label: 'जास्त जोखीम', color: 'var(--danger)', score, reasons};
  if (score >= 30) return {level: 'medium', label: 'मध्यम जोखीम', color: 'var(--warn)', score, reasons};
  return {
    level: 'low',
    label: 'सुरक्षित',
    color: 'var(--ok)',
    score,
    reasons: reasons.length ? reasons : ['वेळेवर परतफेड']
  };
}

export interface HealthPillar {
  label: string;
  score: number;
  max: number;
  detail: string;
}

export interface BusinessHealthResult {
  score: number;
  grade: string;
  color: string;
  pillars: HealthPillar[];
}

export function computeBusinessHealth(portfolio: PortfolioView, activeYm: string, todayIso = todayIst()): BusinessHealthResult {
  const activeLoans = portfolio.loans.filter(l => !l.meta.closed);
  const assessedLoans = activeLoans.filter(l => l.monthInterest > 0n);

  const onTimeCount = activeLoans.filter(l => l.duesByMonth.every(d => d.month >= activeYm || d.due === 0n)).length;
  const p1 = activeLoans.length > 0 ? Math.round((onTimeCount / activeLoans.length) * 20) : 20;

  let p2 = 20;
  if (portfolio.totalPrincipal > 0n) {
    const dueRatioPct = Number((portfolio.totalDue * 1000n) / portfolio.totalPrincipal) / 10;
    p2 = Math.max(0, Math.min(20, Math.round(20 - dueRatioPct)));
  }

  const targetReserve = portfolio.totalDue > 0n ? portfolio.totalDue : 100000n;
  let p3 = 20;
  if (portfolio.netLiquid <= 0n) p3 = 4;
  else if (portfolio.netLiquid < targetReserve) {
    p3 = Math.max(6, Math.min(20, Number((portfolio.netLiquid * 20n) / targetReserve)));
  }

  let pendingTotal = 0;
  let overduePromises = 0;
  for (const l of activeLoans) {
    for (const pr of l.meta.promises) {
      if (pr.status === 'pending') {
        pendingTotal += 1;
        if (pr.date < todayIso) overduePromises += 1;
      }
    }
  }
  const p4 = pendingTotal > 0 ? Math.max(0, Math.round(((pendingTotal - overduePromises) / pendingTotal) * 20)) : 20;

  const overdueUd = portfolio.udhaari.filter(u => u.status !== 'paid' && u.status !== 'converted' && u.promiseDate && u.promiseDate < todayIso).length;
  const activeUd = portfolio.udhaari.filter(u => u.status !== 'paid' && u.status !== 'converted').length;
  const p5 = activeUd > 0 ? Math.max(4, Math.round(((activeUd - overdueUd) / activeUd) * 20)) : (assessedLoans.length > 0 || activeLoans.length > 0 ? 20 : 18);

  const score = Math.max(0, Math.min(100, p1 + p2 + p3 + p4 + p5));
  const grade = score >= 85 ? 'उत्कृष्ट' : score >= 65 ? 'चांगले' : score >= 45 ? 'लक्ष आवश्यक' : 'जोखीम उच्च';
  const color = score >= 85 ? 'var(--ok)' : score >= 65 ? 'var(--accent)' : score >= 45 ? 'var(--warn)' : 'var(--danger)';

  return {
    score,
    grade,
    color,
    pillars: [
      {label: 'नियमित खाते प्रमाण', score: p1, max: 20, detail: `${onTimeCount}/${activeLoans.length || 0} खाती वेळेवर`},
      {label: 'थकबाकी नियंत्रण', score: p2, max: 20, detail: `${activeLoans.length} सक्रिय खाती`},
      {label: 'रोख/बँक तरलता', score: p3, max: 20, detail: portfolio.netLiquid > 0n ? 'सकारात्मक रोकड' : 'कमी रोकड'},
      {label: 'वायदा पाळणूक', score: p4, max: 20, detail: `${overduePromises} थकीत वायदे`},
      {label: 'उधारी संतुलन', score: p5, max: 20, detail: `${overdueUd} थकीत उधारी`}
    ]
  };
}
