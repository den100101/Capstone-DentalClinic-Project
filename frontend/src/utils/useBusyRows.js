import { useState } from "react";

// Which table rows have an action running, so their buttons stay disabled
// until it finishes (a second click would, for example, email the patient
// twice). Several rows can be busy at once: with a single "busy id", one
// row's finished action re-enabled another row that was still running.
export default function useBusyRows() {
  const [busyIds, setBusyIds] = useState(() => new Set());

  function startBusy(id) {
    setBusyIds((prev) => new Set(prev).add(id));
  }

  function endBusy(id) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  return { isBusy: (id) => busyIds.has(id), startBusy, endBusy };
}
