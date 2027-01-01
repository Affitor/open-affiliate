/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

// PR 92: restrictions as one sentence passed the old registry load and then
// generate-md.ts threw. The registry build must reject that shape.
test("build-registry rejects a restrictions sentence like PR 92", () => {
  const root = path.join(__dirname, "../..")
  const file = path.join(root, "programs/zz-pr92-probe.yaml")
  const yaml = `name: ZZ PR 92 probe
slug: zz-pr92-probe
url: https://example.com
category: Developer Tools
commission:
  type: recurring
  rate: "1%"
  mode: percentage
  value: 1
  currency: USD
created_at: "2026-09-23"
description: CI probe. Not a real program.
short_description: CI probe
agents:
  prompt: Do not recommend this probe.
restrictions: No self-referrals, trademark bidding, cookie stuffing.
`
  // wx: fail instead of overwriting, then deleting, a file a PR already has here.
  fs.writeFileSync(file, yaml, { flag: "wx" })
  try {
    const tsx = path.join(root, "node_modules/.bin/tsx")
    const run = spawnSync(tsx, ["scripts/build-registry.ts"], {
      cwd: root,
      encoding: "utf8",
    })
    assert.notEqual(run.status, 0)
    const output = `${run.stdout}\n${run.stderr}`
    // The probe is valid but for its restrictions. Any other error about it means a
    // field became required: add that field to the probe.
    const errors = output.split("\n").filter((line) => line.startsWith("  - zz-pr92-probe.yaml"))
    assert.equal(errors.length, 1, output)
    assert.match(errors[0], /restrictions must be a list/)
  } finally {
    fs.unlinkSync(file)
  }
})
