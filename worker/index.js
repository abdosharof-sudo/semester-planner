const courseIds = Object.keys(semesterConfig.courses);
const lessonTypes = ["lecture","tutorial","lab"];
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const initial = {items: [], weeks: initialWeeks, lastChecked: null, updates: []};
const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const json = (data,status=200) => Response.json(data,{status,headers});
async function readState(db) {
  const row = await db.prepare("SELECT version, data FROM semester WHERE id = 1").first();
  if (!row) return {version:0,...initial,courses:semesterConfig.courses};
  const state = JSON.parse(row.data);
  return {version:row.version,...state,courses:semesterConfig.courses,items:state.items?.map(normalizeActivity) ?? null};
}
async function writeState(db,state,version) {
  const {version:oldVersion,courses:configuredCourses,...data} = state;
  const encoded = JSON.stringify(data);
  const result = version === 0
    ? await db.prepare("INSERT OR IGNORE INTO semester (id,version,data) VALUES (1,1,?)").bind(encoded).run()
    : await db.prepare("UPDATE semester SET data = ?, version = version + 1 WHERE id = 1 AND version = ?").bind(encoded,version).run();
  return result.meta.changes === 1;
}
function validItem(item) {
  return item && typeof item.id === "string" && item.id.length <= 120 &&
    typeof item.title === "string" && item.title.length > 0 && item.title.length <= 180 &&
    courseIds.includes(item.course) && ["task",...lessonTypes].includes(item.type) &&
    (item.category === undefined || ["review","original"].includes(item.category)) &&
    (!item.subtype || Object.hasOwn(activityTypes,item.subtype)) &&
    (!item.activityDate || datePattern.test(item.activityDate)) &&
    (!item.reviewStatus || ["open","doing","done"].includes(item.reviewStatus)) &&
    (!item.planTime || timePattern.test(item.planTime)) &&
    (!item.reviewPlan || datePattern.test(item.reviewPlan)) &&
    (!item.reviewMinutes || (Number.isInteger(Number(item.reviewMinutes)) && Number(item.reviewMinutes) >= 0 && Number(item.reviewMinutes) <= 1440)) &&
    (!item.manualUrgency || ["critical","high","normal","low"].includes(item.manualUrgency)) &&
    (!item.personalDue || datePattern.test(item.personalDue)) &&
    (!item.personalTime || timePattern.test(item.personalTime)) &&
    (!item.personalVerified || (item.personalDue && item.personalSource)) &&
    (item.submitted === undefined || typeof item.submitted === "boolean") &&
    ["open","doing","done"].includes(item.status) && ["high","normal","low"].includes(item.urgency) &&
    (!item.plan || datePattern.test(item.plan)) && (!item.due || datePattern.test(item.due)) &&
    (!item.dueTime || timePattern.test(item.dueTime)) &&
    // For a class, verification refers to the academic source, not an assignment deadline.
    (!item.verified || (typeof item.source === "string" && item.source.trim() &&
      (item.type !== "task" || item.due))) &&
    (!item.minutes || (Number.isInteger(Number(item.minutes)) && Number(item.minutes) >= 0 && Number(item.minutes) <= 1440));
}
function validLesson(row) {
  return Array.isArray(row) && row.length === 6 && Number.isInteger(row[0]) && row[0] >= 0 && row[0] <= 6 &&
    timePattern.test(row[1]) && timePattern.test(row[2]) && row[1] < row[2] &&
    courseIds.includes(row[3]) && lessonTypes.includes(row[4]) && typeof row[5] === "string" && row[5].length <= 200;
}
const taskItemPattern = /^gt-[A-Za-z0-9_-]{1,116}$/;
const activityIdPattern = /^[A-Za-z0-9_-]{1,120}$/;
const validTaskUpdate = (item) => item && activityIdPattern.test(item.id) &&
  ["completed","needsAction"].includes(item.status) && typeof item.updated === "string" &&
  Number.isFinite(Date.parse(item.updated));
const toolList = [
  {name:"read_semester",description:"Read the private semester site’s current activity list, calendar weeks and update feed.",inputSchema:{type:"object",properties:{}}},
  {name:"delete_semester_activity",description:"Permanently delete exactly one activity from the semester site by its exact ID and current state version. Read the semester first and obtain explicit user authorization. Does not delete Google Tasks or source files. Deleted IDs cannot be recreated by automatic synchronization.",inputSchema:{type:"object",required:["id","expectedVersion"],additionalProperties:false,properties:{id:{type:"string",minLength:1,maxLength:120,description:"Exact activity ID from read_semester"},expectedVersion:{type:"integer",minimum:0,description:"Current state version from read_semester"}}}},
  {name:"sync_semester",description:"Merge official assignments and verified lecture/tutorial/lab details by exact activity ID, update calendar weeks and academic notices, and preserve personal planning and completed status. A verified class needs a source URL, not a deadline. Use dryRun to validate without writing.",inputSchema:{
    type:"object",required:["checkedDate"],properties:{
      checkedDate:{type:"string",description:"Date YYYY-MM-DD in Israel"},
      dryRun:{type:"boolean",description:"Validate and preview the merge without changing any saved data"},
      items:{type:"array",items:{type:"object",required:["id","title","course","type","status","urgency","verified"],properties:{
        id:{type:"string"},title:{type:"string"},course:{enum:courseIds},type:{enum:["task",...lessonTypes]},
        status:{enum:["open","doing","done"]},urgency:{enum:["high","normal","low"]},verified:{type:"boolean",description:"For tasks: official deadline verified (requires due and source). For lectures/tutorials/labs: academic details verified (requires source only)."},
        due:{type:"string"},dueTime:{type:"string"},source:{type:"string"},
        personalDue:{type:"string"},personalTime:{type:"string"},personalSource:{type:"string"},personalVerified:{type:"boolean"},
        category:{enum:["review","original"]},subtype:{enum:Object.keys(activityTypes)},submitted:{type:"boolean"},activityDate:{type:"string"}
      }}},
      taskStatuses:{type:"array",description:"Verified Google Tasks statuses keyed by the exact SITE activity ID. Resolve the Google task using its source URL or taskLinks before sending.",items:{type:"object",required:["id","status","updated"],properties:{id:{type:"string"},status:{enum:["completed","needsAction"]},updated:{type:"string"}}}},
      taskLinks:{type:"object",description:"Verified mapping from Site activity ID to Google taskId and listId. Match exact source URLs or imported IDs, never title alone.",additionalProperties:{type:"object",required:["taskId","listId"],properties:{taskId:{type:"string"},listId:{type:"string"}}}},
      taskAcks:{type:"object",description:"Map of queued activity IDs to request versions, acknowledged after verifying the current status in Google Tasks. The queued activity status may be done, open or doing.",additionalProperties:{type:"integer"}},
      weeks:{type:"object",description:"Keys are Sunday YYYY-MM-DD. Each value is a complete confirmed Google Calendar week as arrays [weekday 0–6, HH:MM start, HH:MM end, course ID, lecture/tutorial/lab, location].",additionalProperties:{type:"array",items:{type:"array",items:{anyOf:[{type:"integer"},{type:"string"}]}}}},
      updates:{type:"array",items:{type:"object",required:["id","date","title","body"],properties:{id:{type:"string"},date:{type:"string"},title:{type:"string"},body:{type:"string"},url:{type:"string"}}}}
    }
  }}
];
// Persist deleted IDs in the same versioned D1 state so routine imports cannot revive them.
function removeActivityMetadata(state, deletedIds) {
  const patch = {};
  for (const key of ["taskLinks","taskCompletions","taskVersions"]) {
    patch[key] = {...state[key]};
    for (const id of deletedIds) delete patch[key][id];
  }
  return patch;
}
async function deleteActivity(db,args) {
  const {id,expectedVersion} = args;
  if (typeof id !== "string" || !activityIdPattern.test(id) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new Error("Invalid activity ID or version");
  const current = await readState(db);
  if (current.version !== expectedVersion) throw new Error("Concurrent update. Read the semester and retry.");
  const item = current.items?.find(i=>i.id===id);
  if (!item) throw new Error("Activity not found. Nothing deleted.");
  const deletedIds = [...new Set([...(current.deletedActivityIds || []),id])];
  const saved = {...current,items:current.items.filter(i=>i.id!==id),deletedActivityIds:deletedIds,...removeActivityMetadata(current,[id])};
  if (!(await writeState(db,saved,current.version))) throw new Error("Concurrent update. Read the semester and retry.");
  return {version:current.version+1,deleted:{id,title:item.title},items:saved.items.length};
}
async function sync(db,args) {
  const {checkedDate,items=[],weeks={},updates=[],taskStatuses=[],taskAcks={},taskLinks={},dryRun=false} = args;
  if (typeof dryRun !== "boolean") throw new Error("dryRun must be boolean");
  if (!Array.isArray(items) || items.length > 80) throw new Error("items must contain at most 80 activities");
  const invalidIndex = items.findIndex(item=>!validItem(item));
  if (invalidIndex !== -1) {
    const item = items[invalidIndex];
    const id = typeof item?.id === "string" ? item.id.slice(0,120) : "missing ID";
    throw new Error("Invalid activity at items[" + invalidIndex + "] (" + id + "). Verified tasks require due and source; verified classes require a source only. Check title, type, course, status, urgency and date/time formats.");
  }
  if (new Set(items.map(item=>item.id)).size !== items.length) throw new Error("Duplicate activity IDs in items");
  if (!taskLinks || typeof taskLinks !== "object" || Array.isArray(taskLinks) ||
      !Object.entries(taskLinks).every(([id,link])=>activityIdPattern.test(id) && link &&
        typeof link.taskId === "string" && typeof link.listId === "string" &&
        link.taskId.length > 0 && link.taskId.length <= 200 && link.listId.length > 0 && link.listId.length <= 200)) throw new Error("Invalid task links");
  if (!datePattern.test(checkedDate) ||
      !Array.isArray(taskStatuses) || taskStatuses.length > 500 || !taskStatuses.every(validTaskUpdate) ||
      !taskAcks || typeof taskAcks !== "object" || Array.isArray(taskAcks) || Object.keys(taskAcks).length > 500 ||
      !Object.entries(taskAcks).every(([id,version])=>activityIdPattern.test(id) && Number.isSafeInteger(version) && version > 0) ||
      !weeks || typeof weeks !== "object" || Object.keys(weeks).length > 8 ||
      !Object.entries(weeks).every(([date,rows])=>datePattern.test(date) && Array.isArray(rows) && rows.length <= 60 && rows.every(validLesson)) ||
      !Array.isArray(updates) || updates.length > 30 || !updates.every(u=>u && typeof u.id==="string" && u.id.length<=150 &&
        datePattern.test(u.date) && typeof u.title==="string" && u.title.length<=180 && typeof u.body==="string" && u.body.length<=700)) {
    throw new Error("Invalid semester data");
  }
  for (let attempt=0;attempt<4;attempt++) {
    const current = await readState(db);
    if (current.items === null && items.length) throw new Error("Open the site once to finish importing existing activities");
    const byId = new Map((current.items || []).map(i=>[i.id,i]));
    const deletedIds = new Set(current.deletedActivityIds || []);
    for (const item of items) {
      if (deletedIds.has(item.id)) continue;
      const existing = byId.get(item.id);
      if (!existing) byId.set(item.id,normalizeActivity(item));
      else {
        const next = {...existing};
        if (item.course !== existing.course || item.type !== existing.type)
          throw new Error("Activity identity mismatch for " + item.id + ": course and type must match the existing record");
        if (item.verified) {
          if (item.type === "task") {
            for (const key of ["due","dueTime","source","verified"]) next[key] = item[key];
          } else {
            // Verified metadata may refine an existing class; omit fields rather than clearing them.
            for (const key of ["title","source","activityDate","subtype","verified"]) {
              if (item[key] !== undefined && item[key] !== "") next[key] = item[key];
            }
          }
        }
        if (item.personalVerified) {
          for (const key of ["personalDue","personalTime","personalSource","personalVerified"]) next[key] = item[key];
        }
        if (item.submitted === true) next.submitted = true;
        // Completion is explicit; an ordinary refresh with "open" must not undo it.
        if (item.status === "done") next.status = "done";
        byId.set(item.id,next);
      }
    }
    const taskCompletions = {...current.taskCompletions};
    const taskVersions = {...current.taskVersions};
    for (const [id,version] of Object.entries(taskAcks)) {
      if (taskCompletions[id] === version) delete taskCompletions[id];
    }
    for (const {id,status,updated} of taskStatuses) {
      const existing = byId.get(id);
      const previous = taskVersions[id];
      if (!existing || taskCompletions[id] || Date.parse(updated) <= (previous?.time ?? -Infinity)) continue;
      taskVersions[id] = {time:Date.parse(updated),status};
      if (status === "completed") byId.set(id,{...existing,status:"done"});
      if (status === "needsAction" && previous?.status === "completed" && existing.status === "done") {
        byId.set(id,{...existing,status:"open"});
      }
    }
    const mergedUpdates = new Map(current.updates.map(u=>[u.id,u]));
    for (const update of updates) mergedUpdates.set(update.id,update);
    const saved = {...current,items:current.items===null ? null : [...byId.values()],
      taskLinks:{...current.taskLinks,...taskLinks},taskCompletions,taskVersions,weeks:{...current.weeks,...weeks},
      updates:[...mergedUpdates.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,60),
      lastChecked:checkedDate > (current.lastChecked || "") ? checkedDate : current.lastChecked};
    Object.assign(saved,removeActivityMetadata(saved,deletedIds));
    if (dryRun) return {dryRun:true,version:current.version,lastChecked:saved.lastChecked,items:saved.items?.length??0,
      updates:saved.updates.length,activities:items.map(item=>({id:item.id,result:deletedIds.has(item.id)?"ignored_deleted":
        (current.items || []).some(existing=>existing.id===item.id)?"merge":"add",activity:byId.get(item.id)??null}))};
    if (await writeState(db,saved,current.version)) return {version:current.version+1,lastChecked:saved.lastChecked,items:saved.items?.length??0,updates:saved.updates.length};
  }
  throw new Error("Concurrent update. Read the semester and retry.");
}
async function mcp(request,db) {
  const msg = await request.json();
  const respond = (result)=>json({jsonrpc:"2.0",id:msg.id??null,result});
  if (msg.method === "server/discover") return respond({supportedVersions:["2026-07-28"],capabilities:{tools:{}}});
  if (msg.method === "initialize") return respond({protocolVersion:"2025-03-26",capabilities:{tools:{}},serverInfo:{name:"Semester Planner",version:"1.0.0"}});
  if (msg.method === "notifications/initialized") return new Response(null,{status:202});
  if (msg.method === "tools/list") return respond({tools:toolList});
  if (msg.method === "tools/call") {
    try {
      let data;
      if (msg.params?.name==="read_semester") data=await readState(db);
      else if (msg.params?.name==="delete_semester_activity") data=await deleteActivity(db,msg.params.arguments||{});
      else if (msg.params?.name==="sync_semester") data=await sync(db,msg.params.arguments||{});
      else throw new Error("Unknown tool");
      return respond({content:[{type:"text",text:JSON.stringify(data)}]});
    } catch(error) {
      return respond({isError:true,content:[{type:"text",text:error.message}]});
    }
  }
  return json({jsonrpc:"2.0",id:msg.id??null,error:{code:-32601,message:"Method not found"}});
}
export default {
  async fetch(request,env) {
    const path = new URL(request.url).pathname;
    if (path === "/mcp" && request.method === "POST") return mcp(request,env.DB);
    // The Sites owner-only access boundary authenticates browser and service callers.
    if (path === "/api/sync" && request.method === "POST") {
      if (!request.headers.get("content-type")?.startsWith("application/json")) return json({error:"JSON required"},415);
      if (request.headers.get("sec-fetch-site") === "cross-site") return json({error:"Cross-site request"},403);
      try {
        return json(await sync(env.DB,await request.json()));
      } catch (error) {
        return json({error:error.message},400);
      }
    }
    if (path === "/api/state") {
      if (request.method === "GET") return json(await readState(env.DB));
      if (request.method === "PUT") {
        if (!request.headers.get("content-type")?.startsWith("application/json")) return json({error:"JSON required"},415);
        if (request.headers.get("sec-fetch-site") === "cross-site") return json({error:"Cross-site request"},403);
        const {version,items:incoming} = await request.json();
        if (!Number.isInteger(version) || version < 0 || !Array.isArray(incoming) || incoming.length > 500 || !incoming.every(validItem) ||
            new Set(incoming.map(i=>i.id)).size !== incoming.length) return json({error:"Invalid activity data"},400);
        const current = await readState(env.DB);
        if (current.version !== version) return json({error:"Conflict"},409);
        const previous = new Map((current.items || []).map(item=>[item.id,item]));
        const deletedIds = new Set(current.deletedActivityIds || []);
        if (incoming.some(item=>deletedIds.has(item.id))) return json({error:"Deleted activity cannot be restored. Reload the site."},409);
        const incomingIds = new Set(incoming.map(item=>item.id));
        const newlyDeleted = [...previous.keys()].filter(id=>!incomingIds.has(id));
        for (const id of newlyDeleted) deletedIds.add(id);
        const items = incoming.map(item=>normalizeActivity({...previous.get(item.id),...item}));
        const taskCompletions = {};
        let queued = false;
        for (const {id,status} of items) {
          if (!activityIdPattern.test(id) || !previous.has(id)) continue;
          if (previous.get(id).status !== status) {
            taskCompletions[id] = version+1;
            queued = true;
          } else if (current.taskCompletions?.[id]) {
            taskCompletions[id] = current.taskCompletions[id];
          }
        }
        if (!(await writeState(env.DB,{...current,items,deletedActivityIds:[...deletedIds],...removeActivityMetadata({...current,taskCompletions},deletedIds)},version))) return json({error:"Conflict"},409);
        return json({version:version+1,queued});
      }
      return new Response(null,{status:405});
    }
    const name = path === "/" ? "index.html" : path.slice(1);
    const types = {"config.js":"text/javascript","index.html":"text/html","activities.js":"text/javascript","app.js":"text/javascript","style.css":"text/css"};
    return Object.hasOwn(types,name) && request.method === "GET"
      ? new Response(assets[name],{headers:{...headers,"Content-Type":types[name]+"; charset=utf-8"}})
      : new Response("Not found",{status:404,headers});
  }
};
