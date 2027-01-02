export const STATIONS = [
  { code: 'chopping', name: '剁台', type: 'critical' },
  { code: 'chicken_cooking', name: '煮雞', type: 'critical' },
  { code: 'prep_sauce', name: '備料／醬料', type: 'critical' },
  { code: 'rice', name: '飯台', type: 'general' },
  { code: 'noodles', name: '麵台', type: 'general' },
  { code: 'drinks', name: '飲料台', type: 'general' },
  { code: 'cashier_pickup', name: '收銀／取餐', type: 'general' },
  { code: 'inventory', name: '倉庫盤點叫貨', type: 'general' },
];

export const LEVELS = [
  { code: 'not_exposed', name: '未接觸' },
  { code: 'l0', name: 'L0 學習中' },
  { code: 'l1', name: 'L1 獨立作業' },
  { code: 'l2', name: 'L2 備援教學' },
];

export function stationPoints(stationType, level) {
  if (level !== 'l1' && level !== 'l2') return 0;
  if (stationType === 'critical') return level === 'l1' ? 3 : 6;
  return level === 'l1' ? 2 : 4;
}

export function summarizeLevels(levelsByStation) {
  let criticalPoints = 0;
  let generalPoints = 0;
  let criticalCovered = 0;
  let generalCovered = 0;
  let independentStations = 0;
  let teachingStations = 0;

  for (const station of STATIONS) {
    const level = levelsByStation?.[station.code] ?? 'not_exposed';
    const points = stationPoints(station.type, level);
    const covered = level === 'l1' || level === 'l2';
    if (station.type === 'critical') {
      criticalPoints += points;
      if (covered) criticalCovered += 1;
    } else {
      generalPoints += points;
      if (covered) generalCovered += 1;
    }
    if (covered) independentStations += 1;
    if (level === 'l2') teachingStations += 1;
  }

  const totalPoints = criticalPoints + generalPoints;
  const criticalAllowance = Math.min(criticalPoints * 300, criticalCovered * 1000, 3000);
  const generalAllowance = Math.min(generalPoints * 300, generalCovered * 500, 2500);
  const skillAllowance = criticalAllowance + generalAllowance;

  let stage = '學習員';
  if (totalPoints >= 25 && criticalCovered >= 2) stage = '儲備幹部';
  else if (totalPoints >= 12) stage = '多站骨幹';
  else if (totalPoints >= 6) stage = '正式站員';

  return {
    criticalPoints,
    generalPoints,
    totalPoints,
    criticalCovered,
    generalCovered,
    independentStations,
    teachingStations,
    criticalAllowance,
    generalAllowance,
    skillAllowance,
    formulaSalary: 31000 + skillAllowance,
    stage,
  };
}

export function nextStationSuggestions(levelsByStation) {
  const current = summarizeLevels(levelsByStation);
  const suggestions = [];

  for (const station of STATIONS) {
    const level = levelsByStation?.[station.code] ?? 'not_exposed';
    if (level === 'l2') continue;
    const nextLevel = level === 'l1' ? 'l2' : 'l1';
    const next = summarizeLevels({ ...levelsByStation, [station.code]: nextLevel });
    suggestions.push({
      stationCode: station.code,
      stationName: station.name,
      fromLevel: level,
      toLevel: nextLevel,
      pointsGain: next.totalPoints - current.totalPoints,
      allowanceGain: next.skillAllowance - current.skillAllowance,
    });
  }

  return suggestions.sort((a, b) =>
    b.allowanceGain - a.allowanceGain ||
    b.pointsGain - a.pointsGain ||
    a.stationName.localeCompare(b.stationName, 'zh-Hant')
  );
}

export function bonusPool(chickenCount, coefficient = 1) {
  const chickens = Number(chickenCount) || 0;
  if (chickens <= 720) return 0;
  return Math.round((5000 + (chickens - 721) * 50) * coefficient);
}

export function coefficientForScore(score, majorFoodSafetyIncident = false) {
  if (majorFoodSafetyIncident) return 0;
  const value = Number(score) || 0;
  if (value >= 90) return 1;
  if (value >= 80) return 0.8;
  if (value >= 70) return 0.5;
  return 0;
}

function allocateByLargestRemainder(totalAmount, shares) {
  const exact = shares.map((share) => totalAmount * share);
  const amounts = exact.map((value) => Math.floor(value));
  const targetTotal = Math.round(exact.reduce((sum, value) => sum + value, 0));
  let remainder = targetTotal - amounts.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (let i = 0; remainder > 0 && order.length; i = (i + 1) % order.length) {
    amounts[order[i].index] += 1;
    remainder -= 1;
  }
  return amounts;
}

export function calculateEmployeeBonus({ pool, participants, redistributeAttendance = true }) {
  const employeePool = Math.round((Number(pool) || 0) * 0.8);
  const managementPool = (Number(pool) || 0) - employeePool;
  const eligible = (participants ?? []).filter((person) => person.eligible !== false);
  const totalPoints = eligible.reduce((sum, person) => sum + (Number(person.points) || 0), 0);

  if (!eligible.length || employeePool <= 0) {
    return { employeePool, managementPool, totalPoints, rows: [] };
  }

  let shares;
  if (redistributeAttendance) {
    const equalWeights = eligible.map((person) => Math.max(0, Math.min(1, Number(person.attendanceRatio ?? 1))));
    const pointWeights = eligible.map((person, index) =>
      (Number(person.points) || 0) * equalWeights[index]
    );
    const equalTotal = equalWeights.reduce((sum, value) => sum + value, 0);
    const pointTotal = pointWeights.reduce((sum, value) => sum + value, 0);
    shares = eligible.map((person, index) => {
      const equalShare = equalTotal > 0 ? equalWeights[index] / equalTotal : 1 / eligible.length;
      const pointShare = pointTotal > 0 ? pointWeights[index] / pointTotal : equalShare;
      return 0.5 * equalShare + 0.5 * pointShare;
    });
  } else {
    shares = eligible.map((person) => {
      const attendance = Math.max(0, Math.min(1, Number(person.attendanceRatio ?? 1)));
      const pointShare = totalPoints > 0
        ? (Number(person.points) || 0) / totalPoints
        : 1 / eligible.length;
      return attendance * (0.5 / eligible.length + 0.5 * pointShare);
    });
  }

  const amounts = allocateByLargestRemainder(employeePool, shares);
  return {
    employeePool,
    managementPool,
    totalPoints,
    rows: eligible.map((person, index) => ({
      ...person,
      share: shares[index],
      amount: amounts[index],
    })),
  };
}

export function calculateManagementBonus({ pool, dutyDays }) {
  const managementPool = (Number(pool) || 0) - Math.round((Number(pool) || 0) * 0.8);
  const rows = (dutyDays ?? []).filter((person) => Number(person.days) > 0);
  const totalDays = rows.reduce((sum, person) => sum + Number(person.days), 0);
  if (!rows.length || totalDays <= 0 || managementPool <= 0) {
    return { managementPool, totalDays, rows: [] };
  }
  const shares = rows.map((person) => Number(person.days) / totalDays);
  const amounts = allocateByLargestRemainder(managementPool, shares);
  return {
    managementPool,
    totalDays,
    rows: rows.map((person, index) => ({ ...person, share: shares[index], amount: amounts[index] })),
  };
}

// ---------- 打卡距離（與 SQL haversine_meters 一致） ----------
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (Number(deg) * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

// ---------- 計薪 ----------
// 參數預設值與 system_settings 一致；正式計算以資料庫設定為準，
// 前端試算可傳入 settings 覆寫，不要在其他地方再寫死倍率。
export const PAYROLL_DEFAULTS = {
  baseSalary: 31000,
  dutyManagerAllowance: 2500,
  seniorityPerYear: 400,
  seniorityCap: 2000,
  overtimeWeekdayFirstRate: 1.34,
  overtimeWeekdayAfterRate: 1.67,
  overtimeRestFirstRate: 1.34,
  overtimeRestAfterRate: 1.67,
};

export function seniorityAllowance(hireDate, asOf = new Date(), settings = {}) {
  if (!hireDate) return 0;
  const perYear = settings.seniorityPerYear ?? PAYROLL_DEFAULTS.seniorityPerYear;
  const cap = settings.seniorityCap ?? PAYROLL_DEFAULTS.seniorityCap;
  const hire = new Date(`${hireDate}T00:00:00`);
  const end = asOf instanceof Date ? asOf : new Date(asOf);
  let years = end.getFullYear() - hire.getFullYear();
  const anniversary = new Date(hire);
  anniversary.setFullYear(hire.getFullYear() + years);
  if (anniversary > end) years -= 1;
  if (years < 1) return 0;
  return Math.min(years * perYear, cap);
}

// 加班費：時薪基礎 = 月薪 / 30 / 8；平日與休息日各前 2 小時、之後分段倍率。
export function overtimePay({ monthlyWage, weekdayOtHours = 0, restHours = 0, settings = {} }) {
  const hourly = (Number(monthlyWage) || 0) / 30 / 8;
  const weekday = Math.max(0, Number(weekdayOtHours) || 0);
  const rest = Math.max(0, Number(restHours) || 0);
  const rate = (key) => settings[key] ?? PAYROLL_DEFAULTS[key];
  const weighted =
    Math.min(weekday, 2) * rate('overtimeWeekdayFirstRate') +
    Math.max(weekday - 2, 0) * rate('overtimeWeekdayAfterRate') +
    Math.min(rest, 2) * rate('overtimeRestFirstRate') +
    Math.max(rest - 2, 0) * rate('overtimeRestAfterRate');
  return Math.round(hourly * weighted);
}

export function partTimePay({ hours, hourlyWage }) {
  return Math.round(Math.max(0, Number(hours) || 0) * (Number(hourlyWage) || 0));
}

// ---------- 小時請假扣薪（與 migration 021 generate_payroll 一致） ----------
// 直接扣薪全數計入；中午休息回補已確認完成不扣，未確認月底轉扣薪。
// 事假/其他全額、病假半薪；時薪 = 月薪（基本+技能+年資）/ 30 / 8。
// leaves: [{ leaveType, hours, compensation: 'makeup'|'deduct', makeupDone }]
export function leaveDeduction({ monthlyWage = 0, leaves = [] } = {}) {
  let hours = 0;
  let weightedHours = 0;
  for (const leave of leaves ?? []) {
    const deducts = leave.compensation === 'deduct'
      || (leave.compensation === 'makeup' && !leave.makeupDone);
    if (!deducts) continue;
    const leaveHours = Math.max(0, Number(leave.hours) || 0);
    hours += leaveHours;
    weightedHours += leaveHours * (leave.leaveType === 'sick' ? 0.5 : 1);
  }
  const hourly = (Number(monthlyWage) || 0) / 30 / 8;
  return {
    hours: Math.round(hours * 100) / 100,
    weightedHours: Math.round(weightedHours * 100) / 100,
    amount: Math.round(weightedHours * hourly),
  };
}

// PT 每日計薪工時：打卡最早-最晚跨距，當日跨距 > 5 小時才扣午休分鐘。
export function partTimeDailyHours(spanHours, lunchBreakMinutes = 0) {
  const span = Math.max(0, Number(spanHours) || 0);
  if (span <= 5) return span;
  return Math.max(span - Math.max(0, Number(lunchBreakMinutes) || 0) / 60, 0);
}

// PT 月結算：dailySpanHours 為當月每日跨距陣列。
export function partTimeMonthSummary({ dailySpanHours = [], hourlyWage = 0, lunchBreakMinutes = 0 } = {}) {
  const days = (dailySpanHours ?? []).filter((span) => Number(span) > 0);
  const totalHours = days.reduce(
    (sum, span) => sum + partTimeDailyHours(span, lunchBreakMinutes), 0);
  return {
    workDays: days.length,
    totalHours: Math.round(totalHours * 100) / 100,
    hourlyWage: Number(hourlyWage) || 0,
    totalPay: partTimePay({ hours: totalHours, hourlyWage }),
  };
}

// 單人月薪組成試算（與 generate_payroll RPC 相同口徑）。
export function calculatePayroll({
  employmentType = 'full_time',
  baseSalary,
  skillAllowance = 0,
  hireDate = null,
  asOf = new Date(),
  dutyAllowance = 0,
  weekdayOtHours = 0,
  restHours = 0,
  partTimeHours = 0,
  hourlyWage = 0,
  bonusAmount = 0,
  laborInsurance = 0,
  healthInsurance = 0,
  pensionDeduction = 0,
  otherAdd = 0,
  otherDeduct = 0,
  leaveDeductionHours = 0,
  leaveDeductionAmount = 0,
  settings = {},
}) {
  const isFullTime = employmentType === 'full_time';
  const base = isFullTime
    ? Number(baseSalary ?? settings.baseSalary ?? PAYROLL_DEFAULTS.baseSalary) || 0
    : 0;
  const skill = isFullTime ? Number(skillAllowance) || 0 : 0;
  const seniority = isFullTime ? seniorityAllowance(hireDate, asOf, settings) : 0;
  const duty = Number(dutyAllowance) || 0;
  const overtime = isFullTime
    ? overtimePay({ monthlyWage: base + skill + seniority, weekdayOtHours, restHours, settings })
    : 0;
  const partTime = isFullTime ? 0 : partTimePay({ hours: partTimeHours, hourlyWage });
  const bonus = Number(bonusAmount) || 0;
  const grossPay = base + skill + seniority + duty + overtime + partTime + bonus + (Number(otherAdd) || 0);
  const leaveDeduction = isFullTime ? Number(leaveDeductionAmount) || 0 : 0;
  const netPay =
    grossPay -
    leaveDeduction -
    (Number(laborInsurance) || 0) -
    (Number(healthInsurance) || 0) -
    (Number(pensionDeduction) || 0) -
    (Number(otherDeduct) || 0);
  return {
    baseSalary: base,
    skillAllowance: skill,
    seniorityAllowance: seniority,
    dutyAllowance: duty,
    overtimeHours: Math.round(((Number(weekdayOtHours) || 0) + (Number(restHours) || 0)) * 100) / 100,
    overtimePay: overtime,
    partTimeHours: isFullTime ? 0 : Number(partTimeHours) || 0,
    partTimePay: partTime,
    bonusAmount: bonus,
    leaveDeductionHours: isFullTime ? Number(leaveDeductionHours) || 0 : 0,
    leaveDeductionAmount: leaveDeduction,
    grossPay,
    netPay,
  };
}

// ---------- 月目標達成率（每日雞量，與 migration 004 get_monthly_goal 一致） ----------
// 達標目標預設 740；獎金啟動線 721（門檻 720 + 1）；進階 815、挑戰 840。
// 預估獎金池沿用 bonusPool 公式（未乘品質係數，月底鎖定結算才乘）。
export const MONTHLY_GOAL_DEFAULTS = {
  target: 740,
  triggerLine: 721,
  advanced: 815,
  challenge: 840,
};

export function monthlyGoalProgress({ total = 0, target, triggerLine } = {}) {
  const goalTarget = Number(target) > 0 ? Number(target) : MONTHLY_GOAL_DEFAULTS.target;
  const trigger = Number(triggerLine) > 0 ? Number(triggerLine) : MONTHLY_GOAL_DEFAULTS.triggerLine;
  const current = Math.max(0, Number(total) || 0);
  const milestones = [
    { label: '獎金啟動', value: trigger },
    { label: '達標', value: goalTarget },
    { label: '進階', value: MONTHLY_GOAL_DEFAULTS.advanced },
    { label: '挑戰', value: MONTHLY_GOAL_DEFAULTS.challenge },
  ].map((milestone) => ({ ...milestone, reached: current >= milestone.value }));
  return {
    total: current,
    target: goalTarget,
    triggerLine: trigger,
    achievementRate: Math.round((current * 1000) / goalTarget) / 10,
    progressPercent: Math.min(100, Math.round((current * 1000) / goalTarget) / 10),
    remainingToTrigger: Math.max(trigger - current, 0),
    remainingToTarget: Math.max(goalTarget - current, 0),
    estimatedPool: bonusPool(current, 1),
    milestones,
  };
}

// 開店/閉店檢查表進度：完成與略過都算已處理；next 為依序下一個未完成項。
export function checklistProgress(items = []) {
  const list = items ?? [];
  const done = list.filter((item) => item.status === 'done').length;
  const skipped = list.filter((item) => item.status === 'skipped').length;
  const pendingItems = list.filter((item) => item.status !== 'done' && item.status !== 'skipped');
  return {
    total: list.length,
    done,
    skipped,
    pending: pendingItems.length,
    handled: done + skipped,
    percent: list.length ? Math.round(((done + skipped) * 100) / list.length) : 0,
    next: pendingItems[0] ?? null,
  };
}

// ---------- 歸屬感與價值感（migration 023） ----------
// 階段進度：距下一階段差幾分；儲備幹部另需至少兩個關鍵站 L1。
export function stageProgress(levelsByStation) {
  const summary = summarizeLevels(levelsByStation);
  const { totalPoints, criticalCovered, stage } = summary;
  let nextStage = null;
  let pointsToNext = 0;
  if (stage === '學習員') {
    nextStage = '正式站員';
    pointsToNext = 6 - totalPoints;
  } else if (stage === '正式站員') {
    nextStage = '多站骨幹';
    pointsToNext = 12 - totalPoints;
  } else if (stage === '多站骨幹') {
    nextStage = '儲備幹部';
    pointsToNext = Math.max(25 - totalPoints, 0);
  }
  return {
    stage,
    totalPoints,
    criticalCovered,
    criticalNeeded: Math.max(2 - criticalCovered, 0),
    nextStage,
    pointsToNext,
    isTopStage: nextStage === null,
  };
}

// 到職天數：hireDate / today 為 YYYY-MM-DD；未填或格式錯誤回 null。
export function tenureDays(hireDate, today) {
  if (!hireDate || !today) return null;
  const start = Date.parse(`${hireDate}T00:00:00Z`);
  const end = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(Math.round((end - start) / 86400000), 0);
}

// 團隊站位覆蓋彙總：每站 L1+ 人數；少於 2 人標示為團隊待補備援（不點名個人）。
export function coverageSummary(coverageRows = []) {
  const byCode = new Map((coverageRows ?? []).map((row) => [row.station_code, row]));
  const stations = STATIONS.map((station) => {
    const row = byCode.get(station.code) ?? {};
    const coveredCount = Math.max(0, Number(row.covered_count) || 0);
    const teachingCount = Math.max(0, Number(row.teaching_count) || 0);
    return {
      stationCode: station.code,
      stationName: station.name,
      stationType: station.type,
      coveredCount,
      teachingCount,
      needsBackup: coveredCount < 2,
    };
  });
  return {
    stations,
    coveredStations: stations.filter((item) => item.coveredCount >= 2).length,
    backupGaps: stations.filter((item) => item.needsBackup).map((item) => item.stationName),
  };
}

// 自評審核主管調整：比較員工自評與主管核定階級，只回有差異的站位。
export function levelShortName(code) {
  return { not_exposed: '未接觸', l0: 'L0', l1: 'L1', l2: 'L2' }[code] ?? code;
}

export function assessmentAdjustments(selfLevels, adjustedLevels) {
  return STATIONS.flatMap((station) => {
    const fromLevel = selfLevels?.[station.code] ?? 'not_exposed';
    const toLevel = adjustedLevels?.[station.code] ?? fromLevel;
    return toLevel === fromLevel ? [] : [{
      stationCode: station.code,
      stationName: station.name,
      fromLevel,
      toLevel,
    }];
  });
}

export function adjustmentSummaryText(adjustments) {
  if (!adjustments?.length) return '';
  return `主管調整：${adjustments.map((item) =>
    `${item.stationName} 自評${levelShortName(item.fromLevel)}→核定${levelShortName(item.toLevel)}`
  ).join('；')}`;
}
