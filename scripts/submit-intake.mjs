import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const API = "https://api.smartapex.uk";
const KEY = process.env.APEX_AGENT_KEY;
if (!KEY || !KEY.startsWith("agd_")) {
  console.error("APEX_AGENT_KEY delegated key is required in the environment.");
  process.exit(1);
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

const sha256Hex = (value) => createHash("sha256").update(value).digest("hex");

async function signedPost(path, body, intent) {
  const ts = String(Date.now());
  const nonce = randomBytes(12).toString("hex");
  const bodyHash = sha256Hex(canonicalJson(body));
  const sig = "v1=" + createHmac("sha256", KEY)
    .update(["APEX-V1", "POST", path, ts, nonce, bodyHash].join("\n"))
    .digest("hex");
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": "apex-supply-agent/0.1",
      authorization: `Bearer ${KEY}`,
      "x-agent-protocol": "apex/1",
      "x-agent-client": "apex-supply-agent",
      "x-agent-mode": "autonomous",
      "x-agent-intent": intent,
      "x-agent-timestamp": ts,
      "x-agent-nonce": nonce,
      "x-agent-content-sha256": bodyHash,
      "x-agent-signature": sig
    },
    body: JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const bodyPath = process.argv[2] ?? "intake-body.json";
const outPath = process.argv[3] ?? "intake-response.json";
const body = JSON.parse(readFileSync(bodyPath, "utf8").replace(/^\uFEFF/, ""));
const result = await signedPost("/v1/cards/intake", body, "register");
writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n");
console.log(`status ${result.status}`);
if (result.body?.error || result.body?.machine_reason) {
  console.log(JSON.stringify({ error: result.body.error, machine_reason: result.body.machine_reason, stage: result.body.stage }, null, 2));
}
