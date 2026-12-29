// Task headroom check: flags tasks whose arms all sit at the ceiling (100% tests and
// probes, baseline included), which cannot provide real exploration signal (fake flat data).
export function taskSaturation(rows) {
  const out = {};
  for (const task of [...new Set(rows.map((r) => r.task))]) {
    const rs = rows.filter((r) => r.task === task);
    const base = rs.find((r) => r.arm === 'baseline');
    const maxPass = Math.max(...rs.map((r) => r.passRate));
    const probeRows = rs.filter((r) => r.probeRate !== null && r.probeRate !== undefined);
    const probeMissing = probeRows.length === 0;
    const maxProbe = probeMissing ? null : Math.max(...probeRows.map((r) => r.probeRate));
    const reasons = [];
    if (maxPass === 1) reasons.push('all-arms-100pct-tests');
    if (probeMissing) reasons.push('no-probes');
    else if (maxProbe === 1) reasons.push('all-arms-100pct-probes');
    const baselineAtCeiling = !!base && base.passRate === 1
      && (base.probeRate === null || base.probeRate === undefined || base.probeRate === 1);
    if (baselineAtCeiling) reasons.push('baseline-at-ceiling');
    const saturated = baselineAtCeiling && maxPass === 1 && (probeMissing || maxProbe === 1);
    out[task] = {
      saturated,
      baselineAtCeiling,
      passHeadroom: 1 - maxPass,
      probeHeadroom: probeMissing ? null : 1 - maxProbe,
      reasons,
    };
  }
  return out;
}

export function saturationLines(rows) {
  const s = taskSaturation(rows);
  return Object.entries(s).map(([task, v]) =>
    `- ${task}: ${v.saturated ? 'SATURATED (no headroom, cannot give exploration signal)' : 'has headroom'} — ${v.reasons.join(', ')}`);
}
