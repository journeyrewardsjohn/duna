import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelHiggsfieldJob,
  checkHiggsfieldCredentials,
  createHiggsfieldImage,
  createHiggsfieldVideo,
  getHiggsfieldJob,
  uploadHiggsfieldReference,
} from "./higgsfield";

const KEY = "fake-key-id-NOT-REAL:fake-secret-NOT-REAL-000000";
const REQUEST_ID = "d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff";
const queued = {
  status: "queued",
  request_id: REQUEST_ID,
  status_url: `https://api.higgsfield.ai/requests/${REQUEST_ID}/status`,
  cancel_url: `https://api.higgsfield.ai/requests/${REQUEST_ID}/cancel`,
};

type FetchMock = ReturnType<
  typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>
>;
const call = (mock: FetchMock, index: number) => {
  const [url, init] = mock.mock.calls[index]!;
  return {
    url,
    init: init ?? {},
    body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
  };
};

// No database here: the settings resolve from the server setting alone.
beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("HF_API_BASE_URL", "");
  vi.stubEnv("HF_CREDENTIALS", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Higgsfield API client", () => {
  it("copies a reference to a signed upload URL without the API key and returns its public URL", async () => {
    const fetchMock: FetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          public_url: "https://cdn.example.test/input/reference.png",
          upload_url: "https://storage.example.test/signed",
          content_type: "image/png",
          upload_headers: {
            "Content-Type": "image/png",
            "x-amz-tagging": "retention=temporary",
          },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      uploadHiggsfieldReference("https://example.test/reference.png"),
    ).resolves.toBe("https://cdn.example.test/input/reference.png");

    const slot = call(fetchMock, 1);
    expect(slot.url).toBe(
      "https://api.higgsfield.ai/files/generate-upload-url",
    );
    expect(slot.body).toEqual({ content_type: "image/png" });
    expect(slot.init.headers).toMatchObject({ Authorization: `Key ${KEY}` });

    const put = call(fetchMock, 2);
    expect(put.url).toBe("https://storage.example.test/signed");
    expect(put.init).toMatchObject({
      method: "PUT",
      credentials: "omit",
      headers: {
        "Content-Type": "image/png",
        "x-amz-tagging": "retention=temporary",
      },
    });
    expect(JSON.stringify(put.init.headers)).not.toContain(KEY);
  });

  it("submits an image with references, an idempotency key and the Key scheme", async () => {
    const fetchMock: FetchMock = vi.fn(async () => Response.json(queued));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createHiggsfieldImage({
        prompt: "A calm beach court at golden hour",
        referenceUrls: ["https://cdn.example.test/input/logo.png"],
        aspectRatio: "16:9",
        resolution: "1k",
        idempotencyKey: "card-1-frame",
      }),
    ).resolves.toEqual({
      id: REQUEST_ID,
      status: "queued",
      resultUrl: undefined,
      failureReason: undefined,
    });

    const submit = call(fetchMock, 0);
    expect(submit.url).toBe(
      "https://api.higgsfield.ai/marketing-studio/image/flare",
    );
    expect(submit.init).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Key ${KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "card-1-frame",
      },
    });
    expect(submit.body).toEqual({
      prompt: "A calm beach court at golden hour",
      image_urls: ["https://cdn.example.test/input/logo.png"],
      aspect_ratio: "16:9",
      resolution: "1k",
      quality: "high",
      enhance_prompt: false,
    });
  });

  it("strips a pasted 'Key ' prefix from the server setting", async () => {
    vi.stubEnv("HF_CREDENTIALS", `Key ${KEY}`);
    const fetchMock: FetchMock = vi.fn(async () => Response.json(queued));
    vi.stubGlobal("fetch", fetchMock);
    await getHiggsfieldJob(REQUEST_ID);
    expect(call(fetchMock, 0).init.headers).toMatchObject({
      Authorization: `Key ${KEY}`,
    });
  });

  it("asks Seedance for a silent loop that starts and ends on the same frame", async () => {
    const fetchMock: FetchMock = vi.fn(async () => Response.json(queued));
    vi.stubGlobal("fetch", fetchMock);
    const frame = "https://cdn.example.test/frame.png";

    await createHiggsfieldVideo({
      model: "bytedance/seedance-2.0/image-to-video",
      prompt: "Slow light over the sand",
      startImageUrl: frame,
      endImageUrl: frame,
      durationSeconds: 4,
      resolution: "720p",
      idempotencyKey: "card-1-loop",
    });

    const submit = call(fetchMock, 0);
    expect(submit.url).toBe(
      "https://api.higgsfield.ai/bytedance/seedance-2.0/image-to-video",
    );
    expect(submit.body).toEqual({
      prompt: "Slow light over the sand",
      image_url: frame,
      end_image_url: frame,
      duration: 4,
      resolution: "720p",
      generate_audio: false,
    });
  });

  it("maps the loop onto Kling O3's first and last frame with sound off", async () => {
    const fetchMock: FetchMock = vi.fn(async () => Response.json(queued));
    vi.stubGlobal("fetch", fetchMock);
    const frame = "https://cdn.example.test/frame.png";

    await createHiggsfieldVideo({
      model: "kling-video/o3/first-last-frame",
      prompt: "Slow light over the sand",
      startImageUrl: frame,
      endImageUrl: frame,
      durationSeconds: 4,
      resolution: "720p",
    });

    expect(call(fetchMock, 0).body).toEqual({
      prompt: "Slow light over the sand",
      first_frame_url: frame,
      last_frame_url: frame,
      duration: 4,
      sound: "off",
    });
  });

  it("reads a completed image, a completed video and an nsfw refusal", async () => {
    const fetchMock: FetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          ...queued,
          status: "completed",
          images: [{ url: "https://cdn.example.test/out.png" }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...queued,
          status: "completed",
          video: { url: "https://cdn.example.test/out.mp4" },
        }),
      )
      .mockResolvedValueOnce(Response.json({ ...queued, status: "nsfw" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getHiggsfieldJob(REQUEST_ID)).resolves.toMatchObject({
      status: "completed",
      resultUrl: "https://cdn.example.test/out.png",
    });
    await expect(getHiggsfieldJob(REQUEST_ID)).resolves.toMatchObject({
      status: "completed",
      resultUrl: "https://cdn.example.test/out.mp4",
    });
    await expect(getHiggsfieldJob(REQUEST_ID)).resolves.toMatchObject({
      status: "nsfw",
      failureReason: "The content check refused this request.",
    });
    expect(call(fetchMock, 0).url).toBe(
      `https://api.higgsfield.ai/requests/${REQUEST_ID}/status`,
    );
  });

  it("sends cancel to the service and reports when the request had already started", async () => {
    const fetchMock: FetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        Response.json({ detail: "Already started" }, { status: 400 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(cancelHiggsfieldJob(REQUEST_ID)).resolves.toBe(true);
    await expect(cancelHiggsfieldJob(REQUEST_ID)).resolves.toBe(false);
    expect(call(fetchMock, 0)).toMatchObject({
      url: `https://api.higgsfield.ai/requests/${REQUEST_ID}/cancel`,
      init: { method: "POST" },
    });
  });

  it("says the key was refused without echoing it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ detail: "Invalid credentials" }, { status: 401 }),
      ),
    );
    const failure = getHiggsfieldJob(REQUEST_ID);
    await expect(failure).rejects.toThrow("refused the saved API key");
    await expect(failure).rejects.not.toThrow(KEY);
  });

  it("is not configured without a key", async () => {
    vi.stubEnv("HF_CREDENTIALS", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(getHiggsfieldJob(REQUEST_ID)).rejects.toThrow(
      "not configured",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("checking a key with the video service", () => {
  const credentials = {
    apiUrl: "https://service.example.test",
    apiKey: KEY,
  };

  it.each([
    [401, "rejected"],
    [403, "accepted"],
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

  it("makes one read-only status request to the service's own address and follows no redirect", async () => {
    const fetchMock = vi.fn<
      (url: string, init: RequestInit) => Promise<Response>
    >(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await checkHiggsfieldCredentials(credentials);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "https://service.example.test/requests/00000000-0000-4000-8000-000000000000/status",
    );
    expect(init).toMatchObject({
      method: "GET",
      redirect: "error",
      headers: { Authorization: `Key ${KEY}` },
    });
    expect(init.body).toBeUndefined();
  });

  it("says nothing can be said when the service does not answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(checkHiggsfieldCredentials(credentials)).resolves.toBe(
      "unreachable",
    );
  });
});
