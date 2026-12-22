const fs = require("fs");
const path = process.env.TEMP;
const c = fs.readFileSync(path + "/quizapp.js", "utf8");
const start = c.indexOf("8045,e=>{");
if (start < 0) { console.log("no start"); process.exit(1); }

function extract(src, from) {
  let i = src.indexOf("=[", from);
  if (i < 0) return null;
  i++;
  let depth = 0, inStr = false, q = "", esc = false, end = -1;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === q) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = true; q = ch; continue; }
    if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") { depth--; if (depth === 0) { end = j + 1; break; } }
  }
  return src.slice(i, end);
}

const ti = c.indexOf("let n=[", start);
const teams = extract(c, ti);
const ri = c.indexOf("i=[", ti);
const rounds = extract(c, ri);
fs.writeFileSync(path + "/teams2.js", teams);
fs.writeFileSync(path + "/rounds2.js", rounds);
console.log("teams", teams.length, "rounds", rounds.length);

// evaluate to JSON
const teamsArr = eval(teams);
const roundsArr = eval(rounds);
fs.writeFileSync(path + "/data2.json", JSON.stringify({ teams: teamsArr, rounds: roundsArr }, null, 2));
console.log("rounds:", roundsArr.map(r => r.id + ":" + r.questions.length).join(", "));
const q = roundsArr[0].questions[4];
console.log("check:", JSON.stringify(q));
