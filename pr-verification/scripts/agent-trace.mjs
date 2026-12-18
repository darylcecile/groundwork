import { existsSync } from "node:fs";
import { join } from "node:path";
import { readJSON, text, within } from "../../lib/model.mjs";
import { toolLabel, validToolStep } from "../../lib/tool-trace.mjs";

// Copilot emits one JSON object per line. Only keep the fields needed to pair tool events.
export function toolEvents(phase) {
  const calls = new Map();
  function line(raw) {
    let event;
    try { event = JSON.parse(raw); } catch { return; }
    const { type, timestamp, data } = event || {};
    if (!["tool.execution_start", "tool.execution_complete"].includes(type) || !text(data?.toolCallId)) return;
    const call = calls.get(data.toolCallId) || { label: "Other tool" };
    const time = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
    if (type === "tool.execution_start") {
      call.start = time;
      call.label = toolLabel(data.toolName);
    } else {
      call.end = time;
      call.success = data.success;
    }
    calls.set(data.toolCallId, call);
  }
  function trace() {
    const start = call => Number.isFinite(call.start) ? call.start : Infinity;
    return [...calls.values()].sort((a, b) => start(a) - start(b)).map(call => {
      const elapsed = call.end - call.start;
      const durationMs = Number.isSafeInteger(elapsed) && elapsed >= 0 ? elapsed : null;
      let status = "inconclusive";
      if (typeof call.success === "boolean") status = call.success ? "passed" : "failed";
      return { phase, label: call.label, durationMs, status };
    });
  }
  return { line, trace };
}

export function phaseLog(phase, steps, execution) {
  const name = phase === "planning" ? "Copilot planning" : "Copilot verification agent";
  const exit = execution.exitCode === null ? "No exit code was recorded." : `Exit code: ${execution.exitCode}.`;
  const summary = `${name}: ${execution.status}. ${exit}`;
  const lines = steps.map(({ label, durationMs, status }, index) => {
    const timing = durationMs === null ? "Duration unavailable." : `${durationMs} ms.`;
    const gap = status === "inconclusive" ? " No completion status was recorded." : "";
    return `${index + 1}. ${label}: ${status}. ${timing}${gap}`;
  });
  if (!steps.length) lines.push("No tool activity was recorded.");
  lines.push(`${summary} Duration: ${execution.durationMs} ms.`);
  let reason = null;
  if (execution.status !== "passed") {
    const next = "Check the Copilot CLI installation and access for this workflow. Run verification again.";
    lines.push(next);
    reason = `${summary} ${next}`;
  } else if (!steps.length) {
    const file = phase === "planning" ? "plan.json" : "agent.json";
    lines.push(`Check ${file} for the phase result.`);
  }
  return { log: `${lines.join("\n")}\n`, reason };
}

export function retainedTrace(directory, runId) {
  const path = join(directory, "agent-trace.json");
  if (!existsSync(path)) return [];
  let saved;
  try { saved = readJSON(within(directory, path)); } catch { return []; }
  if (saved?.runId !== runId || !Array.isArray(saved.trace)) return [];
  const trace = [];
  for (const entry of saved.trace) {
    const { phase, label, durationMs, status } = entry || {};
    if (!["planning", "agent"].includes(phase) || !validToolStep(entry)) continue;
    trace.push({ phase, label, durationMs, status });
  }
  return trace;
}
