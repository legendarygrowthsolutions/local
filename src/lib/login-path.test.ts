import { describe, expect, it } from "vitest";
import { loginArea, loginPath, safeNext } from "./login-path";

describe("which login a signed-out visitor gets", () => {
  it("sends staff, organisers and admins to the one work sign-in and everyone else to the guest login", () => {
    expect(loginPath("/ops")).toBe("/host/login");
    expect(loginPath("/ops/l_1?tab=scan")).toBe("/host/login?next=%2Fops%2Fl_1%3Ftab%3Dscan");
    expect(loginPath("/host")).toBe("/host/login");
    expect(loginPath("/host/listings")).toBe("/host/login?next=%2Fhost%2Flistings");
    expect(loginPath("/admin")).toBe("/host/login?next=%2Fadmin");
    expect(loginPath("/me")).toBe("/login?next=%2Fme");
    expect(loginPath("/host/apply")).toBe("/login?next=%2Fhost%2Fapply");
    expect(loginArea("/hosting-tips")).toBe("guest");
    expect(loginArea("/opsy")).toBe("guest");
  });
  it("keeps next on this site", () => {
    expect(safeNext("//evil.example/ops", "/")).toBe("/");
    expect(safeNext("/ops/x", "/")).toBe("/ops/x");
    expect(safeNext(undefined, "/ops")).toBe("/ops");
  });
});
