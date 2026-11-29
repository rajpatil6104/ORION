/**
 * pythonService — Node -> Python (ml-service) bridge for INSIGHT (Phase 4).
 *
 * The plan's architecture: the Node API proxies INSIGHT requests to the
 * Python service's /analyse endpoints, and the Python service reads MongoDB
 * directly. This module is that proxy. It does NOT re-implement the
 * analysis in Node — if the Python service is down, the caller gets a
 * clear 503 telling the user to start it, instead of silently wrong numbers.
 */

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';

async function analyse(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${ML_SERVICE_URL}${path}`, { signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.detail || data.message || `INSIGHT service returned ${res.status}`
      );
      err.status = res.status;
      throw err;
    }
    return data.data !== undefined ? data.data : data;
  } catch (err) {
    if (err.status) throw err;
    const notReachable =
      err.name === 'AbortError' ||
      /fetch failed|ECONNREFUSED|ENOTFOUND|socket hang up/i.test(err.message || '');
    if (notReachable) {
      const error = new Error(
        'INSIGHT (Python) service is not reachable. Start it first: ' +
          'cd ml-service && uvicorn app:app --host 127.0.0.1 --port 8000'
      );
      error.status = 503;
      throw error;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function predict(path, body = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${ML_SERVICE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.detail || data.message || `Prediction service returned ${res.status}`
      );
      err.status = res.status;
      throw err;
    }
    return data.data !== undefined ? data.data : data;
  } catch (err) {
    if (err.status) throw err;
    const notReachable =
      err.name === 'AbortError' ||
      /fetch failed|ECONNREFUSED|ENOTFOUND|socket hang up/i.test(err.message || '');
    if (notReachable) {
      const error = new Error(
        'Prediction (Python) service is not reachable. Start it first: ' +
          'cd ml-service && uvicorn app:app --host 127.0.0.1 --port 8000'
      );
      error.status = 503;
      throw error;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { analyse, predict, ML_SERVICE_URL };
