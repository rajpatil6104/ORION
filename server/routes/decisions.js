const express = require('express');
const Decision = require('../models/Decision');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// All decision routes need a login; writes need admin or manager.
// Phase 3 (CONTINUUM): keyword search, similar past cases (normal
// retrieval — category + delay reason + keyword overlap, NOT GraphRAG),
// and the outcome flow on project closure live here.
router.use(protect);

const populateDecision = (query) =>
  query
    .populate('decidedBy', 'name')
    .populate('approvedBy', 'name')
    .populate('projectId', 'name status delayReason');

// Shared filter builder for list + search: project / category / outcome /
// author (decidedBy user id) / date range (decision `date`).
function buildFilter(req) {
  const filter = {};
  if (req.query.projectId) filter.projectId = req.query.projectId;
  if (req.query.category) filter.category = req.query.category;
  if (req.query.outcome) filter.outcome = req.query.outcome;
  if (req.query.author && /^[a-f0-9]{24}$/i.test(req.query.author)) {
    filter.decidedBy = req.query.author;
  }
  if (req.query.dateFrom || req.query.dateTo) {
    filter.date = {};
    if (req.query.dateFrom) filter.date.$gte = new Date(req.query.dateFrom);
    if (req.query.dateTo) {
      // Inclusive of the whole "to" day.
      const to = new Date(req.query.dateTo);
      to.setHours(23, 59, 59, 999);
      filter.date.$lte = to;
    }
    if (Object.values(filter.date).some((v) => Number.isNaN(v.getTime()))) delete filter.date;
  }
  return filter;
}

// Citation shape for a past decision — the stable, linkable identity
// Studio and the search UI render as a "Sources" entry (PDF 04 §8:
// retrieval results must carry record ids, not just titles).
function toCitation(d) {
  return {
    id: String(d._id),
    title: d.title,
    projectId: d.projectId?._id ? String(d.projectId._id) : d.projectId ? String(d.projectId) : null,
    projectName: d.projectId?.name || null,
    category: d.category,
    outcome: d.outcome,
    date: d.date,
  };
}

// GET /api/decisions — filter with ?projectId= and/or ?category= and/or ?outcome=
router.get('/', async (req, res) => {
  try {
    const decisions = await populateDecision(Decision.find(buildFilter(req))).sort({ date: -1 });
    return res.json({ success: true, data: decisions });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/decisions/search?q= — relevance-ranked search over title,
// description and reason, combined with the project / category / outcome /
// author / date-range filters.
//
// CONTINUUM search upgrade: this now uses the MongoDB text index declared
// on the Decision model (`{ title: 'text', description: 'text',
// reason: 'text' }`) via `$text` + `$meta: 'textScore'`, so results come
// back ranked by relevance with a score per result. The old regex path
// is kept ONLY as a fallback: if the text index is unavailable (e.g. a
// fresh in-memory test DB whose indexes have not built yet) MongoDB
// throws error 27 ("text index required"), and only then do we fall back
// to case-insensitive regex matching, unranked, and say so in `meta`.
// `meta.searchMode` is 'text', 'regex-fallback', or 'none' (no query).
router.get('/search', async (req, res) => {
  try {
    const { q } = req.query;
    const filter = buildFilter(req);
    const query = (q || '').trim();
    if (!query) {
      const decisions = await populateDecision(Decision.find(filter)).sort({ date: -1 });
      return res.json({ success: true, data: decisions, meta: { count: decisions.length, searchMode: 'none' } });
    }

    let decisions;
    let searchMode = 'text';
    try {
      const textFilter = { ...filter, $text: { $search: query } };
      const found = await populateDecision(
        Decision.find(textFilter, { score: { $meta: 'textScore' } })
      ).sort({ score: { $meta: 'textScore' } }).lean();
      // `.lean()` keeps the $meta score as a plain number on the
      // document (a hydrated document exposes it as an object).
      decisions = found.map((d) => {
        const obj = { ...d };
        obj.textScore = typeof d.score === 'number' ? +d.score.toFixed(4) : null;
        delete obj.score;
        return obj;
      });
    } catch (err) {
      // 27 = "text index required for $text query". Anything else is a
      // real failure and must surface as a 500, not a silent fallback.
      if (err.code !== 27) throw err;
      searchMode = 'regex-fallback';
      const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { reason: regex }];
      const found = await populateDecision(Decision.find(filter)).sort({ date: -1 });
      decisions = found.map((d) => {
        const obj = d.toObject ? d.toObject() : d;
        obj.textScore = null;
        return obj;
      });
    }
    return res.json({ success: true, data: decisions, meta: { count: decisions.length, searchMode } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// --- Similar past cases (normal retrieval, per the plan) -----------------
// A past case is "similar" when it shares, with the target project:
//   +3  a decision category the target project already used, or
//   +2  a category matching the target project's delayReason
//       ('availability' on a project means the same people problem as
//       'resource' on a decision), and
//   +1  per shared keyword (words longer than 3 letters, stopwords removed)
//       between the past decision's title+reason and the target project's
//       decisions' title+reason, capped at +3.
// Only decisions from OTHER projects with a score above 0 are returned,
// best first, at most 5. Each result carries its score and why it matched,
// so the UI can show the reasoning instead of a bare list.
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over',
  'after', 'before', 'when', 'were', 'been', 'have', 'will', 'would',
  'team', 'project', 'work', 'need', 'needs', 'first',
]);
const DELAY_REASON_TO_CATEGORY = { resource: 'resource', scope: 'scope', availability: 'resource', other: 'other' };

function keywords(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3 && !STOPWORDS.has(w))
  );
}

function scoreSimilar(candidate, targetCategories, targetDelayCategory, targetKeywords) {
  let score = 0;
  const why = [];
  if (targetCategories.has(candidate.category)) {
    score += 3;
    why.push(`same category (${candidate.category})`);
  }
  if (targetDelayCategory && candidate.category === targetDelayCategory) {
    score += 2;
    why.push('matches the project delay reason');
  }
  const candidateKeywords = keywords(`${candidate.title} ${candidate.reason}`);
  const shared = [...candidateKeywords].filter((w) => targetKeywords.has(w));
  if (shared.length > 0) {
    score += Math.min(shared.length, 3);
    why.push(`shared keywords: ${shared.slice(0, 3).join(', ')}`);
  }
  return { score, why };
}

// Shared similar-cases computation, used by GET /similar/:projectId and
// by the decision detail view. Returns scored entries shaped as
// { decision, score, why, citation } — `citation` is the stable,
// linkable identity (id / title / project) Studio and the UI render
// as a "Sources" entry.
async function computeSimilar(project, { limit = 5 } = {}) {
  const ownDecisions = await Decision.find({ projectId: project._id });
  const targetCategories = new Set(ownDecisions.map((d) => d.category));
  const targetDelayCategory = DELAY_REASON_TO_CATEGORY[project.delayReason] || null;
  const targetKeywords = new Set();
  ownDecisions.forEach((d) => keywords(`${d.title} ${d.reason}`).forEach((w) => targetKeywords.add(w)));
  // Also seed keywords from the project itself, so a project with no
  // decisions yet still gets similar cases from its name/description.
  keywords(`${project.name} ${project.description}`).forEach((w) => targetKeywords.add(w));

  const candidates = await populateDecision(
    Decision.find({ projectId: { $ne: project._id } })
  ).sort({ date: -1 });
  return candidates
    .map((d) => {
      const { score, why } = scoreSimilar(d, targetCategories, targetDelayCategory, targetKeywords);
      return { decision: d, score, why, citation: toCitation(d) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || new Date(b.decision.date) - new Date(a.decision.date))
    .slice(0, limit);
}

// GET /api/decisions/similar/:projectId — "past cases like this project".
router.get('/similar/:projectId', async (req, res) => {
  try {
    const project = await Project.findById(req.params.projectId);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    const scored = await computeSimilar(project);
    return res.json({ success: true, data: scored });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/decisions/closure/:projectId — outcome flow on project closure.
// Returns the project plus its decisions whose outcome is still 'pending',
// so a closed project prompts the manager to fill in outcomes ("Did it work?").
router.get('/closure/:projectId', async (req, res) => {
  try {
    const project = await Project.findById(req.params.projectId).populate('managerId', 'name');
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    const pending = await populateDecision(
      Decision.find({ projectId: project._id, outcome: 'pending' })
    ).sort({ date: -1 });
    const decided = await Decision.countDocuments({ projectId: project._id, outcome: { $ne: 'pending' } });
    return res.json({
      success: true,
      data: { project, pendingDecisions: pending, pendingCount: pending.length, decidedCount: decided },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/decisions/:id — detail view data: the decision itself, its
// linked tasks (populated), and similar past decisions (with citations)
// so the detail page needs no extra round-trips.
router.get('/:id', async (req, res) => {
  try {
    const decision = await populateDecision(Decision.findById(req.params.id))
      .populate('linkedTaskIds', 'title status projectId');
    if (!decision) return res.status(404).json({ success: false, message: 'Decision not found' });
    const data = decision.toObject ? decision.toObject() : decision;
    data.linkedTasks = decision.linkedTaskIds || [];
    delete data.linkedTaskIds;
    const project = await Project.findById(decision.projectId?._id || decision.projectId);
    data.similarDecisions = project
      ? (await computeSimilar(project, { limit: 3 }))
          .filter((r) => String(r.decision._id) !== String(decision._id))
      : [];
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// POST /api/decisions — reason is required; decidedBy defaults to the logged-in user.
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const decision = await Decision.create({
      ...req.body,
      decidedBy: req.body.decidedBy || req.user._id,
    });
    const populated = await populateDecision(Decision.findById(decision._id));
    return res.status(201).json({ success: true, data: populated });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// PUT /api/decisions/:id — outcome update only. The original `reason` is
// deliberately NOT updatable, so the memory stays honest (see the model).
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const allowed = {};
    if (req.body.outcome !== undefined) allowed.outcome = req.body.outcome;
    if (req.body.outcomeNotes !== undefined) allowed.outcomeNotes = req.body.outcomeNotes;
    if (req.body.linkedTaskIds !== undefined) allowed.linkedTaskIds = req.body.linkedTaskIds;
    const decision = await populateDecision(
      Decision.findByIdAndUpdate(req.params.id, allowed, { new: true, runValidators: true })
    );
    if (!decision) return res.status(404).json({ success: false, message: 'Decision not found' });
    return res.json({ success: true, data: decision });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// DELETE /api/decisions/:id
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const decision = await Decision.findByIdAndDelete(req.params.id);
    if (!decision) return res.status(404).json({ success: false, message: 'Decision not found' });
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
