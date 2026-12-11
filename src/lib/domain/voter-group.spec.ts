import { describe, expect, test } from "vitest";
import {
  parseVoterGroups,
  rolesOfGroups,
  toggleVoterGroup,
  voterGroupsParam,
  withVoterGroups,
} from "./voter-group";

describe("parseVoterGroups", () => {
  test("defaults to attendees", () => {
    expect(parseVoterGroups(null)).toEqual(["attendee"]);
    expect(parseVoterGroups("")).toEqual(["attendee"]);
    expect(parseVoterGroups("nonsense,admin")).toEqual(["attendee"]);
  });

  test("keeps known groups in canonical order, ignoring junk", () => {
    expect(parseVoterGroups("helper,x,attendee")).toEqual([
      "attendee",
      "helper",
    ]);
  });
});

describe("voterGroupsParam", () => {
  test("omits the default selection", () => {
    expect(voterGroupsParam(["attendee"])).toBeNull();
  });

  test("lists other selections in canonical order", () => {
    expect(voterGroupsParam(["helper", "staff"])).toBe("staff,helper");
    expect(voterGroupsParam(["staff"])).toBe("staff");
  });
});

describe("toggleVoterGroup", () => {
  test("adds and removes groups", () => {
    expect(toggleVoterGroup(["attendee"], "staff")).toEqual([
      "attendee",
      "staff",
    ]);
    expect(toggleVoterGroup(["attendee", "staff"], "attendee")).toEqual([
      "staff",
    ]);
  });

  test("never turns the last group off", () => {
    expect(toggleVoterGroup(["staff"], "staff")).toEqual(["staff"]);
  });
});

describe("rolesOfGroups", () => {
  test("admins count with staff", () => {
    expect(rolesOfGroups(["staff"])).toEqual(["staff", "admin"]);
    expect(rolesOfGroups(["attendee", "helper"])).toEqual([
      "attendee",
      "helper",
    ]);
  });
});

describe("withVoterGroups", () => {
  test("appends the selection unless it is the default", () => {
    expect(withVoterGroups("/stats", ["attendee"])).toBe("/stats");
    expect(withVoterGroups("/stats", ["staff", "helper"])).toBe(
      "/stats?g=staff,helper",
    );
  });
});
