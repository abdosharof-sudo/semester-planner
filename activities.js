const activityTypes = {
  lecture:"הרצאה", tutorial:"תרגול", lab:"מעבדה",
  work:"עבודה", task:"מטלה", quiz:"בוחן", exam:"בחינה", practice:"תרגול עצמאי"
};
const activityLevels = {
  overdue:"באיחור", critical:"דחופה מאוד", high:"גבוהה", normal:"רגילה", low:"נמוכה"
};
const israelClock = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Jerusalem", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});
const dayMilliseconds = 86400000;
const deadlineTimestamps = new Map();
const reserveIds = new Set(["programming-1","programming-2","programming-3","programming-4","programming-5"]);
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function activitySubtype(item) {
  if (item.subtype) return item.subtype;
  if (item.type !== "task") return item.type;
  const title = item.title;
  if (item.category === "review") {
    if (/הרצאה|מצגת/.test(title)) return "lecture";
    if (/מעבדה/.test(title)) return "lab";
    if (/תרגול/.test(title) && !/^תרגול רשות/.test(title)) return "tutorial";
    return "practice";
  }
  if (/בחינה|מבחן|\bexam\b/i.test(title)) return "exam";
  if (/בוחן|\bquiz\b/i.test(title)) return "quiz";
  if (/עבוד[הת]|\bHW\d*\b/i.test(title)) return "work";
  return "task";
}

function normalizeActivity(item) {
  let next = item;
  const submitted = item.submitted ?? /\(הוגש[^)]*(?:תפתור|תרגול)/.test(item.title);
  if (submitted && item.submitted === undefined) next = {...next,submitted:true};
  if (!item.category && (item.id.startsWith("review-") ||
      /^(?:חזרה(?:\s+(?:מהירה|ממוקדת))?\s*[—–:-]|תרגול רשות:)/.test(item.title) ||
      (submitted && item.status !== "done"))) {
    next = {...next,category:"review"};
  }
  if (reserveIds.has(item.id) && item.personalDue === undefined && item.verified && item.due) {
    next = {...next,personalDue:item.due,personalTime:item.dueTime || "",
      personalSource:item.source,personalVerified:true};
  }
  return next;
}
function activityTab(item) {
  return item.category === "review" ? "reviews" : item.type === "task" ? "tasks" : "catchup";
}
function activityStatus(item) {
  return item.category === "review" ? item.reviewStatus || item.status : item.status;
}
function activityPlan(item) {
  return item.reviewStatus ? item.reviewPlan : item.plan;
}
function activityMinutes(item) {
  return item.reviewStatus ? item.reviewMinutes : item.minutes;
}
function activityDate(item) {
  if (item.activityDate !== undefined) return item.activityDate;
  const idDate = item.id.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  if (idDate) return idDate;
  const dates = [...item.title.matchAll(/(?:\b|\()([0-3]?\d)\.(10|11|12)(?![\d.])/g)];
  if (dates.length !== 1) return "";
  const [,day,month] = dates[0];
  return Number(day) >= 1 && Number(day) <= 31 ? "2026-" + month + "-" + day.padStart(2,"0") : "";
}

function localTimeAsUtc(timestamp) {
  const parts = Object.fromEntries(israelClock.formatToParts(timestamp).map(({type,value})=>[type,value]));
  return Date.parse(parts.year + "-" + parts.month + "-" + parts.day +
    "T" + parts.hour + ":" + parts.minute + ":00Z");
}
function israelDeadline(date,time) {
  if (!isoDatePattern.test(date || "") || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time || "")) return null;
  const key = date + "T" + time;
  if (deadlineTimestamps.has(key)) return deadlineTimestamps.get(key);
  const wall = Date.parse(date + "T" + time + ":00Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0,10) !== date) return null;
  // Test both offsets around the timestamp to cover Israel's clock changes.
  const matches = [wall - dayMilliseconds, wall + dayMilliseconds]
    .map(probe => wall - (localTimeAsUtc(probe) - probe))
    .filter(candidate => localTimeAsUtc(candidate) === wall);
  const timestamp = matches.length ? Math.max(...matches) : null;
  deadlineTimestamps.set(key,timestamp);
  return timestamp;
}
function effectiveDeadline(item) {
  if (activityTab(item) !== "tasks" || item.submitted) return null;
  const personal = !!item.personalDue;
  const date = personal ? item.personalDue : item.due;
  const time = personal ? item.personalTime : item.dueTime;
  const source = personal ? item.personalSource : item.source;
  const verified = personal ? item.personalVerified : item.verified;
  if (!verified || !isoDatePattern.test(date || "")) return null;
  return {date,time,source,personal,at:israelDeadline(date,time)};
}
function urgencyFor(item, now) {
  if (activityStatus(item) === "done" || (activityTab(item) === "tasks" && item.submitted)) return {};
  if (activityTab(item) !== "tasks") return {level:item.manualUrgency || item.urgency,manual:true};
  const at = effectiveDeadline(item)?.at;
  const remaining = at == null ? null : at - now;
  let automatic;
  if (remaining != null) {
    if (remaining < 0) automatic = "overdue";
    else if (remaining < 2 * dayMilliseconds) automatic = "critical";
    else if (remaining < 4 * dayMilliseconds) automatic = "high";
    else if (remaining <= 7 * dayMilliseconds) automatic = "normal";
    else automatic = "low";
  }
  return {level:item.manualUrgency || automatic, manual:!!item.manualUrgency,
    overdue:automatic === "overdue", remaining};
}
