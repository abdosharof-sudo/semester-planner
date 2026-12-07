"use strict";

const courses = {
  programming: ["תכנות מתקדם", "#3e6cca"],
  databases: ["בסיסי נתונים", "#27866d"],
  statistics: ["אמידה ומבחני השערות", "#8b56b7"],
  algorithms: ["אלגוריתמים", "#af5b42"],
  middleeast: ["בימת המזרח התיכון", "#9a7116"],
  architecture: ["מבנה מערכות מחשוב", "#526e84"]
};
const types = {task:"מטלה", lecture:"הרצאה", tutorial:"תרגול", lab:"מעבדה"};
const levels = activityLevels;
const statuses = {open:"טרם הושלם", doing:"בתהליך", done:"הושלם"};
const days = ["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const demoKey = "semester-planner-demo-state-v1";
let items = [];
let state = {version:null,weeks:{},updates:[],lastChecked:null};
let writing = false;
let editorVersion = null;
const $ = (selector) => document.querySelector(selector);
const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const iso = (date) => date.toISOString().slice(0,10);
const dateOf = (value) => new Date(value + "T12:00:00Z");
const shift = (date, count) => new Date(date.valueOf() + 86400000 * count);
const today = () => new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Jerusalem",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const short = (value) => value.split("-").slice(1).reverse().join(".");
const timeMinutes = (time) => Number(time.slice(0,2)) * 60 + Number(time.slice(3));
const duration = (minutes) => Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2,"0");
const dialog = $("#editor");
const form = $("#form");
const fields = form.elements;
let tab = "overview";
let offset = dateOf(today()).getUTCDay() === 6 ? 1 : 0;
let editId = null;
let timer;
let now = Date.now();
let draggedId = null;
let dropTarget = null;
const listTabs = {tasks:"מטלות",catchup:"השלמות",reviews:"חזרות"};
const defaultSort = {tasks:"due",catchup:"oldest",reviews:"urgency"};
const sorts = {oldest:"תאריך עולה",newest:"תאריך יורד",type:"סוג פעילות",course:"קורס",
  urgency:"דחיפות",due:"מועד הגשה קרוב",manual:"סדר ידני"};
const urgencyFilters = {...levels,urgent:"גבוהה או דחופה מאוד",unverified:"מועד לא מאומת"};
const statusFilters = {...statuses,active:"כל הפתוחים"};
const filterIds = ["course","type","urgency","status","from","to","sort"];
const preferenceKey = "semester-planner-demo-list-preferences-v1";
let preferences = {};
try { preferences = JSON.parse(localStorage.getItem(preferenceKey)) || {}; } catch {}
const controls = Object.fromEntries(filterIds.map(name=>[name,$("#" + name + "Filter")]));

function options(values, all) {
  return (all ? '<option value="">' + all + '</option>' : "") +
    Object.entries(values).map(([key, label]) => '<option value="' + key + '">' + esc(label) + '</option>').join("");
}
const courseNames = Object.fromEntries(Object.entries(courses).map(([id,[name]]) => [id,name]));
fields.course.innerHTML = options(courseNames);
function currentPreferences() {
  return preferences[tab] || {};
}
function savePreferences(next) {
  preferences[tab] = next;
  try { localStorage.setItem(preferenceKey,JSON.stringify(preferences)); } catch {}
}
function relevantTypes(view) {
  const names = view === "tasks" ? ["work","task","quiz","exam"] :
    view === "catchup" ? ["lecture","tutorial","lab"] :
    view === "reviews" ? ["lecture","tutorial","lab","practice"] : Object.keys(types);
  return Object.fromEntries(names.map(name=>[name,activityTypes[name]]));
}
function showFilters() {
  const list = Object.hasOwn(listTabs,tab);
  $(".filters").hidden = tab === "updates";
  document.querySelectorAll(".listFilter").forEach(label=>{ label.hidden = !list; });
  controls.course.innerHTML = options(courseNames,"כל הקורסים");
  controls.type.innerHTML = options(relevantTypes(tab),"כל הסוגים");
  controls.urgency.innerHTML = options(tab === "tasks" ? urgencyFilters : levels,"כל הרמות");
  controls.status.innerHTML = options(statusFilters,"כל הסטטוסים");
  controls.sort.innerHTML = options(sorts);
  for (const name of filterIds) controls[name].value = currentPreferences()[name] || (name === "sort" ? defaultSort[tab] || "" : "");
}
function activateTab(next, filters) {
  tab = next;
  if (filters) savePreferences({sort:currentPreferences().sort,order:currentPreferences().order,...filters});
  for (const button of document.querySelectorAll("[data-tab]")) {
    if (button.dataset.tab === tab) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  }
  showFilters();
  render();
}

function week() {
  const date = dateOf(today());
  return Array.from({length:7}, (_,i) => iso(shift(date,i - date.getUTCDay() + 7 * offset)));
}
function notify(message) {
  clearTimeout(timer);
  $("#toast").textContent = message;
  timer = setTimeout(() => { $("#toast").textContent = ""; },3500);
}
function demoState() {
  const start = dateOf(today());
  const sunday = shift(start, -start.getUTCDay() + (start.getUTCDay() === 6 ? 7 : 0));
  const day = (offset) => iso(shift(sunday, offset));
  return {
    version: 0,
    weeks: {
      [day(0)]: [
        [0, "10:00", "12:00", "algorithms", "lecture", "מפגש לדוגמה"],
        [2, "11:00", "12:00", "databases", "tutorial", "מפגש לדוגמה"],
        [3, "14:00", "16:00", "programming", "lab", "מפגש לדוגמה"]
      ],
      [day(7)]: [[1, "09:00", "11:00", "statistics", "lecture", "מפגש לדוגמה"]]
    },
    items: [
      {id:"demo-sql", title:"תרגיל לדוגמה · שאילתות SQL", course:"databases", type:"task",
       status:"doing", urgency:"normal", due:day(4), plan:day(2), minutes:60},
      {id:"demo-graphs", title:"השלמה לדוגמה · מבוא לגרפים", course:"algorithms", type:"lecture",
       status:"open", urgency:"normal", activityDate:day(0), plan:day(3), minutes:90},
      {id:"demo-memory", title:"חזרה לדוגמה · ניהול זיכרון", course:"programming", type:"tutorial",
       status:"open", urgency:"normal", category:"review", reviewPlan:day(3), reviewMinutes:45}
    ],
    updates: [{id:"demo-start", date:day(0), title:"נתוני הדגמה", body:"אפשר להוסיף ולערוך פעילויות בדפדפן."}],
    lastChecked:null
  };
}
function readDemoState() {
  const saved = localStorage.getItem(demoKey);
  return saved ? JSON.parse(saved) : demoState();
}
async function putItems(next, version) {
  const current = readDemoState();
  if (current.version !== version) return new Response(null, {status:409});
  const updated = {...current, version:version + 1, items:next};
  localStorage.setItem(demoKey, JSON.stringify(updated));
  return Response.json({version:updated.version});
}
async function loadState() {
  const current = readDemoState();
  if (state.version !== null && current.version < state.version) return;
  state = current;
  items = current.items.map(normalizeActivity);
  $("#syncStatus").textContent = "גרסת הדגמה · השינויים נשמרים בדפדפן";
  $("#add").disabled = false;
  render();
}
async function save(next, message, version=state.version) {
  if (writing || version === null) return false;
  writing = true;
  try {
    const result = await putItems(next,version);
    if (result.status === 409) {
      await loadState();
      notify("הנתונים השתנו. סגור את חלון העריכה ונסה שוב.");
      return false;
    }
    if (!result.ok) throw new Error("Save failed");
    const saved = await result.json();
    state.version = saved.version;
    items = next.map(normalizeActivity);
    render();
    notify(message);
    return true;
  } catch {
    notify("השמירה בדפדפן נכשלה. נסה שוב.");
    render();
    return false;
  } finally {
    writing = false;
  }
}
function refresh() {
  if (writing || dialog.open || document.hidden) return;
  loadState().catch(() => {
    $("#syncStatus").textContent = "לא ניתן לטעון את הנתונים מהדפדפן כרגע.";
  });
}
function sourceLink(source,label="מקור") {
  return /^https:\/\//i.test(source || "") ?
    ' <a class="muted" href="' + esc(source) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>' : "";
}
function countdown(remaining) {
  if (remaining == null) return "";
  if (remaining < 0) return "מועד ההגשה חלף";
  const minutes = Math.ceil(remaining / 60000);
  const parts = [[Math.floor(minutes / 1440),"ימים"],[Math.floor(minutes % 1440 / 60),"שעות"],[minutes % 60,"דקות"]];
  return "נותרו " + (parts.slice(0,2).some(([n])=>n) ?
    parts.slice(0,2).filter(([n])=>n).map(([n,label])=>n + " " + label).join(" ו־") : minutes + " דקות");
}
function deadline(item, urgency) {
  if (activityTab(item) !== "tasks") return (item.submitted ? '<span class="pill good">הוגשה · לתרגול</span>' : "") + sourceLink(item.source);
  if (item.submitted) return '<span class="pill good">הוגשה</span>' + sourceLink(item.source);
  const due = effectiveDeadline(item);
  if (!due) return '<span class="pill warn">מועד לא מאומת</span>' + sourceLink(item.personalSource || item.source);
  const time = due.at == null ? " · שעה לא מאומתת" : " · " + due.time;
  return '<span class="pill good">' + (due.personal ? "מועד אישי · מילואים " : "הגשה ") +
    '<bdi>' + esc(short(due.date)) + '</bdi>' + esc(time) + '</span>' + sourceLink(due.source) +
    (urgency.remaining == null ? "" : '<span class="pill">' + countdown(urgency.remaining) + '</span>');
}
function entry(item, index, rows, manual=false) {
  const status = activityStatus(item);
  const done = status === "done";
  const urgency = urgencyFor(item,now);
  const plan = activityPlan(item);
  const minutes = activityMinutes(item);
  const isReview = activityTab(item) === "reviews";
  const sessionDate = activityTab(item) === "tasks" ? "" : activityDate(item);
  const id = esc(item.id);
  const canTransfer = item.type !== "task" && !isReview && done;
  return '<article class="entry ' + (done ? "done" : "") + '" data-row="' + id + '"' +
    '><input type="checkbox" data-done="' + id +
    '" aria-label="סימון השלמה: ' + esc(item.title) + '"' + (done ? " checked" : "") +
    (state.version === null ? " disabled" : "") + '><div><h3>' + esc(item.title) +
    '</h3><div class="meta"><span>' + courseNames[item.course] + ' · ' + activityTypes[activitySubtype(item)] +
    '</span><span class="pill">' + statuses[status] + '</span>' +
    (urgency.level ? '<span class="pill urgency-' + urgency.level + '">' + levels[urgency.level] +
      ' · ' + (urgency.manual ? "ידנית" : "אוטומטית") + '</span>' : "") +
    (urgency.overdue && urgency.manual ? '<span class="pill urgency-overdue">באיחור</span>' : "") +
    deadline(item,urgency) +
    (sessionDate ? '<span class="pill">מפגש <bdi>' + esc(short(sessionDate)) + '</bdi></span>' : "") +
    (plan ? '<span class="pill">' + (isReview ? "חזרה " : "עבודה ב־") + '<bdi>' +
      esc(short(plan) + (isReview && item.planTime ? " · " + item.planTime : "")) + '</bdi></span>' : "") +
    (minutes ? '<span class="pill">' + esc(minutes) + ' דק׳</span>' : "") +
    '</div></div><div class="entry-actions">' +
    (manual ? '<button class="quiet drag-handle" data-drag aria-label="גרירת פעילות" title="גרירת פעילות">⠿</button>' +
      '<button class="quiet" data-move="-1" aria-label="העלאה בסדר הידני"' + (index === 0 ? " disabled" : "") + '>מעלה</button>' +
      '<button class="quiet" data-move="1" aria-label="הורדה בסדר הידני"' + (index === rows.length-1 ? " disabled" : "") + '>מטה</button>' : "") +
    (canTransfer ? '<button class="quiet" data-review="' + id + '">העברה לחזרות</button>' : "") +
    '<button class="quiet" data-edit="' + id + '"' + (state.version === null ? " disabled" : "") + '>עריכה</button></div></article>';
}
function panel(title, text, body) {
  return '<section class="panel"><div class="sectionHead"><div><h2>' + title + '</h2><p class="muted">' + text + '</p></div></div>' + body + '</section>';
}
const empty = (message) => '<p class="empty">' + message + '</p>';
const severity = Object.keys(levels);
function urgencyRank(item) {
  const urgency = urgencyFor(item,now);
  return severity.indexOf(urgency.overdue ? "overdue" : urgency.level ?? "") + 1 || severity.length + 1;
}
function compareDeadline(a,b) {
  const first = effectiveDeadline(a);
  const second = effectiveDeadline(b);
  return (first?.date || "9999").localeCompare(second?.date || "9999") ||
    (first?.at ?? Infinity) - (second?.at ?? Infinity) || 0;
}
function comparePriority(a,b) {
  return urgencyRank(a) - urgencyRank(b) || compareDeadline(a,b) ||
    (activityPlan(a) || "9999").localeCompare(activityPlan(b) || "9999");
}
function listDate(item) {
  if (activityTab(item) === "tasks") return effectiveDeadline(item)?.date || activityPlan(item) || "";
  return activityTab(item) === "reviews" ? activityPlan(item) || activityDate(item) : activityDate(item) || activityPlan(item) || "";
}
function dateOrder(a,b,direction) {
  const first = listDate(a);
  const second = listDate(b);
  return Number(!first) - Number(!second) || first.localeCompare(second) * direction;
}
function matchesUrgency(item,value) {
  if (!value) return true;
  const urgency = urgencyFor(item,now);
  if (value === "unverified") return !item.submitted && !effectiveDeadline(item);
  if (value === "urgent") return !urgency.overdue && ["critical","high"].includes(urgency.level);
  if (value === "overdue") return !!urgency.overdue;
  return !urgency.overdue && urgency.level === value;
}
function manualOrder(view=tab) {
  const ids = items.filter(item=>activityTab(item) === view).map(item=>item.id);
  const saved = (preferences[view]?.order || []).filter(id=>ids.includes(id));
  return [...new Set([...saved,...ids])];
}
function renderList(filtered) {
  const {status,from,to,sort=defaultSort[tab]} = currentPreferences();
  const subset = filtered.filter(item=>{
    if (activityTab(item) !== tab) return false;
    const current = activityStatus(item);
    const date = listDate(item);
    return (!status || (status === "active" ? current !== "done" : status === current)) &&
      (!from || date && date >= from) && (!to || date && date <= to);
  });
  const order = manualOrder();
  const comparisons = {
    oldest:(a,b)=>dateOrder(a,b,1), newest:(a,b)=>dateOrder(a,b,-1),
    course:(a,b)=>courseNames[a.course].localeCompare(courseNames[b.course],"he"),
    type:(a,b)=>activityTypes[activitySubtype(a)].localeCompare(activityTypes[activitySubtype(b)],"he"),
    urgency:comparePriority, due:compareDeadline, manual:(a,b)=>order.indexOf(a.id)-order.indexOf(b.id)
  };
  subset.sort(comparisons[sort] || comparisons[defaultSort[tab]]);
  const labels = {tasks:"תאריכים מוצגים לפי המועד המאומת החל עליך.",catchup:"הרצאות, תרגולים ומעבדות.",
    reviews:"חומר שכבר למדת ואפשר לתכנן לו חזרה."};
  $("#content").innerHTML = panel(listTabs[tab],labels[tab],
    subset.map((item,index)=>entry(item,index,subset,sort==="manual")).join("") || empty("אין פעילויות להצגה לפי הסינון."));
}
function render() {
  const dates = week();
  const {course,type,urgency} = currentPreferences();
  const list = Object.hasOwn(listTabs,tab);
  const filtered = items.filter(item=>(!course || item.course === course) &&
    (!type || (list ? activitySubtype(item) : item.type) === type) && matchesUrgency(item,urgency));
  const hasWeek = Object.hasOwn(state.weeks,dates[0]);
  const weekLessons = state.weeks[dates[0]] || [];
  const timetable = weekLessons.filter(([, , , c, t]) => (!course || c === course) && (!type || t === type));
  const open = items.filter(item=>activityStatus(item) !== "done");
  const counts = Object.fromEntries(Object.keys(listTabs).map(view=>[view,open.filter(item=>activityTab(item)===view).length]));
  for (const view of Object.keys(listTabs)) {
    $('[data-tab="' + view + '"]').innerHTML = listTabs[view] + ' <span class="count" aria-label="פתוחים">' + counts[view] + '</span>';
  }
  const assignments = open.filter(item=>activityTab(item)==="tasks");
  const metrics = [
    [weekLessons.length,"מפגשים במערכת","schedule"],[counts.catchup,"השלמות פתוחות","catchup","active"],
    [counts.reviews,"חזרות פתוחות","reviews","active"],[counts.tasks,"מטלות פתוחות","tasks","active"],
    [assignments.filter(item=>matchesUrgency(item,"urgent")).length,"מטלות דחופות","tasks","active","urgent"],
    [assignments.filter(item=>matchesUrgency(item,"overdue")).length,"מטלות באיחור","tasks","active","overdue"],
    [assignments.filter(item=>matchesUrgency(item,"unverified")).length,"מטלות עם מועד לא מאומת","tasks","active","unverified"]
  ];
  $("#stats").innerHTML = metrics.map(([number,label,view,status="",urgency=""])=>
    '<button class="stat" data-view="'+view+'" data-status="'+status+'" data-urgency="'+urgency+'"><b>'+number+'</b><span>'+label+'</span></button>').join("");
  const weekNav = '<div class="sectionHead"><h2>שבוע <bdi>' + short(dates[0]) + '–' + short(dates[6]) +
    '</bdi></h2><div class="navweek"><button class="quiet" data-week="-1">הקודם</button><button class="quiet" data-week="0">השבוע</button><button class="quiet" data-week="1">הבא</button></div></div>';
  if (tab === "overview") {
    const candidates = filtered.filter(i=>activityStatus(i) !== "done");
    const selected = candidates.filter((i) => (effectiveDeadline(i)?.date || "9999") <= dates[6] || dates.includes(activityPlan(i))).sort(comparePriority);
    const unplanned = candidates.filter((i) => !activityPlan(i) && !selected.includes(i)).sort(comparePriority);
    const totals = dates.map((date,i) => {
      const classTime = timetable.filter(([day])=>day===i).reduce((sum,[,start,end])=>sum+timeMinutes(end)-timeMinutes(start),0);
      const planTime = candidates.filter((item)=>activityPlan(item)===date).reduce((sum,item)=>sum+Number(activityMinutes(item)||0),0);
      return [classTime,planTime];
    });
    const max = Math.max(60,...totals.map(([a,b])=>a+b));
    const bars = totals.map(([a,b],i)=>'<div class="barrow"><span>'+days[i]+'</span><div class="track" aria-hidden="true"><i style="width:'+a/max*100+'%"></i><em style="width:'+b/max*100+'%"></em></div><span title="שיעורים '+duration(a)+' · עבודה '+duration(b)+'"><bdi>'+duration(a+b)+'</bdi> שעות</span></div>').join("");
    $("#content").innerHTML = weekNav + '<div class="layout"><div>' +
      panel("סדרי עדיפויות","דדליינים מאומתים עד סוף השבוע שנבחר, כולל איחורים, ואחריהם פעילויות שתוכננו לשבוע.",
        selected.map(item=>entry(item)).join("") || empty("אין כרגע דדליינים מאומתים או פעילויות מתוכננות לשבוע הזה.")) +
      '<div style="margin-top:14px">' + panel("ממתינות לתכנון","אפשר לקבוע יום עבודה גם לפני אימות הדדליין.",
        unplanned.map(item=>entry(item)).join("") || empty("אין פעילויות פתוחות שממתינות לתכנון לפי הסינון.")) + '</div></div>' +
      panel("עומס לפי יום","שיעורים ופעילויות פתוחות עם משך משוער. שעות של מפגשים חופפים נספרות בנפרד.",'<div class="bars">'+bars+'</div><div class="legend"><span><i></i>שיעורים</span><span><i class="plan"></i>עבודה מתוכננת</span></div><p class="notice">שישי ושבת פנויים מעבודה כברירת מחדל. המפגשים בלוח הם להדגמה.</p>') + '</div>';
  } else if (tab === "schedule") {
    const grid = days.map((label,i) => {
      const dayLessons = timetable.filter(([day])=>day===i).sort((a,b)=>a[1].localeCompare(b[1]));
      const cards = dayLessons.map((row) => {
        const [,start,end,c,t,location] = row;
        const conflict = weekLessons.some(other => other !== row && other[0] === i && other[1] < end && start < other[2]);
        return '<div class="lesson" style="--course:'+courses[c][1]+'"><bdi class="time">'+start+'–'+end+
          '</bdi><b>'+courseNames[c]+'</b><span>'+types[t]+(location?' · '+esc(location):'')+'</span>'+
          (conflict?'<div><span class="pill warn">חופף למפגש אחר</span></div>':'')+'</div>';
      }).join("");
      return '<div class="day '+(i>=5?"weekend":"")+'"><h3>'+label+' <bdi class="muted">'+short(dates[i])+'</bdi></h3>' +
        (cards || '<p class="muted">אין מפגשים בתצוגה</p>')+'</div>';
    }).join("");
    $("#content").innerHTML = weekNav + panel("מערכת שעות לדוגמה","מפגשים לפי השבוע שנבחר. דחיפות חלה על מטלות והשלמות.",
      hasWeek ? '<div class="weekgrid">'+grid+'</div>' : empty("אין עדיין נתוני יומן לשבוע הזה."));
  } else if (tab === "updates") {
    const maintenancePosts = new Set([
      "calendar-2026-11-07", "cloud-2026-11-07", "google-tasks-2026-11-07", "catchup-2026-11-01"
    ]);
    const entries = state.updates.filter(update => !maintenancePosts.has(update.id)).map(update => '<article class="feed"><bdi class="muted">'+esc(short(update.date))+
      '</bdi><div><h3>'+esc(update.title)+'</h3><p>'+esc(update.body)+'</p>'+
      (/^https:\/\//i.test(update.url || "")?'<a class="muted" href="'+esc(update.url)+'" target="_blank" rel="noopener noreferrer">מקור</a>':'')+'</div></article>');
    $("#content").innerHTML = panel("עדכונים שוטפים","הודעות קורס ואירועים חשובים לקראת השבוע הקרוב.",
      entries.join("") || empty("אין עדכונים להצגה כרגע."));
  } else {
    renderList(filtered);
  }
}

function editorTypes(subtype) {
  const view = fields.category.value;
  fields.subtype.innerHTML = options(relevantTypes(view));
  fields.subtype.value = view === "tasks" ? "task" : "lecture";
  if (Object.hasOwn(relevantTypes(view),subtype)) fields.subtype.value = subtype;
  const isTask = view === "tasks";
  fields.urgency.innerHTML = options({critical:levels.critical,high:levels.high,normal:levels.normal,low:levels.low},
    isTask ? "אוטומטית לפי מועד ההגשה" : "");
  fields.urgency.value = isTask ? "" : "normal";
  $("#activityDateField").hidden = isTask;
  $("#officialDeadline").hidden = !isTask;
  $("#personalDeadline").hidden = !isTask;
  $("#submittedField").hidden = !isTask;
  $("#planTimeField").hidden = view !== "reviews";
  $("#planLabel").textContent = view === "reviews" ? "מועד חזרה מתוכנן" : "יום עבודה מתוכנן";
}
function showEditor(item) {
  editId = item?.id ?? null;
  editorVersion = state.version;
  form.reset();
  $("#formTitle").textContent = item ? "עריכת פעילות" : tab === "reviews" ? "הוספת חזרה" : "הוספת פעילות";
  $("#remove").hidden = !item;
  fields.category.value = item ? activityTab(item) : Object.hasOwn(listTabs,tab) ? tab : "tasks";
  fields.category.disabled = !!item?.reviewStatus;
  editorTypes(item ? activitySubtype(item) : controls.type.value);
  if (controls.course.value) fields.course.value = controls.course.value;
  if (item) {
    for (const field of ["title","course","due","dueTime","source","personalDue","personalTime","personalSource","planTime"]) {
      fields[field].value = item[field] ?? "";
    }
    fields.activityDate.value = activityDate(item);
    fields.status.value = activityStatus(item);
    fields.plan.value = activityPlan(item) ?? "";
    fields.minutes.value = activityMinutes(item) ?? "";
    fields.urgency.value = activityTab(item) === "tasks" ? item.manualUrgency || "" : item.manualUrgency || item.urgency;
    fields.verified.checked = !!item.verified;
    fields.personalVerified.checked = !!item.personalVerified;
    fields.submitted.checked = !!item.submitted;
  }
  updateForm();
  dialog.showModal();
}
function updateForm() {
  const day = dateOf(fields.plan.value).getUTCDay();
  const isTask = fields.category.value === "tasks";
  $("#weekend").hidden = day !== 5 && day !== 6;
  fields.due.required = isTask && fields.verified.checked;
  fields.source.required = isTask && fields.verified.checked;
  fields.personalDue.required = isTask && fields.personalVerified.checked;
  fields.personalSource.required = isTask && fields.personalVerified.checked;
}
function moveRow(source,target) {
  if (!source || !target || source === target) return;
  const order = manualOrder();
  const position = order.indexOf(target);
  if (position < 0 || !order.includes(source)) return;
  order.splice(order.indexOf(source),1);
  order.splice(position,0,source);
  savePreferences({...currentPreferences(),order});
  render();
}
$("#add").onclick = () => showEditor();
$("#close").onclick = () => dialog.close();
form.oninput = (event) => {
  const {name} = event.target;
  if (name === "category") editorTypes();
  if (name === "due" || name === "dueTime" || name === "source") fields.verified.checked = false;
  if (["personalDue","personalTime","personalSource"].includes(name)) fields.personalVerified.checked = false;
  updateForm();
};
for (const name of filterIds) controls[name].onchange = () => {
  savePreferences({...currentPreferences(),[name]:controls[name].value});
  render();
};
$("#reset").onclick = () => {
  savePreferences({sort:currentPreferences().sort,order:currentPreferences().order});
  showFilters();
  render();
};
$(".tabs").onclick = (event) => {
  const button = event.target.closest("[data-tab]");
  if (button) activateTab(button.dataset.tab);
};
$("#stats").onclick = (event) => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  const {view,status,urgency} = button.dataset;
  activateTab(view,{status,urgency});
  $('[data-tab="' + view + '"]').focus();
};
$("#content").onclick = async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const {edit,review,move,week:delta} = button.dataset;
  if (edit) showEditor(items.find(i=>i.id === edit));
  if (review) {
    const next = items.map(item=>item.id === review && item.type !== "task" && item.status === "done" && activityTab(item) === "catchup" ?
      {...item,category:"review",reviewStatus:"open",reviewPlan:"",reviewMinutes:""} : item);
    if (await save(next,"הפעילות הועברה לחזרות")) activateTab("reviews",{status:"active"});
  }
  if (move) {
    const row = button.closest("[data-row]");
    const target = move === "-1" ? row.previousElementSibling : row.nextElementSibling;
    moveRow(row.dataset.row,target?.dataset.row);
    [...$("#content").querySelectorAll("[data-row]")].find(element=>element.dataset.row === row.dataset.row)
      ?.querySelector('[data-move="' + move + '"]:enabled')?.focus();
  }
  if (delta !== undefined) {
    offset = Number(delta) ? offset + Number(delta) : 0;
    render();
  }
};
$("#content").onpointerdown = (event) => {
  const handle = event.target.closest("[data-drag]");
  if (!handle || !event.isPrimary || event.button !== 0) return;
  draggedId = handle.closest("[data-row]").dataset.row;
  handle.setPointerCapture(event.pointerId);
};
$("#content").onpointermove = (event) => {
  if (!draggedId || !event.isPrimary) return;
  const row = document.elementFromPoint(event.clientX,event.clientY)?.closest("[data-row]");
  dropTarget?.classList.remove("drop-target");
  dropTarget = row?.dataset.row !== draggedId ? row : null;
  dropTarget?.classList.add("drop-target");
};
$("#content").onpointerup = (event) => {
  if (!draggedId || !event.isPrimary) return;
  const source = draggedId;
  const target = dropTarget?.dataset.row;
  clearDrag();
  moveRow(source,target);
};
function clearDrag() {
  draggedId = null;
  dropTarget?.classList.remove("drop-target");
  dropTarget = null;
}
$("#content").onpointercancel = clearDrag;
$("#content").onlostpointercapture = clearDrag;
$("#content").onchange = (event) => {
  const id = event.target.dataset.done;
  if (!id || state.version === null) return;
  const status = event.target.checked ? "done" : "open";
  save(items.map(item=>item.id === id ?
    {...item,[item.reviewStatus ? "reviewStatus" : "status"]:status} : item),"הסטטוס עודכן");
};
form.onsubmit = async (event) => {
  event.preventDefault();
  const original = items.find(item=>item.id === editId);
  const view = fields.category.value;
  const title = fields.title.value.trim();
  const source = fields.source.value.trim();
  const personalSource = fields.personalSource.value.trim();
  const subtype = fields.subtype.value;
  if (!title || (fields.source.required && !source) || (fields.personalSource.required && !personalSource)) {
    notify("יש להזין שם פעילות ומקור רשמי בעת אימות.");
    return;
  }
  const id = editId ?? crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  const type = view === "tasks" ? "task" : view === "catchup" ? subtype :
    original?.type || (subtype === "practice" ? "task" : subtype);
  const item = {...original,id,title,source,type,course:fields.course.value,subtype,category:view === "reviews" ? "review" : "original",
    [original?.reviewStatus ? "reviewStatus" : "status"]:fields.status.value,
    [original?.reviewStatus ? "reviewPlan" : "plan"]:fields.plan.value,
    [original?.reviewStatus ? "reviewMinutes" : "minutes"]:fields.minutes.value};
  if (view === "tasks") Object.assign(item,{urgency:original?.urgency || "normal",manualUrgency:fields.urgency.value,
    due:fields.due.value,dueTime:fields.dueTime.value,verified:fields.verified.checked,submitted:fields.submitted.checked,
    personalDue:fields.personalDue.value,personalTime:fields.personalTime.value,personalSource,personalVerified:fields.personalVerified.checked});
  else Object.assign(item,{urgency:fields.urgency.value,activityDate:fields.activityDate.value,planTime:fields.planTime.value,
    verified:original?.verified || false});
  if (item.urgency === "critical") {
    item.urgency = "high";
    item.manualUrgency = "critical";
  } else if (view !== "tasks") item.manualUrgency = "";
  const next = editId ? items.map(i=>i.id===editId?item:i) : [...items,item];
  if (await save(next,"הפעילות נשמרה",editorVersion)) dialog.close();
};
$("#remove").onclick = async () => {
  if (confirm("למחוק את הפעילות?") && await save(items.filter(i=>i.id!==editId),"הפעילות נמחקה",editorVersion)) dialog.close();
};
activateTab(tab);
refresh();
function updateClock() {
  now = Date.now();
  if (!document.hidden && !dialog.open && !draggedId && !writing) {
    const active = document.activeElement;
    const row = active?.closest("[data-row]");
    const metric = active?.closest(".stat[data-view]");
    render();
    if (row) {
      const next = [...$("#content").querySelectorAll("[data-row]")].find(el=>el.dataset.row === row.dataset.row);
      const index = [...row.querySelectorAll("button,input,a")].indexOf(active);
      next?.querySelectorAll("button,input,a")[index]?.focus({preventScroll:true});
    } else if (metric) {
      [...$("#stats").children].find(el=>el.textContent.replace(/^\d+/,"") === metric.textContent.replace(/^\d+/,""))
        ?.focus({preventScroll:true});
    }
  }
}
document.addEventListener("visibilitychange",()=>{
  updateClock();
  refresh();
});
setInterval(updateClock,15000);
