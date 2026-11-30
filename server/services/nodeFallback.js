/**
 * nodeFallback — Node-side INSIGHT / FORECAST fallback.
 *
 * WHY THIS EXISTS (2026-11-30, live failure): the Python ml-service
 * (`orion-ml-service` on Render) crash-loops when an /analyse or
 * /predict endpoint runs — the process dies (segfault/OOM-style, exit
 * 139), Render restarts it, and the next /analyse call kills it again.
 * /health works, so the service looks alive, but INSIGHT and FORECAST
 * both 502. The root cause is still unknown (it needs the Render Logs,
 * which only Raj can see) — see docs/render-ml-service.md.
 *
 * WHAT THIS DOES: when the Python service fails for ANY reason
 * (502/503/401/token error/timeout/connection error), the INSIGHT and
 * FORECAST routes fall back to computing the SAME result in Node from
 * the Node backend's own MongoDB connection — the same Atlas database
 * the Python service reads. The successful path is untouched: when the
 * Python service answers, its numbers are used unchanged.
 *
 * FIDELITY RULES (do not break these):
 *   - Every number comes from the live MongoDB or the committed
 *     ml-service/models/metrics.json. Nothing is invented.
 *   - The response shapes mirror ml-service/app.py exactly (same field
 *     names, same insight sentences), so the frontend needs no changes.
 *   - The rule-based baseline is a faithful port of
 *     ml-service/features.py `baseline_predict` — same weights,
 *     thresholds and bands, which are formally adopted in
 *     docs/risk-formula.md. Change one, change both.
 *   - Every fallback response carries `source: 'node-fallback'` so the
 *     UI / report can say so honestly. The Python service carries no
 *     such field; its absence means "served by Python".
 *   - The fallback NEVER loads trained .pkl files (Node cannot). A
 *     prediction made here is always the rule-based baseline, and
 *     `modelUsed` says so honestly.
 */
const fs = require('fs');
const path = require('path');

const Project = require('../models/Project');
const Task = require('../models/Task');
const Employee = require('../models/Employee');
const Decision = require('../models/Decision');
const User = require('../models/User');
const Prediction = require('../models/Prediction');

const METRICS_PATH = path.join(__dirname, '..', '..', 'ml-service', 'models', 'metrics.json');
const SOURCE = 'node-fallback';

const REASON_LABELS = {
  resource: 'resource issues',
  scope: 'scope changes',
  availability: 'team availability',
  other: 'other causes',
};
const PRIORITY_LEVEL = { low: 0, medium: 1, high: 2 };
const OPEN_STATUSES = ['todo', 'in-progress', 'blocked'];

function pct(part, whole) {
  return whole ? Math.round((100.0 * part) / whole * 10) / 10 : 0.0;
}
function round1(n) {
  return n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10) / 10;
}
function avg(nums) {
  if (!nums.length) return null;
  return round1(nums.reduce((a, b) => a + b, 0) / nums.length);
}
function toDate(v) {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
function dayDiff(a, b) {
  // Whole days between two dates (Python timedelta.days).
  return Math.floor((a.getTime() - b.getTime()) / 86400000);
}
function todayDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
function isDelayed(p, today) {
  if (p.status === 'delayed') return true;
  const planned = toDate(p.plannedEndDate);
  const actual = toDate(p.actualEndDate);
  return planned && actual && actual > planned;
}
function delayDays(p, today) {
  const planned = toDate(p.plannedEndDate);
  if (!planned) return 0;
  const actual = toDate(p.actualEndDate);
  if (actual) return Math.max(0, dayDiff(actual, planned));
  if (p.status === 'delayed') return Math.max(0, dayDiff(today, planned));
  return 0;
}
function idStr(v) {
  return v === null || v === undefined ? '' : String(v);
}

async function loadAll() {
  const [projects, tasks, employees, decisions, users, predictions] = await Promise.all([
    Project.find({}).lean(),
    Task.find({}).lean(),
    Employee.find({}).lean(),
    Decision.find({}).lean(),
    User.find({}).lean(),
    Prediction.find({}).lean(),
  ]);
  return { projects, tasks, employees, decisions, users, predictions };
}

function dominantTeam(project, empTeam) {
  const teams = (project.team || []).map((m) => empTeam.get(idStr(m)) || 'Unassigned');
  if (!teams.length) return 'Unassigned';
  const counts = new Map();
  teams.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
  // pandas Series.mode() returns the most frequent value; ties resolve
  // to the first value in sorted order — replicate that.
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}

function onTimePct(frame, today) {
  if (!frame || !frame.length) return null;
  const finished = frame.filter((p) => ['completed', 'delayed'].includes(p.status));
  if (!finished.length) return null;
  const onTime = finished.filter((p) => !isDelayed(p, today));
  return round1((100.0 * onTime.length) / finished.length);
}

// ---------------------------------------------------------------------------
// INSIGHT (mirrors ml-service/app.py: delay_causes / performance / resources
// / project_analysis, including the exact insight-sentence formats)
// ---------------------------------------------------------------------------

async function delayCauses() {
  const { projects } = await loadAll();
  const today = todayDate();
  if (!projects.length) {
    return {
      source: SOURCE, totalProjects: 0, delayedProjects: 0, delayedWithKnownReason: 0,
      causes: [], insight: 'No projects in the database yet — seed the demo data first.',
    };
  }
  const delayed = projects.filter((p) => isDelayed(p, today));
  const known = delayed.filter((p) => p.delayReason);
  const counts = new Map();
  known.forEach((p) => counts.set(p.delayReason, (counts.get(p.delayReason) || 0) + 1));
  const causes = [...counts.entries()]
    .map(([reason, count]) => ({
      reason, label: REASON_LABELS[reason] || reason, count, percent: pct(count, known.length),
    }))
    .sort((a, b) => b.count - a.count);
  let insight;
  if (causes.length) {
    const top = causes[0];
    insight = `${top.percent}% of delays are ${top.label}, the largest single cause (${top.count} of ${known.length} delayed projects with a recorded reason).`;
  } else if (delayed.length) {
    insight = `${delayed.length} project(s) are delayed, but none has a delay reason recorded, so no cause split can be computed — record a delay reason on delayed projects.`;
  } else {
    insight = 'No project is delayed in the current data, so there is no delay-cause split to show.';
  }
  return {
    source: SOURCE, totalProjects: projects.length, delayedProjects: delayed.length,
    delayedWithKnownReason: known.length, causes, insight,
  };
}

async function performance() {
  const { projects, tasks, employees, users } = await loadAll();
  const today = todayDate();
  if (!projects.length) {
    return {
      source: SOURCE, totalProjects: 0, completedProjects: 0, delayedProjects: 0,
      onTimeProjects: 0, onTimePct: 0.0, avgDelayDays: null,
      avgScopeChangesDelayed: null, avgScopeChangesOnTime: null,
      byTeam: [], byManager: [],
      tasks: { total: 0, done: 0, completionPct: 0.0 },
      insight: 'No projects in the database yet — seed the demo data first.',
    };
  }
  const withDelay = projects.map((p) => ({ ...p, _delayed: isDelayed(p, today), _delayDays: delayDays(p, today) }));
  const finished = withDelay.filter((p) => ['completed', 'delayed', 'cancelled'].includes(p.status));
  const delayed = withDelay.filter((p) => p._delayed);
  const onTime = finished.filter((p) => !p._delayed);

  const empTeam = new Map(employees.map((e) => [idStr(e._id), e.team || 'Unassigned']));
  const managerName = new Map(users.map((u) => [idStr(u._id), u.name || 'Unknown']));
  withDelay.forEach((p) => {
    p._teamName = dominantTeam(p, empTeam);
    p._managerName = managerName.get(idStr(p.managerId)) || 'Unknown';
  });

  function groupSummary(frame, key) {
    const groups = new Map();
    frame.forEach((p) => {
      const k = p[key];
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p);
    });
    return [...groups.entries()]
      .map(([name, group]) => {
        const d = group.filter((p) => p._delayed);
        return {
          name: String(name), total: group.length,
          completed: group.filter((p) => p.status === 'completed').length,
          delayed: d.length, onTimePct: pct(group.length - d.length, group.length),
          avgDelayDays: d.length ? avg(d.map((p) => p._delayDays)) : null,
        };
      })
      .sort((a, b) => b.total - a.total);
  }

  const tasksDone = tasks.filter((t) => t.status === 'done').length;
  const avgDelay = delayed.length ? avg(delayed.map((p) => p._delayDays)) : null;
  const avgScopeDelayed = delayed.length ? avg(delayed.map((p) => p.scopeChanges || 0)) : null;
  const avgScopeOnTime = onTime.length ? avg(onTime.map((p) => p.scopeChanges || 0)) : null;
  const onTimePctValue = pct(onTime.length, finished.length);
  let insight;
  if (avgScopeDelayed !== null && avgScopeOnTime !== null) {
    insight = `${onTime.length} of ${finished.length} finished projects were on time (${onTimePctValue}%). Delayed projects averaged ${avgScopeDelayed} scope changes vs ${avgScopeOnTime} for on-time projects, and were on average ${avgDelay} days late.`;
  } else if (finished.length) {
    insight = `${onTime.length} of ${finished.length} finished projects were on time (${onTimePctValue}%).`;
  } else {
    insight = 'No finished project in the data yet, so on-time performance cannot be measured.';
  }
  return {
    source: SOURCE,
    totalProjects: projects.length,
    completedProjects: projects.filter((p) => p.status === 'completed').length,
    delayedProjects: delayed.length,
    onTimeProjects: onTime.length,
    onTimePct: onTimePctValue,
    avgDelayDays: avgDelay,
    avgScopeChangesDelayed: avgScopeDelayed,
    avgScopeChangesOnTime: avgScopeOnTime,
    byTeam: groupSummary(withDelay, '_teamName'),
    byManager: groupSummary(withDelay, '_managerName'),
    tasks: { total: tasks.length, done: tasksDone, completionPct: pct(tasksDone, tasks.length) },
    insight,
  };
}

async function resources() {
  const { employees, tasks } = await loadAll();
  if (!employees.length) {
    return {
      source: SOURCE, employees: [], byTeam: [], mostLoaded: null,
      insight: 'No employees in the database yet — seed the demo data first.',
    };
  }
  const rows = employees.map((emp) => {
    const mine = tasks.filter((t) => idStr(t.assignedTo) === idStr(emp._id));
    const openTasks = mine.filter((t) => OPEN_STATUSES.includes(t.status)).length;
    const done = mine.filter((t) => t.status === 'done');
    return {
      name: emp.name || 'Unknown',
      team: emp.team || 'Unassigned',
      title: emp.title || '',
      openTasks,
      doneTasks: done.length,
      totalTasks: mine.length,
      estimatedHours: done.reduce((s, t) => s + (t.estimatedHours || 0), 0),
      actualHours: done.reduce((s, t) => s + (t.actualHours || 0), 0),
      overloaded: openTasks >= 5, // Overloaded = 5 or more open tasks (documented threshold).
    };
  }).sort((a, b) => b.openTasks - a.openTasks);
  const byTeamMap = new Map();
  rows.forEach((r) => {
    if (!byTeamMap.has(r.team)) byTeamMap.set(r.team, []);
    byTeamMap.get(r.team).push(r);
  });
  const byTeam = [...byTeamMap.entries()]
    .map(([team, group]) => ({
      team: String(team), members: group.length,
      openTasks: group.reduce((s, r) => s + r.openTasks, 0),
      avgOpenPerMember: round1(group.reduce((s, r) => s + r.openTasks, 0) / group.length),
    }))
    .sort((a, b) => b.openTasks - a.openTasks);
  const most = rows[0] || null;
  const overloaded = rows.filter((r) => r.overloaded);
  let insight;
  if (most && most.openTasks) {
    insight = `${most.name} (${most.team}) carries the heaviest load with ${most.openTasks} open tasks. ${overloaded.length} employee(s) are overloaded (5+ open tasks).`;
  } else {
    insight = 'No open tasks are assigned in the current data, so nobody is overloaded.';
  }
  return {
    source: SOURCE, employees: rows, byTeam,
    mostLoaded: most ? { name: most.name, team: most.team, openTasks: most.openTasks } : null,
    insight,
  };
}

async function projectAnalysis(projectId) {
  const { projects, tasks, decisions } = await loadAll();
  const today = todayDate();
  const row = projects.find((p) => idStr(p._id) === String(projectId));
  if (!row) {
    const err = new Error('Project not found');
    err.status = 404;
    throw err;
  }
  const start = toDate(row.startDate);
  const planned = toDate(row.plannedEndDate);
  let elapsedPct = null;
  if (start && planned && planned > start) {
    elapsedPct = round1(Math.max(0, Math.min(100, (100.0 * dayDiff(today, start)) / dayDiff(planned, start))));
  }
  const mine = tasks.filter((t) => idStr(t.projectId) === String(projectId));
  const doneTasks = mine.filter((t) => t.status === 'done').length;
  const blocked = mine.filter((t) => t.status === 'blocked').length;
  const mineDecisions = decisions.filter((d) => idStr(d.projectId) === String(projectId));
  const byOutcome = {};
  mineDecisions.forEach((d) => { byOutcome[d.outcome] = (byOutcome[d.outcome] || 0) + 1; });
  const progress = Number(row.progress || 0);
  const dDays = delayDays(row, today);
  let insight;
  if (elapsedPct !== null) {
    const behind = progress < elapsedPct ? 'behind schedule' : 'on track';
    insight = `${row.name} is ${Math.round(progress)}% complete with ${elapsedPct}% of its planned time elapsed — ${behind}. It has ${doneTasks} of ${mine.length} tasks done, ${blocked} blocked, ${row.scopeChanges || 0} scope change(s), and is ${dDays} day(s) late.`;
  } else {
    insight = `${row.name} is ${Math.round(progress)}% complete with ${doneTasks} of ${mine.length} tasks done.`;
  }
  return {
    source: SOURCE,
    project: {
      id: idStr(row._id), name: row.name, status: row.status, progress,
      scopeChanges: row.scopeChanges || 0,
      delayReason: row.delayReason || null,
      startDate: start ? start.toISOString() : null,
      plannedEndDate: planned ? planned.toISOString() : null,
      actualEndDate: toDate(row.actualEndDate) ? toDate(row.actualEndDate).toISOString() : null,
    },
    delayDays: dDays,
    elapsedPct,
    tasks: { total: mine.length, done: doneTasks, blocked, completionPct: pct(doneTasks, mine.length) },
    decisions: { total: mineDecisions.length, byOutcome },
    insight,
  };
}

// ---------------------------------------------------------------------------
// FORECAST — rule-based baseline, faithful port of ml-service/features.py
// (extract_features + baseline_predict). Same features, same weights,
// same clamp (5–95), same bands (high >= 60 / medium >= 35).
// ---------------------------------------------------------------------------

function extractFeatures(project, all, today, overrides = {}) {
  const { projects, tasks, employees, decisions } = all;
  const row = { ...project };
  const teamSizeDelta = Number(overrides.teamSizeDelta || 0);
  const deadlineDelta = Number(overrides.deadlineDaysDelta || 0);
  const scopeDelta = Number(overrides.scopeChangesDelta || 0);
  if (toDate(row.plannedEndDate) && deadlineDelta) {
    row.plannedEndDate = new Date(toDate(row.plannedEndDate).getTime() + deadlineDelta * 86400000);
  }
  const teamSize = overrides.teamSize !== null && overrides.teamSize !== undefined
    ? Number(overrides.teamSize)
    : (row.team || []).length + teamSizeDelta;
  const scopeChanges = (row.scopeChanges || 0) + scopeDelta;

  const start = toDate(row.startDate);
  const planned = toDate(row.plannedEndDate);
  let plannedDays = null;
  let elapsedPct = null;
  if (start && planned && planned > start) {
    plannedDays = dayDiff(planned, start);
    elapsedPct = round1(Math.max(0, Math.min(100, (100.0 * dayDiff(today, start)) / plannedDays)));
  }
  if (!plannedDays || plannedDays <= 0) {
    plannedDays = 30;
    elapsedPct = Number(row.progress || 0);
  }

  const mineTasks = tasks.filter((t) => idStr(t.projectId) === idStr(row._id));
  const taskCount = mineTasks.length;
  const doneTasks = mineTasks.filter((t) => t.status === 'done').length;
  const blocked = mineTasks.filter((t) => t.status === 'blocked').length;
  const openTasks = mineTasks.filter((t) => OPEN_STATUSES.includes(t.status)).length;

  const empTeam = new Map(employees.map((e) => [idStr(e._id), e.team || 'Unassigned']));
  const teamName = dominantTeam(row, empTeam);

  const others = projects.filter((p) => idStr(p._id) !== idStr(row._id));
  const mgrHist = others.filter((p) => idStr(p.managerId) === idStr(row.managerId));
  const teamHist = others.filter((p) => dominantTeam(p, empTeam) === teamName);
  const managerOnTime = onTimePct(mgrHist, today);
  const teamOnTime = onTimePct(teamHist, today);

  const mineDecisions = decisions.filter((d) => idStr(d.projectId) === idStr(row._id));
  const pendingDecisions = mineDecisions.filter((d) => d.outcome === 'pending').length;

  const progress = Number(row.progress || 0);
  const behind = round1(Math.max(0, elapsedPct - progress));
  const avgOpen = teamSize ? round1(openTasks / teamSize) : Number(openTasks);

  const features = {
    plannedDurationDays: plannedDays,
    teamSize: Math.max(1, teamSize),
    taskCount,
    managerOnTimePct: managerOnTime !== null ? managerOnTime : 50.0,
    teamOnTimePct: teamOnTime !== null ? teamOnTime : 50.0,
    avgOpenTasksPerMember: avgOpen,
    scopeChanges: Math.max(0, scopeChanges),
    priorityLevel: PRIORITY_LEVEL[String(row.priority || 'medium')] ?? 1,
    progressPct: progress,
    elapsedPct: Number(elapsedPct),
    behindPct: behind,
    blockedTasks: blocked,
    doneTasksPct: taskCount ? round1((100.0 * doneTasks) / taskCount) : 0.0,
    decisionsCount: mineDecisions.length,
    pendingDecisions,
  };
  const context = {
    project: {
      id: idStr(row._id), name: row.name, status: row.status, priority: row.priority,
      teamName, delayReason: row.delayReason || null,
    },
    plannedDays,
    taskCount, doneTasks, openTasks, blockedTasks: blocked,
    delayDaysSoFar: delayDays(row, today),
    managerOnTimePct: managerOnTime,
    teamOnTimePct: teamOnTime,
    overridesApplied: { teamSizeDelta, deadlineDaysDelta: deadlineDelta, scopeChangesDelta: scopeDelta },
  };
  return { features, context };
}

function baselinePredict(features) {
  let risk = 0.0;
  const factors = [];
  const behind = features.behindPct;
  if (behind > 0) {
    const add = Math.min(40.0, behind * 0.8);
    risk += add;
    factors.push(`Behind schedule: ${Math.round(features.elapsedPct)}% of planned time elapsed but only ${Math.round(features.progressPct)}% complete (+${Math.round(add)} risk)`);
  }
  const avgOpen = features.avgOpenTasksPerMember;
  if (avgOpen >= 5) {
    risk += 20;
    factors.push(`Overloaded team: ${avgOpen.toFixed(1)} open tasks per team member (+20 risk)`);
  } else if (avgOpen >= 3) {
    risk += 10;
    factors.push(`Heavy load: ${avgOpen.toFixed(1)} open tasks per team member (+10 risk)`);
  }
  if (features.scopeChanges >= 5) {
    risk += 15;
    factors.push(`Many scope changes: ${features.scopeChanges} so far (+15 risk)`);
  } else if (features.scopeChanges >= 3) {
    risk += 8;
    factors.push(`Scope changes: ${features.scopeChanges} so far (+8 risk)`);
  }
  if (features.priorityLevel === 2) {
    risk += 10;
    factors.push('High priority project (+10 risk)');
  }
  if (features.managerOnTimePct < 50) {
    risk += 10;
    factors.push(`Manager's past projects were on time only ${Math.round(features.managerOnTimePct)}% of the time (+10 risk)`);
  }
  if (features.teamOnTimePct < 50) {
    risk += 5;
    factors.push(`Team's past projects were on time only ${Math.round(features.teamOnTimePct)}% of the time (+5 risk)`);
  }
  if (features.blockedTasks > 0) {
    risk += 5;
    factors.push(`${features.blockedTasks} blocked task(s) (+5 risk)`);
  }
  if (features.pendingDecisions > 0) {
    risk += 3;
    factors.push(`${features.pendingDecisions} decision(s) still waiting for an outcome (+3 risk)`);
  }
  if (!factors.length) {
    factors.push('No strong risk signals in the current data — project looks on track.');
  }
  risk = Math.max(5.0, Math.min(95.0, risk));
  const success = round1(100.0 - risk);
  const planned = features.plannedDurationDays;
  const predictedDays = Math.round(planned * (1 + risk / 150.0));
  return {
    successProbability: success,
    riskLevel: risk >= 60 ? 'high' : risk >= 35 ? 'medium' : 'low',
    riskScore: round1(risk),
    predictedDays,
    predictedDelayDays: Math.max(0, predictedDays - planned),
    modelUsed: 'rule-based-baseline',
    topFactors: factors,
  };
}

async function predictProject(projectId, overrides = {}) {
  const all = await loadAll();
  const today = todayDate();
  const project = all.projects.find((p) => idStr(p._id) === String(projectId));
  if (!project) {
    const err = new Error('Project not found');
    err.status = 404;
    throw err;
  }
  const { features, context } = extractFeatures(project, all, today, overrides);
  const baseline = baselinePredict(features);
  return {
    ...baseline,
    features,
    context,
    baseline: {
      successProbability: baseline.successProbability,
      riskLevel: baseline.riskLevel,
      predictedDays: baseline.predictedDays,
      predictedDelayDays: baseline.predictedDelayDays,
    },
    source: SOURCE,
  };
}

// ---------------------------------------------------------------------------
// FORECAST — models / accuracy from the committed metrics.json + live data.
// `trained` here means "a metrics.json from train.py exists in the repo";
// Node cannot verify the .pkl files, which live on the ml-service disk.
// ---------------------------------------------------------------------------

function readMetrics() {
  try {
    return JSON.parse(fs.readFileSync(METRICS_PATH, 'utf8'));
  } catch (_) {
    return null;
  }
}

function forecastModels() {
  const metrics = readMetrics();
  if (!metrics) {
    return {
      source: SOURCE,
      trained: false, bestModel: null, bestAccuracy: null, bestF1: null, bestPRAuc: null,
      split: null, models: {}, confusionMatrix: null, daysRegressorMAE: null,
      featureSignalStrengths: {}, featureSignalType: null, trainedAt: null,
      note: 'No trained model found — run `python train.py` in ml-service. Predictions currently use the rule-based baseline.',
    };
  }
  return {
    source: SOURCE,
    trained: Boolean(metrics.bestModel),
    bestModel: metrics.bestModel ?? null,
    bestAccuracy: metrics.bestAccuracy ?? null,
    bestF1: metrics.bestF1 ?? null,
    bestPRAuc: metrics.bestPRAuc ?? null,
    split: metrics.split ?? null,
    models: metrics.models || {},
    confusionMatrix: metrics.confusionMatrix ?? null,
    daysRegressorMAE: metrics.daysRegressorMAE ?? null,
    featureSignalStrengths: metrics.featureSignalStrengths || metrics.featureImportances || {},
    featureSignalType: metrics.featureSignalType ?? null,
    trainedAt: metrics.trainedAt ?? null,
    note: metrics.note ?? null,
  };
}

async function forecastAccuracy() {
  const metrics = readMetrics() || {};
  const { predictions } = await loadAll();
  let total = 0;
  let withActual = 0;
  let correct = 0;
  if (predictions && predictions.length) {
    total = predictions.length;
    const done = predictions.filter((p) => p.actualOutcome);
    withActual = done.length;
    done.forEach((p) => {
      if ((Number(p.successProbability || 0) < 50) === (String(p.actualOutcome) === 'delayed')) correct += 1;
    });
  }
  return {
    source: SOURCE,
    training: {
      bestModel: metrics.bestModel ?? null,
      bestAccuracy: metrics.bestAccuracy ?? null,
      bestF1: metrics.bestF1 ?? null,
      bestPRAuc: metrics.bestPRAuc ?? null,
      split: metrics.split ?? null,
      models: metrics.models || {},
      confusionMatrix: metrics.confusionMatrix ?? null,
      daysRegressorMAE: metrics.daysRegressorMAE ?? null,
      trainSize: metrics.trainSize ?? null,
      testSize: metrics.testSize ?? null,
      trainedAt: metrics.trainedAt ?? null,
    },
    live: {
      predictionsSaved: total,
      withActualOutcome: withActual,
      correct,
      liveAccuracy: withActual ? round1((100.0 * correct) / withActual) : null,
    },
  };
}

module.exports = {
  SOURCE,
  delayCauses, performance, resources, projectAnalysis,
  extractFeatures, baselinePredict, predictProject,
  forecastModels, forecastAccuracy, readMetrics,
};
