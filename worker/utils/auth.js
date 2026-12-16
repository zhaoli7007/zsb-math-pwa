import { ApiError } from "./http.js";

/**
 * 极简身份方案：课程口令只证明“可以访问本课程”，student_id 标识学习者。
 * 口令可通过 Cloudflare Secret / Variable 配置；默认值仅用于课程演示。
 */
export function configuredCourseCode(env) {
  return String(env.COURSE_CODE || "zsb2026").trim();
}

/**
 * 可选的教师独立口令。未设置 TEACHER_CODE 时沿用课程口令，
 * 这样只需配置一个 COURSE_CODE 即可完成全部功能。
 */
export function configuredTeacherCode(env) {
  return String(env.TEACHER_CODE || configuredCourseCode(env)).trim();
}

export function providedCourseCode(request) {
  return request.headers.get("X-Course-Code") || "";
}

/**
 * 长度无关的逐字符比较，避免口令比较出现明显的时间差。
 */
export function timingSafeEqual(a, b) {
  const left = new TextEncoder().encode(String(a ?? ""));
  const right = new TextEncoder().encode(String(b ?? ""));
  let diff = left.length ^ right.length;
  const size = Math.max(left.length, right.length, 1);
  for (let i = 0; i < size; i += 1) {
    diff |= (left[i % Math.max(left.length, 1)] ?? 0) ^
      (right[i % Math.max(right.length, 1)] ?? 0);
  }
  return diff === 0 && left.length === right.length;
}

/**
 * 所有 /api/*（健康检查除外）都要经过此校验。
 * 教师口令也视为有效访问口令，方便教师端使用独立口令。
 */
export function assertCourseAccess(request, env) {
  const provided = providedCourseCode(request);
  const valid = timingSafeEqual(provided, configuredCourseCode(env)) ||
    timingSafeEqual(provided, configuredTeacherCode(env));
  if (!valid) {
    throw new ApiError(401, "INVALID_COURSE_CODE", "课程口令不正确，请向老师确认后重试。");
  }
}

export function assertTeacherAccess(request, env) {
  const provided = providedCourseCode(request);
  if (!timingSafeEqual(provided, configuredTeacherCode(env))) {
    throw new ApiError(403, "TEACHER_ONLY", "该操作需要教师口令，请切换到教师端并使用对应口令。");
  }
}

export function isTeacherRequest(request, env) {
  return timingSafeEqual(providedCourseCode(request), configuredTeacherCode(env));
}
