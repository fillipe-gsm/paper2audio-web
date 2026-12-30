import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../../site/assets/js/app/api.js";
import { isTerminal, pollJob } from "../../site/assets/js/app/poll.js";

function job(status, overrides = {}) {
  return {
    job_id: "job_test",
    status,
    progress: 0,
    retry_after_seconds: 1,
    ...overrides,
  };
}

describe("pollJob", () => {
  it("follows job responses until a terminal status", async () => {
    const responses = [
      job("queued", { retry_after_seconds: 0.05 }),
      job("running", { retry_after_seconds: 1 }),
      job("succeeded", { retry_after_seconds: null, progress: 1 }),
    ];
    const delays = [];
    const updates = [];

    const result = await pollJob("job_test", {
      getJob: async () => responses.shift(),
      onUpdate: (value) => updates.push(value.status),
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
    });

    expect(result.status).toBe("succeeded");
    expect(updates).toEqual(["queued", "running", "succeeded"]);
    expect(delays).toEqual([500, 1000]);
  });

  it("uses the server's retry interval when it is larger than the floor", async () => {
    const delays = [];
    const responses = [
      job("queued", { retry_after_seconds: 3 }),
      job("succeeded", { retry_after_seconds: null }),
    ];

    await pollJob("job_test", {
      getJob: async () => responses.shift(),
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
    });

    expect(delays).toEqual([3000]);
  });

  it("backs off on a retryable transport error", async () => {
    const delays = [];
    let calls = 0;

    const result = await pollJob("job_test", {
      getJob: async () => {
        calls += 1;
        if (calls === 1) {
          throw new ApiError("offline", {
            code: "network_error",
            retryable: true,
            retryAfterSeconds: 2,
          });
        }
        return job("succeeded", { retry_after_seconds: null });
      },
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
    });

    expect(result.status).toBe("succeeded");
    expect(delays).toEqual([3000]);
  });

  it("does not retry a 404", async () => {
    const sleep = vi.fn();

    await expect(
      pollJob("job_test", {
        getJob: async () => {
          throw new ApiError("missing", { status: 404, code: "job_not_found" });
        },
        sleep,
      }),
    ).rejects.toMatchObject({ status: 404 });

    expect(sleep).not.toHaveBeenCalled();
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      pollJob("job_test", {
        getJob: async () => job("queued"),
        signal: controller.signal,
        sleep: async () => {},
      }),
    ).rejects.toThrow("Polling cancelled");
  });
});

describe("isTerminal", () => {
  it("knows the terminal statuses", () => {
    expect(isTerminal("queued")).toBe(false);
    expect(isTerminal("running")).toBe(false);
    expect(isTerminal("succeeded")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
    expect(isTerminal("cancelled")).toBe(true);
  });
});
