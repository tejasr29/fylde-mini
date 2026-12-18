import { describe, expect, it } from "vitest";
import { nextDispatchDate } from "../src/lib/dispatch";

const XMAS = [
  "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28",
  "2026-12-31", "2027-01-01", "2027-01-02",
];

describe("nextDispatchDate (Part 2)", () => {
  it("same day when approved on a weekday morning (winter, GMT)", () => {
    expect(nextDispatchDate(new Date("2027-01-11T09:00:00Z"))).toBe("2027-01-11");
  });
  it("next day when approved in the afternoon", () => {
    expect(nextDispatchDate(new Date("2027-01-11T12:30:00Z"))).toBe("2027-01-12");
  });
  it("Friday afternoon goes out on Monday", () => {
    expect(nextDispatchDate(new Date("2027-01-15T13:00:00Z"))).toBe("2027-01-18");
  });
  it("weekend approvals go out on Monday", () => {
    expect(nextDispatchDate(new Date("2027-01-16T09:00:00Z"))).toBe("2027-01-18");
  });
  it("skips closure dates", () => {
    expect(nextDispatchDate(new Date("2026-12-22T13:00:00Z"), XMAS)).toBe("2026-12-29");
  });

  describe("my extra cases", () => {
    it("exactly 12:00 UK goes to the next day (winter)", () => {
      expect(nextDispatchDate(new Date("2027-01-11T12:00:00Z"))).toBe("2027-01-12");
    });
    it("11:59:59.999 UK still goes out the same day", () => {
      expect(nextDispatchDate(new Date("2027-01-11T11:59:59.999Z"))).toBe("2027-01-11");
    });
    it("summer: 11:30Z is 12:30 BST so it misses the cutoff", () => {
      expect(nextDispatchDate(new Date("2027-06-14T11:30:00Z"))).toBe("2027-06-15");
    });
    it("summer: 10:59Z is 11:59 BST so it makes the cutoff", () => {
      expect(nextDispatchDate(new Date("2027-06-14T10:59:00Z"))).toBe("2027-06-14");
    });
    it("summer: exactly 12:00 BST (11:00Z) misses the cutoff", () => {
      expect(nextDispatchDate(new Date("2027-06-14T11:00:00Z"))).toBe("2027-06-15");
    });
    it("uses the UK date, not the UTC date (23:30Z Monday = 00:30 BST Tuesday)", () => {
      expect(nextDispatchDate(new Date("2027-06-14T23:30:00Z"))).toBe("2027-06-15");
    });
    it("Friday 23:30Z in summer is Saturday in the UK, so Monday", () => {
      expect(nextDispatchDate(new Date("2027-06-18T23:30:00Z"))).toBe("2027-06-21");
    });
    it("Sunday night UTC in summer is already Monday morning in the UK", () => {
      expect(nextDispatchDate(new Date("2027-06-13T23:30:00Z"))).toBe("2027-06-14");
    });
    it("clocks go forward (Sun 28 Mar 2027): Monday 10:30Z is 11:30 BST, same day", () => {
      expect(nextDispatchDate(new Date("2027-03-29T10:30:00Z"))).toBe("2027-03-29");
    });
    it("clocks go back (Sun 31 Oct 2027): Monday 11:30Z is 11:30 GMT, same day", () => {
      expect(nextDispatchDate(new Date("2027-11-01T11:30:00Z"))).toBe("2027-11-01");
    });
    it("a morning approval on a closure day goes to the next open day", () => {
      expect(nextDispatchDate(new Date("2026-12-23T09:00:00Z"), ["2026-12-23"])).toBe("2026-12-24");
    });
    it("a closed Monday after a weekend pushes to Tuesday", () => {
      expect(nextDispatchDate(new Date("2027-01-16T09:00:00Z"), ["2027-01-18"])).toBe("2027-01-19");
    });
    it("handles a long closure run (the Christmas list)", () => {
      expect(nextDispatchDate(new Date("2026-12-22T08:00:00Z"), XMAS)).toBe("2026-12-22");
      expect(nextDispatchDate(new Date("2026-12-29T08:00:00Z"), XMAS)).toBe("2026-12-29");
      expect(nextDispatchDate(new Date("2026-12-30T13:00:00Z"), XMAS)).toBe("2027-01-04");
    });
    it("crosses a year end", () => {
      expect(nextDispatchDate(new Date("2026-12-31T13:00:00Z"))).toBe("2027-01-01");
    });
    it("leap day: Mon 28 Feb 2028 afternoon goes to Tue 29 Feb", () => {
      expect(nextDispatchDate(new Date("2028-02-28T13:00:00Z"))).toBe("2028-02-29");
    });
    it("does not mutate the closures array", () => {
      const c = ["2027-01-12"];
      nextDispatchDate(new Date("2027-01-11T13:00:00Z"), c);
      expect(c).toEqual(["2027-01-12"]);
    });
    it("throws on an invalid date", () => {
      expect(() => nextDispatchDate(new Date("nope"))).toThrow();
    });
  });
});
