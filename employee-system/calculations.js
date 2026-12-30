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
  if (totalPoints >= 18 && criticalCovered >= 2) stage = '儲備幹部';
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
