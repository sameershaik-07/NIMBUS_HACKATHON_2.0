import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  FileJson,
  ListChecks,
  LogOut,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { PageHeader } from "../components/site/PageHeader";
import { Character, TEAMS, avatarSrc } from "../components/art/Characters";
import {
  QuestionBankSchema,
  type GameType,
  type OptionKey,
  type UnsupportedBrowserPolicy,
} from "../../../shared/types";
import { ApiError, api, clearAdminJwt, loadAdminJwt } from "../lib/api";
import {
  adminNameFromJwt,
  cognitoLogin,
  completeNewPassword,
  confirmPasswordReset,
  getValidAdminJwt,
  requestPasswordReset,
  saveAdminSession,
  signOutAdmin,
} from "../lib/auth";
import { isCognitoConfigured } from "../lib/config";
import { sfx } from "../lib/sounds";
import { forgetRoom, listRecentRooms, rememberRoom } from "../lib/rooms";

type BankQuestion = { text: string; options: Record<OptionKey, string>; correctOption: OptionKey };

interface PasswordInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  label: string;
  placeholder?: string;
  minLength?: number;
  required?: boolean;
}

/** Password field with a show/hide toggle; each instance keeps its own visibility state. */
function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  label,
  placeholder,
  minLength,
  required,
}: PasswordInputProps) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="password-wrap">
        <input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          minLength={minLength}
          required={required}
        />
        <button
          type="button"
          className="password-toggle"
          aria-pressed={show}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          title={show ? "Hide password" : "Show password"}
          onClick={() => setShow((current) => !current)}
        >
          {show ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
        </button>
      </span>
    </div>
  );
}

const QUIZ_PRESET: BankQuestion[] = [
  {
    text: "Which AWS service publishes NIMBUS Arena events?",
    options: { A: "Lambda", B: "S3", C: "AppSync Events", D: "IAM" },
    correctOption: "C",
  },
  {
    text: "Lambda bills by…",
    options: { A: "requests + GB-seconds", B: "servers", C: "months", D: "seats" },
    correctOption: "A",
  },
  {
    text: "Where does quiz speed scoring get its clock?",
    options: { A: "The phone", B: "API Gateway timeEpoch", C: "JavaScript Date", D: "The projector" },
    correctOption: "B",
  },
];

const TUG_PRESET: BankQuestion[] = [
  {
    text: "What is 7 × 6?",
    options: { A: "36", B: "42", C: "48", D: "54" },
    correctOption: "B",
  },
  {
    text: "Which planet is closest to the Sun?",
    options: { A: "Venus", B: "Mars", C: "Mercury", D: "Earth" },
    correctOption: "C",
  },
  {
    text: "How many players fit on one rope team?",
    options: { A: "3", B: "4", C: "5", D: "8" },
    correctOption: "C",
  },
];

const CSV_TEMPLATE = `text,optionA,optionB,optionC,optionD,correct
"What is 7 x 6?","36","42","48","54",B
"Which planet is closest to the Sun?","Venus","Mars","Mercury","Earth",C
`;

function parseCsv(text: string): { rows: BankQuestion[]; errors: string[] } {
  const errors: string[] = [];
  const rows: BankQuestion[] = [];
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
    } else if (char === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const data = records.filter((row) => row.some((cell) => cell.trim() !== ""));
  if (data.length === 0) return { rows, errors: ["That CSV is empty."] };
  const header = data[0].map((cell) => cell.trim().toLowerCase());
  const expected = ["text", "optiona", "optionb", "optionc", "optiond", "correct"];
  if (expected.some((name, index) => header[index] !== name)) {
    return {
      rows,
      errors: ["Header must be: text,optionA,optionB,optionC,optionD,correct"],
    };
  }

  data.slice(1).forEach((row, index) => {
    const line = index + 2;
    if (row.length < 6) {
      errors.push(`Row ${line}: expected 6 columns, got ${row.length}.`);
      return;
    }
    const correct = row[5].trim().toUpperCase();
    if (!["A", "B", "C", "D"].includes(correct)) {
      errors.push(`Row ${line}: correct must be A, B, C or D.`);
      return;
    }
    rows.push({
      text: row[0].trim(),
      options: { A: row[1].trim(), B: row[2].trim(), C: row[3].trim(), D: row[4].trim() },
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
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "new-password" | "reset-request" | "reset-confirm">("login");
  const [challengeSession, setChallengeSession] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [gameType, setGameType] = useState<GameType>("LIVE_QUIZ");
  const [unsupportedBrowserPolicy, setUnsupportedBrowserPolicy] =
    useState<UnsupportedBrowserPolicy>("ALLOW");
  const [timeLimit, setTimeLimit] = useState(60);
  const [points, setPoints] = useState(10);
  const [bankText, setBankText] = useState(() => JSON.stringify(QUIZ_PRESET, null, 2));
  const [bankErrors, setBankErrors] = useState<string[]>([]);
  const [rooms, setRooms] = useState(() => listRecentRooms());
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const token = await getValidAdminJwt();
      if (!active) return;
      if (token) setJwt(token);
      else if (jwt) {
        clearAdminJwt();
        setJwt(null);
        setAuthNotice("Your host session ended. Sign in again to continue.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [jwt]);

  useEffect(() => {
    const onSessionChange = (event: Event) => {
      const token = (event as CustomEvent<string | null>).detail;
      setJwt(token);
    };
    window.addEventListener("nimbus:admin-session", onSessionChange);
    return () => window.removeEventListener("nimbus:admin-session", onSessionChange);
  }, []);

  async function login(): Promise<void> {
    setErr("");
    setBusy("login");
    try {
      const result = await cognitoLogin(user, pass);
      if (result.kind === "new-password-required") {
        setChallengeSession(result.challengeSession);
        setAuthMode("new-password");
        setAuthNotice("Your temporary password was accepted. Set a new password to finish signing in.");
        return;
      }
      saveAdminSession(result.session);
      setJwt(result.session.idToken);
      setAuthNotice("");
      sfx.tap();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setBusy("");
    }
  }

  async function setFirstPassword(): Promise<void> {
    if (newPass !== confirmPass) {
      setErr("The new passwords do not match.");
      return;
    }
    setErr("");
    setBusy("new-password");
    try {
      const session = await completeNewPassword(user, newPass, challengeSession);
      saveAdminSession(session);
      setJwt(session.idToken);
      setPass("");
      setNewPass("");
      setConfirmPass("");
      setChallengeSession("");
      setAuthNotice("");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Couldn't update the password.");
    } finally {
      setBusy("");
    }
  }

  async function sendResetCode(): Promise<void> {
    setErr("");
    setAuthNotice("");
    setBusy("reset-request");
    try {
      await requestPasswordReset(user);
      setAuthMode("reset-confirm");
      setAuthNotice("If the account can be recovered, Cognito sent a code to its verified email address.");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Couldn't request a password reset.");
    } finally {
      setBusy("");
    }
  }

  async function resetPassword(): Promise<void> {
    if (newPass !== confirmPass) {
      setErr("The new passwords do not match.");
      return;
    }
    setErr("");
    setBusy("reset-confirm");
    try {
      await confirmPasswordReset(user, resetCode, newPass);
      setAuthMode("login");
      setPass("");
      setNewPass("");
      setConfirmPass("");
      setResetCode("");
      setAuthNotice("Password updated. Sign in with your new password.");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Couldn't reset the password.");
    } finally {
      setBusy("");
    }
  }

  function logout(): void {
    void signOutAdmin();
    setJwt(null);
    setErr("");
    nav("/");
  }

  function validateBank(): BankQuestion[] | null {
    try {
      const parsed: unknown = JSON.parse(bankText);
      const result = QuestionBankSchema.safeParse(parsed);
      if (!result.success) {
        setBankErrors(result.error.issues.map((issue) => `${issue.path.join(".") || "bank"}: ${issue.message}`));
        return null;
      }
      setBankErrors([]);
      return result.data;
    } catch {
      setBankErrors(["This is not valid JSON. Upload a CSV or fix the brackets."]);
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
        return;
      }
      const { rows, errors } = parseCsv(text);
      setBankErrors(errors);
      // Never install a truncated bank: invalid rows must be fixed in the file
      // and re-uploaded (FR-03 rejects partial banks).
      if (errors.length === 0 && rows.length > 0) setBankText(JSON.stringify(rows, null, 2));
    };
    reader.readAsText(file);
  }

  function downloadTemplate(): void {
    const blob = new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "nimbus-question-bank.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function create(): Promise<void> {
    if (!jwt) return;
    const questions = validateBank();
    if (!questions) return;
    setErr("");
    setBusy("create");
    sfx.tap();
    try {
      const response = await api.createRoom({
        jwt,
        gameType,
        questions,
        ...(gameType === "LIVE_QUIZ"
          ? { timeLimitSec: timeLimit, unsupportedBrowserPolicy }
          : { pointsPerQuestion: points }),
      });
      const roomCode = response.roomCode;
      const questionCount = response.questionCount;
      rememberRoom({ code: roomCode, gameType, questionCount, joinUrl: response.joinUrl });
      nav(`/admin/room/${roomCode}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearAdminJwt();
        setJwt(null);
        setErr("Your host session expired. Sign in again — the room was not created.");
      } else {
        setErr(error instanceof Error ? error.message : "Couldn't create the room.");
      }
    } finally {
      setBusy("");
    }
  }

  if (!jwt) {
    const canLogin = isCognitoConfigured();
    return (
      <main className="wrap-admin admin-page">
        <PageHeader mode="Host" right={<Link className="nav-login" to="/">View site</Link>} />
        <div className="admin-login-grid">
          <section className="admin-login-copy">
            <p className="eyebrow">Projector access</p>
            <h1>Run the room.</h1>
            <p className="lede">
              Sign in to open a room, load a question bank, and control the projector. Players never
              need an account — the room code is their ticket.
            </p>
            <div className="admin-login-scene" aria-hidden="true">
              <img
                src="/admin-tug-duel.png"
                alt=""
                className="admin-login-duel"
                width={1600}
                height={800}
                loading="eager"
                decoding="async"
                draggable={false}
              />
            </div>
            <ul className="admin-login-facts">
              <li>AppSync broadcasts every score to the room.</li>
              <li>Answer keys stay on this screen until lock.</li>
              <li>Reconnect-safe: refresh and the room is still here.</li>
            </ul>
          </section>

          <section className="admin-login-card panel">
            <div className="admin-login-head">
              <ShieldCheck size={22} aria-hidden="true" />
              <div>
                <h2>Host sign in</h2>
                <p>Use the Cognito admin account for this deployment.</p>
              </div>
            </div>
            {canLogin ? (
              <form
                key={authMode}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (authMode === "login") void login();
                  else if (authMode === "new-password") void setFirstPassword();
                  else if (authMode === "reset-request") void sendResetCode();
                  else void resetPassword();
                }}
              >
                {authMode !== "new-password" && <div className="field">
                  <label htmlFor="admin-user">Username</label>
                  <input
                    id="admin-user"
                    value={user}
                    onChange={(event) => setUser(event.target.value)}
                    autoComplete="username"
                    placeholder="host"
                    required
                    disabled={authMode === "reset-confirm"}
                  />
                </div>}
                {authMode === "login" && <PasswordInput
                  id="admin-pass"
                  label="Password"
                  value={pass}
                  onChange={setPass}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  required
                />}
                {authMode === "reset-confirm" && <div className="field">
                  <label htmlFor="reset-code">Email verification code</label>
                  <input id="reset-code" value={resetCode} onChange={(event) => setResetCode(event.target.value)} autoComplete="one-time-code" inputMode="numeric" required />
                </div>}
                {(authMode === "new-password" || authMode === "reset-confirm") && <>
                  <PasswordInput id="new-pass" label="New password" value={newPass} onChange={setNewPass} autoComplete="new-password" minLength={8} required />
                  <PasswordInput id="confirm-pass" label="Confirm new password" value={confirmPass} onChange={setConfirmPass} autoComplete="new-password" minLength={8} required />
                </>}
                <button className="btn btn-block btn-lg" type="submit" disabled={!!busy}>
                  {busy === "login" ? "Signing in…" : busy === "new-password" ? "Updating password…" : busy === "reset-request" ? "Sending code…" : busy === "reset-confirm" ? "Updating password…" : authMode === "login" ? "Sign in" : authMode === "reset-request" ? "Send reset code" : authMode === "reset-confirm" ? "Reset password" : "Set password"}
                  {!busy && <ArrowRight size={18} aria-hidden="true" />}
                </button>
                {authMode === "login" && <button className="auth-text-button" type="button" disabled={!!busy} onClick={() => { setAuthMode("reset-request"); setErr(""); setAuthNotice(""); }}>Forgot password?</button>}
                {authMode === "reset-request" && <button className="auth-text-button" type="button" disabled={!!busy} onClick={() => { setAuthMode("login"); setErr(""); }}>Back to sign in</button>}
                {authMode === "reset-confirm" && <button className="auth-text-button" type="button" disabled={!!busy} onClick={() => { setAuthMode("reset-request"); setResetCode(""); setErr(""); }}>Request another code</button>}
                {authMode === "new-password" && <button className="auth-text-button" type="button" disabled={!!busy} onClick={() => { setAuthMode("login"); setChallengeSession(""); setNewPass(""); setConfirmPass(""); setErr(""); }}>Back to sign in</button>}
                {authNotice && <p className="auth-notice" role="status">{authNotice}</p>}
                {err && <p className="form-error" role="alert">{err}</p>}
              </form>
            ) : (
              <div className="notice notice-gold" role="status">
                This build has no Cognito client configured. Set the deployment&apos;s Cognito client
                ID and rebuild to enable host sign-in.
              </div>
            )}
          </section>
        </div>
      </main>
    );
  }

  const bankCount = (() => {
    try {
      const parsed: unknown = JSON.parse(bankText);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  })();

  return (
    <main className="wrap-admin admin-page">
      <PageHeader
        mode="Host console"
        right={
          <div className="admin-account">
            <span className="admin-account-name">{adminNameFromJwt(jwt)}</span>
            <button className="nav-login" type="button" onClick={logout}>
              <LogOut size={14} aria-hidden="true" /> Sign out
            </button>
          </div>
        }
      />

      <header className="admin-head">
        <div>
          <p className="eyebrow">Host desk</p>
          <h1>Run the room.</h1>
          <p className="lede">
            Create a room, load the bank, and keep the projector open. Everything else happens on the
            players&apos; phones.
          </p>
        </div>
        <div className="admin-head-badge">
          <ListChecks size={18} aria-hidden="true" />
          <span>
            Live arena · {rooms.length} room{rooms.length === 1 ? "" : "s"} on this device
          </span>
        </div>
      </header>

      <div className="admin-grid">
        <section className="admin-create panel">
          <ol className="setup-steps">
            <li className="setup-step">
              <span className="setup-num">01</span>
              <div className="setup-body">
                <h2>Pick the game</h2>
                <div className="game-switch" role="radiogroup" aria-label="Game type">
                  <button
                    type="button"
                    className={`game-switch-option ${gameType === "LIVE_QUIZ" ? "is-picked" : ""}`}
                    aria-pressed={gameType === "LIVE_QUIZ"}
                    onClick={() => {
                      setGameType("LIVE_QUIZ");
                      setBankText(JSON.stringify(QUIZ_PRESET, null, 2));
                      setBankErrors([]);
                    }}
                  >
                    <span className="game-switch-icon">?</span>
                    <span>
                      <strong>Live Quiz</strong>
                      <small>Everyone solo · speed scored</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`game-switch-option ${gameType === "TUG_OF_WAR" ? "is-picked" : ""}`}
                    aria-pressed={gameType === "TUG_OF_WAR"}
                    onClick={() => {
                      setGameType("TUG_OF_WAR");
                      setBankText(JSON.stringify(TUG_PRESET, null, 2));
                      setBankErrors([]);
                    }}
                  >
                    <span className="game-switch-icon">↔</span>
                    <span>
                      <strong>Tug of War</strong>
                      <small>Two teams · five a side</small>
                    </span>
                  </button>
                </div>

                <div className="setup-fields">
                  {gameType === "LIVE_QUIZ" ? (
                    <>
                      <div className="field">
                        <label htmlFor="time-limit">Seconds per question</label>
                        <input
                          id="time-limit"
                          type="number"
                          min={10}
                          max={600}
                          value={timeLimit}
                          onChange={(event) =>
                            setTimeLimit(Math.max(10, Math.min(600, Number(event.target.value) || 10)))
                          }
                        />
                        <span className="field-hint">The server deadline, not a phone timer. 10–600 seconds.</span>
                      </div>
                      <div className="field">
                        <label htmlFor="unsupported-browser">Phones that can&apos;t go fullscreen</label>
                        <select
                          id="unsupported-browser"
                          value={unsupportedBrowserPolicy}
                          onChange={(event) =>
                            setUnsupportedBrowserPolicy(
                              event.target.value === "BLOCK" ? "BLOCK" : "ALLOW",
                            )
                          }
                        >
                          <option value="ALLOW">Allow them to play</option>
                          <option value="BLOCK">Block them from joining</option>
                        </select>
                        <span className="field-hint">
                          Applies to browsers without the Fullscreen API, such as iPhone Safari.
                          Supported browsers always run the fullscreen rule.
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="field">
                      <label htmlFor="points">Points per correct pull</label>
                      <input
                        id="points"
                        type="number"
                        min={1}
                        max={100}
                        value={points}
                        onChange={(event) =>
                          setPoints(Math.max(1, Math.min(100, Number(event.target.value) || 1)))
                        }
                      />
                      <span className="field-hint">One correct answer moves the rope four units at the default 10.</span>
                    </div>
                  )}
                  {gameType === "LIVE_QUIZ" ? (
                    <div className="team-cap-note">
                      <span className="team-cap-avatars">
                        <img src={avatarSrc("A")} alt="" />
                        <img src={avatarSrc("B")} alt="" />
                      </span>
                      <span>
                        Fullscreen rule: leaving fullscreen 3 times removes that player from the
                        live and final results.
                      </span>
                    </div>
                  ) : (
                    <div className="team-cap-note">
                      <span className="team-cap-avatars">
                        <img src={avatarSrc("A")} alt="" />
                        <img src={avatarSrc("B")} alt="" />
                      </span>
                      <span>Teams are capped at 5 players per side by the server.</span>
                    </div>
                  )}
                </div>
              </div>
            </li>

            <li className="setup-step">
              <span className="setup-num">02</span>
              <div className="setup-body">
                <div className="setup-title-row">
                  <div>
                    <h2>Load the question bank</h2>
                    <p>Paste JSON, upload a CSV/JSON file, or use a preset. The bank never goes to a phone before it is needed.</p>
                  </div>
                  <span className={`bank-count ${bankCount > 0 ? "has-questions" : ""}`}>
                    {bankCount} question{bankCount === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="bank-actions">
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload size={15} aria-hidden="true" /> Upload CSV / JSON
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".csv,.json,application/json,text/csv"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) onFile(file);
                      event.target.value = "";
                    }}
                  />
                  <button className="btn btn-secondary btn-sm" type="button" onClick={downloadTemplate}>
                    <Download size={15} aria-hidden="true" /> CSV template
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => {
                      setBankText(JSON.stringify(gameType === "LIVE_QUIZ" ? QUIZ_PRESET : TUG_PRESET, null, 2));
                      setBankErrors([]);
                    }}
                  >
                    <FileJson size={15} aria-hidden="true" /> Reset to preset
                  </button>
                </div>

                <div className="field">
                  <label htmlFor="bank">Questions (JSON)</label>
                  <textarea
                    id="bank"
                    value={bankText}
                    onChange={(event) => {
                      setBankText(event.target.value);
                      setBankErrors([]);
                    }}
                    spellCheck={false}
                    rows={13}
                  />
                </div>

                {bankErrors.length > 0 && (
                  <ul className="bank-errors" role="alert">
                    {bankErrors.slice(0, 6).map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                )}

                <div className="bank-preview">
                  <span className="bank-preview-label">First look</span>
                  {(() => {
                    try {
                      const parsed: unknown = JSON.parse(bankText);
                      if (!Array.isArray(parsed)) return <span className="muted">No questions parsed.</span>;
                      return parsed.slice(0, 3).map((item, index) => {
                        const question = item as Partial<BankQuestion>;
                        return (
                          <span key={index} className="bank-preview-row">
                            <b>Q{index + 1}</b>
                            <span>{typeof question.text === "string" ? question.text : "Untitled question"}</span>
                            <em>key {question.correctOption ?? "?"}</em>
                          </span>
                        );
                      });
                    } catch {
                      return <span className="muted">Fix the JSON to see a preview.</span>;
                    }
                  })()}
                </div>
              </div>
            </li>

            <li className="setup-step">
              <span className="setup-num">03</span>
              <div className="setup-body setup-create">
                <div>
                  <h2>Open the room</h2>
                  <p>
                    You&apos;ll get a six-character code and a QR code. Share it, wait for the lobby, then start.
                  </p>
                </div>
                <button className="btn btn-lg" type="button" onClick={() => void create()} disabled={!!busy}>
                  {busy === "create" ? "Opening the room…" : "Create room"}
                  {busy !== "create" && <ArrowRight size={18} aria-hidden="true" />}
                </button>
              </div>
            </li>
          </ol>
          {err && <p className="form-error" role="alert">{err}</p>}
        </section>

        <aside className="admin-side">
          <section className="admin-side-card">
            <div className="admin-side-head">
              <h2>Your rooms</h2>
              <span>{rooms.length}</span>
            </div>
            {rooms.length === 0 ? (
              <p className="admin-side-empty">Rooms you create on this device show up here for a quick return.</p>
            ) : (
              <ul className="room-list">
                {rooms.map((room) => (
                  <li key={room.code}>
                    <Link to={`/admin/room/${room.code}`} className="room-list-link">
                      <span className={`room-list-type ${room.gameType === "TUG_OF_WAR" ? "is-tug" : "is-quiz"}`}>
                        {room.gameType === "TUG_OF_WAR" ? "Tug" : "Quiz"}
                      </span>
                      <span className="room-list-code">{room.code}</span>
                      <span className="room-list-meta">{room.questionCount} Q</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      className="room-list-remove"
                      title="Remove from this device"
                      aria-label={`Remove room ${room.code} from this device`}
                      onClick={() => {
                        forgetRoom(room.code);
                        setRooms(listRecentRooms());
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="admin-side-card admin-side-note">
            <p className="eyebrow">Host checklist</p>
            <ul>
              <li>Put the projector on the Lobby tab before players arrive.</li>
              <li>Keep the host screen signed in — the API validates the token on every action.</li>
              <li>Use “Finish now” if a room needs to end early; the final board still lands.</li>
            </ul>
            <div className="admin-tip-mascots" aria-hidden="true">
              <Character team="A" pose="idle" />
              <span>Rally &amp; Scout approve this message.</span>
              <Character team="B" pose="idle" />
            </div>
          </section>

          <section className="admin-side-card admin-side-teams">
            <p className="eyebrow">The two sides</p>
            <div className="admin-team-row">
              <img src={avatarSrc("A")} alt="" />
              <div>
                <strong>{TEAMS.A.name}</strong>
                <span>{TEAMS.A.mascot} · red corner</span>
              </div>
            </div>
            <div className="admin-team-row">
              <img src={avatarSrc("B")} alt="" />
              <div>
                <strong>{TEAMS.B.name}</strong>
                <span>{TEAMS.B.mascot} · blue corner</span>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
