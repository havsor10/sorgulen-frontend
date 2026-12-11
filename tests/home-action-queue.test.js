const test = require("node:test");
const assert = require("node:assert/strict");
const {visibleTasks,matches,sourceLabel} = require("../admin/home-action-queue.js");
const task=(id,type,priority,fields={})=>({id,type,priority,actionLabel:"Opne",href:"oppdrag.html?open=work-1",...fields});
test("unified queue prioritizes actual actions across sources without losing other customers",()=>{
  const list=[task("email","email","medium"),task("rent","rental","high"),task("price","request","critical"),
    task("booking","booking","high"),task("rent","rental","low"),task("broken","email","high",{actionLabel:""}),
    task("parallel","rental","medium")];
  const result=visibleTasks(list);
  assert.deepEqual(result.map(x=>x.id),["price","rent","booking","email","parallel"]);
  assert.deepEqual(result.filter(x=>matches(x,"booking")).map(x=>x.id),["rent","booking","parallel"]);
  assert.equal(sourceLabel(result[1]),"Utleige");
});
test("the running job's duplicate may be omitted; urgent alerts and true follow-up survive",()=>{
  const list=[task("actual","invoice","high"),task("running","workOrder","high",{statusLabel:"LIVE"}),
    task("warning","workOrder","critical",{statusLabel:"KONTROLLER NÅ"}),
    task("different","workOrder","high",{statusLabel:"LIVE",href:"oppdrag.html?open=work-10"})];
  assert.deepEqual(visibleTasks(list,"work-1").map(x=>x.id),["warning","actual","different"]);
});
