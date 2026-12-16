import { expect, type APIRequestContext, type PlaywrightWorkerArgs } from '@playwright/test';

/** 与 fixture `playwright` 参数完全一致的类型，避免直接依赖未导出的 Playwright 接口。 */
type Playwright = PlaywrightWorkerArgs['playwright'];

export const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';

export type LoginUser = {
  id: number;
  studentNo: string;
  name: string;
  phone: string | null;
  age: number | null;
  role: 'student' | 'teacher' | 'admin';
};

export type TestStudent = {
  context: APIRequestContext;
  studentNo: string;
  password: string;
  user: LoginUser;
};

/** 生成不会与种子数据冲突的学号（4–20 位）。 */
export function uniqueStudentNo(prefix = 'e2e_') {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}${suffix}`.slice(0, 20);
}

/** 通过接口登录，返回带 Cookie 的独立请求上下文。调用方负责 dispose。 */
export async function loginApi(
  playwright: Playwright,
  studentNo = 'student001',
  password = '123456',
): Promise<APIRequestContext> {
  const context = await playwright.request.newContext({ baseURL: BASE_URL });
  const response = await context.post('/api/auth/login', { data: { studentNo, password } });
  expect(response.status(), `登录 ${studentNo} 应成功`).toBe(200);
  return context;
}

export async function me(context: APIRequestContext): Promise<LoginUser> {
  const response = await context.get('/api/auth/me');
  expect(response.status()).toBe(200);
  return (await response.json()).user as LoginUser;
}

/** 管理员重置班次：normal=容量-1，full=容量，empty=0。 */
export async function resetClass(
  admin: APIRequestContext,
  classCode = 'S202',
  mode: 'normal' | 'full' | 'empty' = 'normal',
) {
  const response = await admin.post('/api/admin/reset', { data: { classCode, mode } });
  expect(response.status(), `重置班次 ${classCode}（${mode}）应成功`).toBe(200);
  return await response.json() as {
    classId: number;
    classCode: string;
    capacity: number;
    booked: number;
    remaining: number;
  };
}

export async function adminClasses(admin: APIRequestContext) {
  const response = await admin.get('/api/admin/classes');
  expect(response.status()).toBe(200);
  return (await response.json()).classes as Array<Record<string, any>>;
}

export async function adminClassByCode(admin: APIRequestContext, classCode: string) {
  const classes = await adminClasses(admin);
  const cls = classes.find((item) => item.class_code === classCode);
  expect(cls, `班次 ${classCode} 应存在`).toBeTruthy();
  return cls as Record<string, any>;
}

export async function adminCourseByCode(admin: APIRequestContext, courseCode: string) {
  const response = await admin.get('/api/admin/courses');
  expect(response.status()).toBe(200);
  const courses = (await response.json()).courses as Array<Record<string, any>>;
  const course = courses.find((item) => item.course_code === courseCode);
  expect(course, `课程 ${courseCode} 应存在`).toBeTruthy();
  return course as Record<string, any>;
}

/** 学生视角读取课程详情，返回课程和班次。 */
export async function studentCourseByCode(student: APIRequestContext, courseCode: string) {
  const response = await student.get('/api/courses');
  expect(response.status()).toBe(200);
  const body = await response.json();
  const course = body.courses.find((item: any) => item.course_code === courseCode);
  expect(course, `课程 ${courseCode} 应存在`).toBeTruthy();

  const detail = await student.get(`/api/courses/${course.id}`);
  expect(detail.status()).toBe(200);
  return await detail.json() as {
    course: Record<string, any>;
    classes: Array<Record<string, any>>;
  };
}

export async function classByCode(
  student: APIRequestContext,
  courseCode: string,
  classCode: string,
) {
  const detail = await studentCourseByCode(student, courseCode);
  const cls = detail.classes.find((item) => item.class_code === classCode);
  expect(cls, `班次 ${classCode} 应存在`).toBeTruthy();
  return cls as Record<string, any>;
}

export async function dbStatus(admin: APIRequestContext) {
  const response = await admin.get('/api/admin/db-status');
  expect(response.status()).toBe(200);
  return await response.json() as {
    tables: Record<string, number>;
    classes: Array<Record<string, any>>;
    duplicates: Array<Record<string, any>>;
    consistent: boolean;
  };
}

export type ClassStatus = Record<string, any> & {
  duplicates: Array<Record<string, any>>;
  overallConsistent: boolean;
};

export async function classStatus(admin: APIRequestContext, classCode: string): Promise<ClassStatus> {
  const status = await dbStatus(admin);
  const cls = status.classes.find((item) => item.class_code === classCode);
  expect(cls, `数据库状态中应有班次 ${classCode}`).toBeTruthy();
  return {
    ...(cls as Record<string, any>),
    duplicates: status.duplicates.filter((item) => item.class_id === (cls as any).id),
    overallConsistent: status.consistent,
  } as ClassStatus;
}

/** 注册一个本轮专用的学生账号，返回可继续调用接口的上下文。 */
export async function registerStudent(
  playwright: Playwright,
  overrides: Partial<{ name: string; phone: string; age: number; password: string }> = {},
): Promise<TestStudent> {
  const studentNo = uniqueStudentNo();
  const password = overrides.password ?? 'Test1234';
  const phone = overrides.phone ?? `139${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`;
  const name = overrides.name ?? `测试${studentNo.slice(-4)}`;
  const age = overrides.age ?? 20;

  const context = await playwright.request.newContext({ baseURL: BASE_URL });
  const response = await context.post('/api/auth/register', {
    data: { studentNo, name, phone, age, password },
  });

  if (response.status() !== 201) {
    throw new Error(`注册测试学生失败：HTTP ${response.status()} ${await response.text()}`);
  }

  const body = await response.json();
  return { context, studentNo, password, user: body.user as LoginUser };
}

/** 释放一组请求上下文，忽略已经关闭的情况。 */
export async function disposeAll(...contexts: Array<APIRequestContext | undefined>) {
  for (const context of contexts) {
    if (context) {
      try { await context.dispose(); } catch { /* ignore */ }
    }
  }
}
