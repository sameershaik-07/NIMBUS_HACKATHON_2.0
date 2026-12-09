import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/site/PageHeader";
import { DemoBar } from "../components/site/DemoBar";
import { DemoRecovery } from "../components/site/DemoRecovery";
import { QuestionBankSchema, type GameType, type OptionKey } from "../../../shared/types";
import { api, loadAdminJwt, saveAdminJwt } from "../lib/api";
import { cognitoLogin } from "../lib/auth";
import { sfx } from "../lib/sounds";
import { isMockMode } from "../lib/useAdminSnapshot";
import { mockApi } from "../lib/mock";

type BankQ = { text: string; options: Record<OptionKey, string>; correctOption: OptionKey };
type Tab = "create" | "bank";

const PRESETS: Record<string, BankQ[]> = {
  "AWS basics (quiz)": [
    { text: "Lambda bills by…", options: { A: "requests + GB-seconds", B: "servers", C: "months", D: "seats" }, correctOption: "A" },
    { text: "DynamoDB partition key…", options: { A: "sorts", B: "distributes data", C: "encrypts", D: "backs up" }, correctOption: "B" },
    { text: "AppSync Events publishers…", options: { A: "any client", B: "IAM (Lambda)", C: "nobody", D: "admins only" }, correctOption: "B" },
  ],
  "Tug sample (teams)": [
    { text: "1 + 1?", options: { A: "2", B: "3", C: "4", D: "5" }, correctOption: "A" },
    { text: "3 + 3?", options: { A: "6", B: "5", C: "7", D: "8" }, correctOption: "A" },
  ],
};

const CSV_TEMPLATE = `text,optionA,optionB,optionC,optionD,correct
"Lambda bills by…?","requests + GB-seconds","servers","months","seats",A
"2 + 2?","4","3","5","6",A
`;

function parseCsv(text: string): { rows: BankQ[]; errors: string[] } {
  const errors: string[] = [];
  const rows: BankQ[] = [];
  // Minimal CSV: handles quoted fields with commas and "" escapes.
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      record.push(field);
      field = "";
    } else if (c === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else if (c === "\r") {
      /* skip */
    } else {
      field += c;
    }
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const data = records.filter((r) => r.some((x) => x.trim() !== ""));
  if (data.length === 0) return { rows, errors: ["CSV is empty."] };
  const header = data[0].map((h) => h.trim().toLowerCase());
  const need = ["text", "optiona", "optionb", "optionc", "optiond", "correct"];
  const missing = need.filter((n, i) => header[i] !== n);
  if (missing.length > 0) {
    return { rows, errors: [`Header must be: text,optionA,optionB,optionC,optionD,correct — bad column(s): ${missing.join(", ")}`] };
  }
  data.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (r.length < 6) {
      errors.push(`Row ${line}: expected 6 columns, got ${r.length}.`);
      return;
    }
    const correct = r[5].trim().toUpperCase();
    if (!["A", "B", "C", "D"].includes(correct)) {
      errors.push(`Row ${line}: correct must be A/B/C/D, got "${r[5].trim()}".`);
      return;
    }
    rows.push({
      text: r[0].trim(),
      options: { A: r[1].trim(), B: r[2].trim(), C: r[3].trim(), D: r[4].trim() },
      correctOption: correct as OptionKey,
    });
  });
  return { rows, errors };
}

export function Admin() {
  const nav = useNavigate();
  const [jwt, setJwt] = useState<string | null>(() => loadAdminJwt());
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [tab, setTab] = useState<Tab>("create");
  const [gameType, setGameType] = useState<GameType>("LIVE_QUIZ");
  const [teamSize, setTeamSize] = useState(5);
  const [timeLimit, setTimeLimit] = useState(60);
  const [bankText, setBankText] = useState(JSON.stringify(PRESETS["AWS basics (quiz)"], null, 2));
  const [bankErrors, setBankErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function login(): Promise<void> {
    setErr("");
    setBusy(true);
    try {
      if (isMockMode()) {
        saveAdminJwt("MOCK-ADMIN");
        setJwt("MOCK-ADMIN");
      } else {
        const token = await cognitoLogin(user, pass);
        saveAdminJwt(token);
        setJwt(token);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  }

  function validateBank(): BankQ[] | null {
    try {
      const parsed: unknown = JSON.parse(bankText);
      const res = QuestionBankSchema.safeParse(parsed);
      if (!res.success) {
        setBankErrors(res.error.issues.map((i) => `${i.path.join(".") || "bank"}: ${i.message}`));
        return null;
      }
      setBankErrors([]);
      return res.data as BankQ[];
    } catch {
      setBankErrors(["Bank is not valid JSON — or upload a CSV file below."]);
      return null;
    }
  }

  function onFile(file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      if (/\.json$/i.test(file.name)) {
        setBankText(text);
        setBankErrors([]);
      } else {
        const { rows, errors } = parseCsv(text);
        setBankErrors(errors);
        if (rows.length > 0) setBankText(JSON.stringify(rows, null, 2));
      }
    };
    reader.readAsText(file);
  }

  function downloadTemplate(): void {
    const blob = new Blob([CSV_TEMPLATE], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nimbus-bank-template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function create(): Promise<void> {
    if (!jwt) return;
    const questions = validateBank();
    if (!questions) {
      setTab("bank");
      return;
    }
    setErr("");
    setBusy(true);
    sfx.tap();
    try {
      if (isMockMode()) {
        const { roomCode } = mockApi.createRoom(gameType, timeLimit);
        nav(`/admin/room/${roomCode}?mock=1`);
        return;
      }
      const res = await api.createRoom({ jwt, gameType, questions, timeLimitSec: gameType === "LIVE_QUIZ" ? timeLimit : undefined });
      nav(`/admin/room/${res.roomCode}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't create the room — check the bank JSON.");
    } finally {
      setBusy(false);
    }
  }

  if (!jwt) {
    return (
      <main className="wrap-admin">
        <PageHeader
          mode="Host"
          right={
            <Link className="nav-login" to="/">
              View site
            </Link>
          }
        />
        <p className="section-kicker">Projector access</p>
        <h1>Admin console</h1>
        <DemoBar context="Can't reach the live backend to sign in" />
        <form
          className="card"
          style={{ maxWidth: 440, marginTop: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <label htmlFor="au">Admin username</label>
          <input id="au" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" />
          <label htmlFor="ap">Password</label>
          <input id="ap" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" />
          <div style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </div>
          {err && <p role="alert">{err}</p>}
          {err && <DemoRecovery message={err} />}
        </form>
      </main>
    );
  }

  return (
    <main className="wrap-admin">
      <PageHeader
        mode="Host"
        right={
          <Link className="nav-login" to="/">
            View site
          </Link>
        }
      />
      <p className="section-kicker">New game</p>
      <h1>New room</h1>
      <DemoBar context="Can't reach the live backend to create rooms" />
      <div className="tabbar" role="tablist" aria-label="Room setup">
        {(["create", "bank"] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            type="button"
            className={`tab ${tab === t ? "tab-on" : ""}`}
            onClick={() => setTab(t)}
          >
            {t === "create" ? "Create" : "Bank"}
          </button>
        ))}
      </div>

      {tab === "create" && (
        <div className="card">
          <label>Game</label>
          <div className="opt-grid controls-grid">
            <button
              type="button"
              className={`opt ${gameType === "LIVE_QUIZ" ? "opt-picked" : ""}`}
              onClick={() => {
                setGameType("LIVE_QUIZ");
                setBankText(JSON.stringify(PRESETS["AWS basics (quiz)"], null, 2));
                setBankErrors([]);
              }}
            >
              Live Quiz
            </button>
            <button
              type="button"
              className={`opt ${gameType === "TUG_OF_WAR" ? "opt-picked" : ""}`}
              onClick={() => {
                setGameType("TUG_OF_WAR");
                setBankText(JSON.stringify(PRESETS["Tug sample (teams)"], null, 2));
                setBankErrors([]);
              }}
            >
              Tug of War
            </button>
          </div>
          {gameType === "LIVE_QUIZ" && (
            <>
              <label htmlFor="tl">Seconds per question</label>
              <input id="tl" type="number" value={timeLimit} min={10} max={600} onChange={(e) => setTimeLimit(Number(e.target.value))} />
            </>
          )}
          {gameType === "TUG_OF_WAR" && (
            <>
              <label htmlFor="ts">Target players per team (server cap: 5)</label>
              <input id="ts" type="number" value={teamSize} min={1} max={5} onChange={(e) => setTeamSize(Math.max(1, Math.min(5, Number(e.target.value))))} />
              <p className="muted">Rooms fill to {teamSize} per side; the server enforces the 5-player cap.</p>
            </>
          )}
          <div style={{ marginTop: 12 }}>
            <button className="btn" type="button" onClick={() => void create()} disabled={busy}>
              {busy ? "Creating…" : "Create room"}
            </button>
          </div>
          {err && <p role="alert">{err}</p>}
          {err && <DemoRecovery message={err} />}
        </div>
      )}

      {tab === "bank" && (
        <div className="card">
          <h2>Question bank</h2>
          <div className="opt-grid controls-grid">
            <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>
              CSV template
            </button>
            <label className="btn btn-secondary" style={{ textAlign: "center", cursor: "pointer" }}>
              Upload CSV / JSON
              <input
                type="file"
                accept=".csv,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onFile(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="opt-grid controls-grid" style={{ marginTop: 8 }}>
            {Object.keys(PRESETS).map((name) => (
              <button
                key={name}
                type="button"
                className="opt"
                onClick={() => {
                  setBankText(JSON.stringify(PRESETS[name], null, 2));
                  setBankErrors([]);
                }}
              >
                Load preset: {name}
              </button>
            ))}
          </div>
          <label htmlFor="bank">Questions (JSON)</label>
          <textarea
            id="bank"
            value={bankText}
            onChange={(e) => setBankText(e.target.value)}
            rows={12}
            style={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace", fontSize: 13 }}
          />
          {bankErrors.length > 0 && (
            <ul role="alert">
              {bankErrors.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
          <div style={{ marginTop: 12 }}>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                const ok = validateBank();
                if (ok) setTab("create");
              }}
            >
              Validate & back to Create
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
