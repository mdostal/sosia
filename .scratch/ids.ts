import os from "node:os"; import fs from "node:fs"; import path from "node:path";
import { makeDemo } from "../src/demo.ts"; import { openTwin } from "../src/home.ts";
const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ids-")), "t");
makeDemo({ home }); const db = openTwin(home);
console.log(db.prepare("SELECT id, target, source_kind, passage FROM career_evidence").all());
console.log(db.prepare("SELECT id, kind, name FROM career_nodes").all());
console.log(db.prepare("SELECT link, text FROM find_index WHERE kind='recording'").all());
