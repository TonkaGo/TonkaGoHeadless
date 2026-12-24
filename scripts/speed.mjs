import assert from "node:assert/strict";
import { Agent, get } from "node:http";
import { performance } from "node:perf_hooks";

// Fixed loopback fixture only, no configurable targets or credentials.
export async function speed(base, id, key, health, brickCount) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base));
  assert(Number.isSafeInteger(id) && id > 0);
  const url = base + "/b/headless/v1/api/documents/" + id;
  const agent = new Agent({ keepAlive: true, maxSockets: 8 });
  let payloadBytes = 0;
  function read() {
    const begin = performance.now();
    return new Promise((resolve, reject) => {
      const req = get(
        url,
        { agent, headers: { Authorization: "Bearer " + key } },
        (res) => {
          const chunks = [];
          res.on("error", reject);
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            try {
              const raw = Buffer.concat(chunks);
              if (res.statusCode === 200) {
                const doc = JSON.parse(raw);
                assert.equal(doc.id, id);
                assert.equal(doc.fields.headline.text, "Published");
                assert.equal(doc.bricks.length, brickCount);
                for (const [i, brick] of doc.bricks.entries()) {
                  assert.equal(brick.id, "section-" + i);
                  assert.equal(brick.fields.title, "Chapter " + (i + 1));
                  assert.equal(brick.fields.internal, undefined);
                  assert(brick.fields.text.length > 1000);
                }
                payloadBytes = raw.length;
              }
              resolve({
                status: res.statusCode,
                ms: performance.now() - begin,
              });
            } catch (err) {
              reject(err);
            }
          });
        },
      );
      req.setTimeout(5000, () => req.destroy(new Error("Timeout")));
      req.on("error", reject);
    });
  }
  const measurements = new Map();
  try {
    for (let i = 0; i < 4; i++)
      await Promise.all(Array.from({ length: 8 }, read));
    const stages =
      process.env.HEADLESS_SPEED_PROFILE === "eight"
        ? Array(9).fill(8)
        : [1, 4, 8, 4, 8, 1, 8, 1, 4];
    for (const parallel of stages) {
      const results = [];
      const begin = performance.now();
      await Promise.all(
        Array.from({ length: parallel }, async () => {
          for (let i = 0; i < 1600 / parallel; i++) results.push(await read());
        }),
      );
      const elapsed = performance.now() - begin;
      await health();
      const row = measurements.get(parallel) ?? {
        ms: 0,
        samples: [],
        statuses: {},
      };
      row.ms += elapsed;
      for (const { ms, status } of results) {
        row.statuses[status] = (row.statuses[status] || 0) + 1;
        if (status === 200) row.samples.push(ms);
      }
      measurements.set(parallel, row);
    }
    let total = 0,
      ok = 0;
    for (const [parallel, { ms, samples, statuses }] of measurements) {
      samples.sort((a, b) => a - b);
      const pct = (p) => samples[Math.ceil(samples.length * p) - 1];
      console.log(
        "Speed",
        JSON.stringify({
          parallel,
          ms,
          okPerSecond: (1000 * samples.length) / ms,
          p50: pct(0.5),
          p95: pct(0.95),
          p99: pct(0.99),
          statuses,
          payloadBytes,
        }),
      );
      total += ms;
      ok += samples.length;
    }
    console.log("Measured", ok, total, "ms");
    assert.equal(ok, 14400);
  } finally {
    agent.destroy();
  }
}
