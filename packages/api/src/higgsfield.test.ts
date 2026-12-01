import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkHiggsfieldCredentials,
  createHiggsfieldImage,
  createHiggsfieldVideo,
  getHiggsfieldJob,
  uploadHiggsfieldReference,
} from "./higgsfield";

// No database here: the settings resolve from the server settings alone.
beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Higgsfield artwork provider", () => {
  it("uploads a Duna-owned reference and confirms it before generation", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "test-token");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "test-workspace");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: "00000000-0000-4000-8000-000000000001",
          upload_url: "https://uploads.example.test/reference.jpg",
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ accepted: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      uploadHiggsfieldReference("https://example.test/reference.jpg"),
    ).resolves.toBe("00000000-0000-4000-8000-000000000001");

    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
      "/developer/v2alpha/media?type=image",
    );
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
    });
    expect(String(fetchMock.mock.calls[3]?.[0])).toContain(
      "/developer/v2alpha/media/00000000-0000-4000-8000-000000000001/confirm?type=image",
    );
  });

  it("submits and retrieves an image job through the developer API", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "test-token");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "test-workspace");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          id: "00000000-0000-4000-8000-000000000011",
          status: "queued",
          job_type: "gpt_image_2",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: "00000000-0000-4000-8000-000000000011",
          status: "completed",
          job_type: "gpt_image_2",
          result_url: "https://cdn.example.test/poster.png",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createHiggsfieldImage({
        jobType: "gpt_image_2",
        prompt: "A beach-volleyball profile hero.",
        imageReferenceIds: ["00000000-0000-4000-8000-000000000001"],
        aspectRatio: "16:9",
        resolution: "2k",
        quality: "high",
      }),
    ).resolves.toMatchObject({ status: "queued", jobType: "gpt_image_2" });
    await expect(
      getHiggsfieldJob("00000000-0000-4000-8000-000000000011"),
    ).resolves.toMatchObject({
      status: "completed",
      resultUrl: "https://cdn.example.test/poster.png",
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "/developer/v2alpha/images/gpt_image_2/generations",
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      params: {
        prompt: "A beach-volleyball profile hero.",
        aspect_ratio: "16:9",
        resolution: "2k",
        quality: "high",
        image_references: [
          {
            id: "00000000-0000-4000-8000-000000000001",
            type: "media_input",
          },
        ],
      },
    });
  });

  it("asks for a loop by giving the same frame as the start and the end", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "test-token");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "test-workspace");
    const fetchMock = vi.fn().mockResolvedValueOnce(
      Response.json({
        id: "00000000-0000-4000-8000-000000000021",
        job_type: "seedance1_5",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createHiggsfieldVideo({
        jobType: "seedance1_5",
        prompt: "A calm loop.",
        startImageId: "frame-1",
        endImageId: "frame-1",
        aspectRatio: "16:9",
        durationSeconds: 4,
        resolution: "720p",
        idempotencyKey: "request-1-loop",
      }),
    ).resolves.toMatchObject({ status: "queued", jobType: "seedance1_5" });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain(
      "/developer/v2alpha/videos/seedance1_5/generations",
    );
    expect(init.headers).toMatchObject({ "Idempotency-Key": "request-1-loop" });
    expect(JSON.parse(String(init.body))).toEqual({
      params: {
        prompt: "A calm loop.",
        aspect_ratio: "16:9",
        duration: 4,
        resolution: "720p",
        with_sound: false,
        start_image: { id: "frame-1", type: "media_input" },
        end_image: { id: "frame-1", type: "media_input" },
      },
    });
  });

  it("refuses a model name that is not a model name before calling anyone", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "test-token");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "test-workspace");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      createHiggsfieldVideo({
        jobType: "../jobs",
        prompt: "x",
        startImageId: "a",
        aspectRatio: "16:9",
        durationSeconds: 4,
        resolution: "720p",
      }),
    ).rejects.toThrow("The video model name is not valid.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("checking credentials with the video service", () => {
  const credentials = {
    apiUrl: "https://service.example.test/fnf",
    token: "fake-token-NOT-REAL-0000000000000000",
    workspaceId: "fake-workspace-NOT-REAL",
  };

  it.each([
    [401, "rejected"],
    [403, "rejected"],
    [404, "accepted"],
    [200, "accepted"],
    [429, "unreachable"],
    [500, "unreachable"],
    [503, "unreachable"],
  ] as const)("reads HTTP %i as %s", async (status, outcome) => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ detail: "x" }), { status }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(checkHiggsfieldCredentials(credentials)).resolves.toBe(
      outcome,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("makes one read-only request to the service's own address and follows no redirect", async () => {
    const fetchMock = vi.fn<
      (url: string, init: RequestInit) => Promise<Response>
    >(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await checkHiggsfieldCredentials(credentials);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "https://service.example.test/fnf/developer/v2alpha/jobs/00000000-0000-4000-8000-000000000000",
    );
    expect(init).toMatchObject({
      method: "GET",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "hf-workspace-id": credentials.workspaceId,
      },
    });
    expect(init.body).toBeUndefined();
  });

  it("says nothing can be said when the service does not answer, without the credentials in an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error(`network down ${credentials.token}`);
      }),
    );
    await expect(checkHiggsfieldCredentials(credentials)).resolves.toBe(
      "unreachable",
    );
  });
});
