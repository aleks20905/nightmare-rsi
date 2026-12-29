// GOOD: Map of jobs with original enqueue seq; reserve scans runnable jobs and picks by priority, runAt, seq.
function createQueue({ leaseMs = 30000, backoffMs = 1000 } = {}) {
  const jobs = new Map();
  let nextSeq = 0;
  let nextAutoId = 1;

  function genId() {
    let id;
    do { id = `job-${nextAutoId++}`; } while (jobs.has(id));
    return id;
  }

  function enqueue(payload, options = {}) {
    const { id, runAt = 0, priority = 0, maxAttempts = 3 } = options;
    let jobId = id;
    if (jobId === undefined) {
      jobId = genId();
    } else {
      if (typeof jobId !== 'string' || jobId.length === 0) throw new TypeError('id must be a non-empty string');
      if (jobs.has(jobId)) throw new Error(`duplicate job id: ${jobId}`);
    }
    if (typeof runAt !== 'number' || !Number.isFinite(runAt)) throw new TypeError('runAt must be a finite number');
    if (typeof priority !== 'number' || !Number.isFinite(priority)) throw new TypeError('priority must be a finite number');
    if (!Number.isInteger(maxAttempts) || maxAttempts <= 0) throw new TypeError('maxAttempts must be a positive integer');
    jobs.set(jobId, {
      id: jobId,
      payload,
      state: 'pending',
      attempts: 0,
      failures: 0,
      runAt,
      priority,
      maxAttempts,
      leaseUntil: null,
      seq: nextSeq++,
    });
    return jobId;
  }

  function reserve(now) {
    let best = null;
    for (const job of jobs.values()) {
      const runnable = (job.state === 'pending' && job.runAt <= now) ||
        (job.state === 'leased' && job.leaseUntil <= now);
      if (!runnable) continue;
      if (best === null ||
          job.priority > best.priority ||
          (job.priority === best.priority && job.runAt < best.runAt) ||
          (job.priority === best.priority && job.runAt === best.runAt && job.seq < best.seq)) {
        best = job;
      }
    }
    if (best === null) return null;
    best.state = 'leased';
    best.leaseUntil = now + leaseMs;
    best.attempts += 1;
    return { id: best.id, payload: best.payload, attempt: best.attempts };
  }

  function ack(id, now) {
    const job = jobs.get(id);
    if (!job) throw new Error(`unknown job id: ${id}`);
    if (job.state === 'leased' && now < job.leaseUntil) {
      job.state = 'done';
      job.leaseUntil = null;
      return true;
    }
    return false;
  }

  function fail(id, now) {
    const job = jobs.get(id);
    if (!job) throw new Error(`unknown job id: ${id}`);
    if (job.state === 'leased' && now < job.leaseUntil) {
      job.failures += 1;
      if (job.failures >= job.maxAttempts) {
        job.state = 'dead';
        job.leaseUntil = null;
      } else {
        job.state = 'pending';
        job.leaseUntil = null;
        job.runAt = now + backoffMs * 2 ** (job.failures - 1);
      }
      return true;
    }
    return false;
  }

  function inspect(id) {
    const job = jobs.get(id);
    if (!job) return null;
    return {
      state: job.state,
      attempts: job.attempts,
      failures: job.failures,
      runAt: job.runAt,
      priority: job.priority,
      leaseUntil: job.leaseUntil,
    };
  }

  function stats() {
    const counts = { pending: 0, leased: 0, done: 0, dead: 0 };
    for (const job of jobs.values()) counts[job.state] += 1;
    return counts;
  }

  return { enqueue, reserve, ack, fail, inspect, stats };
}

module.exports = { createQueue };
