(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SorgulenHomeQueue = api;
})(typeof window === "object" ? window : null, function () {
  "use strict";
  const filters = Object.freeze([
    ["all", "Alle"], ["request", "Prisførespurnader"], ["booking", "Bestillingar"],
    ["email", "E-post"], ["work", "Oppdrag"], ["invoice", "Faktura"],
  ]);
  const labels = {request:"Prisførespurnad", booking:"Bestilling", rental:"Utleige", email:"E-post",
    workOrder:"Oppdrag", portal:"Kundeportal", procurement:"Innkjøp", invoice:"Faktura"};
  const priorityRank = {critical:0,high:1,medium:2,low:3};
  function group(task) {
    const type = task?.type;
    if (type === "rental") return "booking";
    return ["request","booking","email","invoice"].includes(type) ? type : "work";
  }
  function matches(task, filter) {
    return filter === "all" || filter === group(task);
  }
  function visibleTasks(records, activeWorkId) {
    const seen = new Set();
    return (Array.isArray(records) ? records : []).filter((task) => {
      if (!task?.actionLabel || (!task?.href && !task?.assistantAction)) return false;
      // A normal status card for the running job already exists immediately above.
      // Retain actual urgent alerts and other actions for the same project.
      if (activeWorkId && task.type === "workOrder" && task.priority !== "critical" &&
          ["LIVE","PAUSET"].includes(task.statusLabel) &&
          String(task.href || "").split("?")[1] &&
          new URLSearchParams(String(task.href).split("?")[1]).get("open") === String(activeWorkId)) return false;
      const key = task.id ? "id:"+task.id : [task.href||"", task.actionLabel||"", task.title||""].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a,b) => (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9));
  }
  return {filters, matches, visibleTasks, sourceLabel: task => Object.hasOwn(labels, task?.type) ? labels[task.type] : "Oppfølging"};
});
