import assert from "node:assert/strict";
import test from "node:test";
import {
  assertCourseAccess,
  assertTeacherAccess,
  configuredCourseCode,
  configuredTeacherCode,
  timingSafeEqual,
} from "../worker/utils/auth.js";
import { ApiError } from "../worker/utils/http.js";

function requestWithCode(code) {
  return new Request("https://example.test/api/questions", {
    headers: code === undefined ? {} : { "X-Course-Code": code },
  });
}

test("课程口令默认值为 zsb2026，可由 env 覆盖", () => {
  assert.equal(configuredCourseCode({}), "zsb2026");
  assert.equal(configuredCourseCode({ COURSE_CODE: " custom " }), "custom");
});

test("TEACHER_CODE 未设置时沿用 COURSE_CODE", () => {
  assert.equal(configuredTeacherCode({ COURSE_CODE: "abc" }), "abc");
  assert.equal(configuredTeacherCode({ COURSE_CODE: "abc", TEACHER_CODE: "teacher" }), "teacher");
});

test("普通课程口令可以访问接口，但访问教师写操作需要教师口令", () => {
  const env = { COURSE_CODE: "course", TEACHER_CODE: "teacher" };
  assert.doesNotThrow(() => assertCourseAccess(requestWithCode("course"), env));
  assert.doesNotThrow(() => assertCourseAccess(requestWithCode("teacher"), env));
  assert.throws(
    () => assertCourseAccess(requestWithCode("wrong"), env),
    (error) => error instanceof ApiError && error.status === 401 && error.code === "INVALID_COURSE_CODE",
  );
  assert.throws(
    () => assertTeacherAccess(requestWithCode("course"), env),
    (error) => error instanceof ApiError && error.status === 403,
  );
  assert.doesNotThrow(() => assertTeacherAccess(requestWithCode("teacher"), env));
});

test("口令比较对空值与不同长度返回 false", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
  assert.equal(timingSafeEqual("abc", "abcd"), false);
  assert.equal(timingSafeEqual("", "zsb2026"), false);
});
