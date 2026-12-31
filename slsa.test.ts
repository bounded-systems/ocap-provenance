// fromSLSA: the inverse of toSLSA, offered to verifiers, so it must refuse what it does not know.
import { describe, expect, test } from "bun:test";

import { BUILD_TYPES, fromSLSA, toSLSA, type SLSAStatement } from "./slsa.ts";
import { statement, type ChainLevel } from "./types.ts";

const sampleAt = (level: ChainLevel) =>
  statement([{ name: "artifact", digest: { sha256: "a".repeat(64) } }], {
    level,
    producer: { kind: "keeperd", id: "keeperd@v1" },
    image: { digest: { sha256: "b".repeat(64) } },
    capabilities: { workcell: "cell", doors: [{ name: "door" }], denied: [{ name: "other" }] },
    materials: [{ uri: "git+https://example.invalid/repo", digest: { sha1: "c".repeat(40) } }],
    links: [{ level: "image", digest: { sha256: "d".repeat(64) } }],
    metadata: { invocationId: "inv-1", startedOn: "2026-01-01T00:00:00Z" },
  });

// Serialize → parse, as a verifier would receive it.
const wire = (level: ChainLevel) => JSON.parse(JSON.stringify(toSLSA(sampleAt(level)))) as SLSAStatement;

describe("fromSLSA", () => {
  for (const level of ["image", "launch", "write"] as const) {
    test(`round-trips a ${level} statement`, () => {
      expect(fromSLSA(wire(level))).toEqual(sampleAt(level));
    });
  }

  test("refuses an unknown _type", () => {
    const s = { ...wire("write"), _type: "https://in-toto.io/Statement/v0.1" } as unknown as SLSAStatement;
    expect(() => fromSLSA(s)).toThrow(/_type/);
  });

  test("refuses an unknown predicateType", () => {
    const s = { ...wire("write"), predicateType: "https://slsa.dev/provenance/v0.2" } as unknown as SLSAStatement;
    expect(() => fromSLSA(s)).toThrow(/predicateType/);
  });

  test("refuses an unknown buildType", () => {
    const s = wire("write");
    s.predicate.buildDefinition.buildType = "https://example.invalid/buildTypes/other/v1";
    expect(() => fromSLSA(s)).toThrow(/buildType/);
  });

  test("still accepts every known buildType", () => {
    for (const buildType of Object.values(BUILD_TYPES)) {
      const s = wire("write");
      s.predicate.buildDefinition.buildType = buildType;
      expect(() => fromSLSA(s)).not.toThrow();
    }
  });

  test("names each known builder by its exact address", () => {
    const known = {
      "https://claude.ai/builders/nix-flake/v1": "nix-flake",
      "https://claude.ai/builders/keeperd/v1": "keeperd",
    } as const;
    for (const [id, kind] of Object.entries(known)) {
      const s = wire("write");
      s.predicate.runDetails.builder.id = id;
      expect(fromSLSA(s).predicate.producer).toEqual({ kind, id: "keeperd@v1" });
    }
  });

  for (const id of [
    "https://example.invalid/builders/other/v1",
    "https://example.invalid/builders/nix-flake/v1",
    "https://claude.ai/builders/nix-flake/v2",
    "",
  ]) {
    test(`refuses an unknown builder id ${JSON.stringify(id)}`, () => {
      const s = wire("write");
      s.predicate.runDetails.builder.id = id;
      expect(() => fromSLSA(s)).toThrow(`fromSLSA: unknown builder id ${JSON.stringify(id)}`);
    });
  }
});
