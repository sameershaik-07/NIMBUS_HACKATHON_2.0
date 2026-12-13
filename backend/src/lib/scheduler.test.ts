import { afterEach, describe, expect, it, vi } from "vitest";

const scheduler = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("@aws-sdk/client-scheduler", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-scheduler")>();
  return { ...actual, SchedulerClient: class { send = scheduler.send; } };
});

async function load() {
  vi.resetModules();
  vi.stubEnv("SCHEDULER_ROLE_ARN", "arn:aws:iam::1:role/scheduler");
  vi.stubEnv("LOCK_FN_ARN", "arn:aws:lambda:ap-south-1:1:function:lock");
  return import("./scheduler.js");
}

describe("scheduleLock deadline expression", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("rounds the deadline up so the one-shot never fires before it", async () => {
    const { scheduleLock } = await load();
    scheduler.send.mockResolvedValue({});
    await scheduleLock("ABC234", 0, Date.parse("2026-12-13T10:00:00.750Z"));
    const input = scheduler.send.mock.calls[0][0] as { input: { ScheduleExpression: string } };
    expect(input.input.ScheduleExpression).toBe("at(2026-12-13T10:00:01)");
  });

  it("keeps an exact-second deadline unchanged", async () => {
    const { scheduleLock } = await load();
    scheduler.send.mockResolvedValue({});
    await scheduleLock("ABC234", 0, Date.parse("2026-12-13T10:00:01.000Z"));
    const input = scheduler.send.mock.calls[0][0] as { input: { ScheduleExpression: string } };
    expect(input.input.ScheduleExpression).toBe("at(2026-12-13T10:00:01)");
  });

  it("does not report a duplicate schedule name as a failure", async () => {
    const { scheduleLock } = await load();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    scheduler.send.mockRejectedValue(Object.assign(new Error("already exists"), { name: "ConflictException" }));
    await expect(scheduleLock("ABC234", 0, Date.parse("2026-12-13T10:00:01.000Z"))).resolves.toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  });
});
