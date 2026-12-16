import { describe, expect, it } from "vitest";
import { randomCode } from "@/lib/crypto";
import { bookingCodeOf, isMobile, LOOKUP_HINT, mobileOf, readQuery, storedCodeOf } from "./lookup";

const code = (value: string) => ({ by: "code", value });
const phone = (value: string) => ({ by: "phone", value });

describe("readQuery: booking IDs", () => {
  it("reads the booking ID as guests see it, any case, spaces ignored", () => {
    expect(readQuery("LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("lcl8vjywe")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("  LCL 8VJ YWE ")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("LcL8vJyWe\n")).toEqual(code("LCL8VJYWE"));
  });

  it("reads the ticket QR payload", () => {
    expect(readQuery("LOCAL:LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("local:lcl8vjywe")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("LOCAL: LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
  });

  it("reads the booking's id, with an underscore or a hyphen", () => {
    expect(readQuery("bk_LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("bk-LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("BK-LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("bk-lcl8vjywe")).toEqual(code("LCL8VJYWE"));
  });

  it("takes the booking ID out of a link to a booking page", () => {
    expect(readQuery("https://tonite.in/book/done/bk-LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("https://staging.tonite.in/me/bookings/bk-LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("https://tonite.in/book/pay/bk_LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("http://localhost:3000/book/done/bk-LCL8VJYWE/")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("https://tonite.in/book/done/bk-LCL8VJYWE?paid=1#ticket")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("tonite.in/me/bookings/LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("/me/bookings/bk-LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    // The boxes upper-case what is typed or pasted.
    expect(readQuery("HTTPS://TONITE.IN/BOOK/DONE/BK-LCL8VJYWE")).toEqual(code("LCL8VJYWE"));
    expect(readQuery("HTTPS://STAGING.TONITE.IN/ME/BOOKINGS/BK-LCL8VJYWE/")).toEqual(code("LCL8VJYWE"));
  });

  it("reads every code the site makes, and the shorter demo codes", () => {
    for (let i = 0; i < 200; i++) {
      const minted = "LCL" + randomCode(6);
      expect(readQuery(minted)).toEqual(code(minted));
      expect(readQuery(`LOCAL:${minted.toLowerCase()}`)).toEqual(code(minted));
    }
    expect(readQuery("LCL7Q2KX")).toEqual(code("LCL7Q2KX"));
    expect(readQuery("LCS05O1S")).toEqual(code("LCS05O1S"));
  });

  it("refuses links that aren't to a booking page, and broken payloads", () => {
    for (const junk of [
      "https://evil.example/LCL8VJYWE",
      "https://tonite.in/e/bk-LCL8VJYWE",
      "https://tonite.in/book/done/bk-LCL8VJYWE/extra",
      "https://tonite.in/book/done/",
      "https://tonite.in/book/done/bk-hello",
      "LOCAL:",
      "LOCAL:LCL8VJYWE;drop",
      "bk_",
      "bk-9876543210",
      "LC12",
      "LCL8VJYWE-2",
    ])
      expect(readQuery(junk), junk).toBeNull();
  });
});

describe("readQuery: mobile numbers", () => {
  it("reads 10 digits starting 6 to 9, with or without the country code, a leading 0, spaces or dashes", () => {
    for (const typed of ["9876543210", "98765 43210", "98765-43210", "+91 98765 43210", "+91-98765-43210", "+919876543210", "919876543210", "91 98765 43210", "09876543210", "0 98765 43210", "0091 98765 43210", "(+91) 98765 43210", " 98765.43210 "])
      expect(readQuery(typed), typed).toEqual(phone("9876543210"));
    expect(readQuery("6000000000")).toEqual(phone("6000000000"));
    expect(readQuery("+91 0 98765 43210")).toEqual(phone("9876543210"));
    // A number that itself starts 91 keeps it.
    expect(readQuery("9198765432")).toEqual(phone("9198765432"));
    expect(readQuery("+91 91987 65432")).toEqual(phone("9198765432"));
    expect(readQuery("0 91987 65432")).toEqual(phone("9198765432"));
  });

  it("refuses numbers that aren't an Indian mobile number", () => {
    for (const junk of ["12345", "1234567890", "5876543210", "98765432", "987654321012", "+1 98765 43210", "0012345678", "+44 7911 123456", "98765 4321O", "9876543210 ext 2", "phone 9876543210"])
      expect(readQuery(junk), junk).toBeNull();
  });
});

describe("readQuery: anything else", () => {
  it("is neither, for the screen to say what to type", () => {
    for (const junk of ["", "   ", "hello", "NOPE", "LOCAL10", "FIRST100", "04:A1:B2:C3", "ab", "x".repeat(300)]) expect(readQuery(junk), junk).toBeNull();
    expect(LOOKUP_HINT).toMatch(/booking ID/);
    expect(LOOKUP_HINT).toMatch(/mobile number/);
  });
});

describe("the pieces", () => {
  it("bookingCodeOf, mobileOf and isMobile", () => {
    expect(bookingCodeOf("bk-LCL8VJYWE")).toBe("LCL8VJYWE");
    expect(bookingCodeOf("9876543210")).toBeNull();
    expect(mobileOf("+91 98765 43210")).toBe("9876543210");
    expect(mobileOf("LCL8VJYWE")).toBeNull();
    expect(isMobile("9876543210")).toBe(true);
    expect(isMobile("+919876543210")).toBe(false);
    expect(isMobile(null)).toBe(false);
  });

  it("storedCodeOf cleans other stored codes for an exact lookup, and nothing else", () => {
    expect(storedCodeOf("tstab12cd")).toBe("TSTAB12CD");
    expect(storedCodeOf("LOCAL:tstab12cd")).toBe("TSTAB12CD");
    expect(storedCodeOf("bk_TSTAB12CD")).toBe("TSTAB12CD");
    expect(storedCodeOf("hello world")).toBe("HELLOWORLD");
    for (const junk of ["ab", "a-b-c", "https://evil.example/x", "x".repeat(30)]) expect(storedCodeOf(junk), junk).toBeNull();
  });
});
