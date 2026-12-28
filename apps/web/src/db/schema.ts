import { pgTable, text, uuid, timestamp, primaryKey, pgEnum, boolean, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

// Роли в контексте класса
export const memberRoleEnum = pgEnum("member_role", ["teacher", "student"]);

// 1. Пользователи (Аккаунты)
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  avatarUrl: text("avatar_url"),
  /** scrypt-хэш (`src/lib/server/password.ts`). null — аккаунт без пароля (SSO позже). */
  passwordHash: text("password_hash"),
  /** Тариф для квоты токенов: `free` | `pro` (`src/lib/billing/plan.ts`). */
  plan: text("plan").default("free").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 1.1 Сессии: серверная, не JWT — выход и «удалить аккаунт» должны действовать сразу.
export const sessions = pgTable("sessions", {
  /** SHA-256 от токена: сам токен живёт только в httpOnly-cookie. */
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
}, (table) => [index("sessions_user_idx").on(table.userId)]);

// 1.2 Прогресс ученика: XP, стрик и закрытые шаги маршрута.
// Хранится строками и JSON-массивом, потому что набор ключей небольшой
// (сотни), а реляционные запросы к нему не нужны: читаем и пишем целиком.
export const learningProgress = pgTable("learning_progress", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  xp: integer("xp").default(0).notNull(),
  /** JSON-массив ключей `unitId/stepId`, чтобы шаг не давал XP дважды. */
  completedKeys: text("completed_keys").default("[]").notNull(),
  streakDays: integer("streak_days").default(0).notNull(),
  /** День последней активности в UTC (`YYYY-MM-DD`) — из него растёт стрик. */
  lastActiveDay: text("last_active_day"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 2. Классы (Учебные группы)
export const classes = pgTable("classes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  inviteCode: text("invite_code").unique().notNull(), // По этой ссылке заходят студенты
  ownerId: uuid("owner_id").references(() => users.id).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 3. Участники класса (Связь ролей: один юзер может быть учителем в одном и студентом в другом)
export const classMembers = pgTable("class_members", {
  classId: uuid("class_id").references(() => classes.id, { onDelete: "cascade" }).notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  role: memberRoleEnum("role").notNull(),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.classId, table.userId] }),
}));

// 4. Задания (привязаны к классу)
export const assignments = pgTable("assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  classId: uuid("class_id").references(() => classes.id, { onDelete: "cascade" }).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  initialCode: text("initial_code"),
  /** Стартовые файлы задания: JSON `[{ path, content }]`, студент получает их в песочницу. */
  starterFiles: text("starter_files").default("[]").notNull(),
  /** Скрытые тесты преподавателя: JSON `[{ name, code }]`. Студенту не отдаются. */
  hiddenTests: text("hidden_tests").default("[]").notNull(),
  /** Стек задания: `javascript` | `typescript` | `react` (`src/lib/classes/assignment-logic.ts`). */
  stack: text("stack").default("typescript").notNull(),
  /** Разрешил ли преподаватель агенту создавать новые файлы внутри задания. */
  allowCreateFiles: boolean("allow_create_files").default(false).notNull(),
  /** Если false, принятая работа блокирует повторную сдачу. */
  allowMultipleSubmissions: boolean("allow_multiple_submissions").default(false).notNull(),
  dueDate: timestamp("due_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 5. Сдачи заданий (Студенты). Одна строка на пару «задание + студент».
export const submissions = pgTable("submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  assignmentId: uuid("assignment_id").references(() => assignments.id, { onDelete: "cascade" }).notNull(),
  studentId: uuid("student_id").references(() => users.id).notNull(),
  /** Старое поле: оставлено для совместимости, решение живёт в `files`. */
  code: text("code").notNull(),
  /** Снимок файлов решения: JSON `[{ path, content }]`. */
  files: text("files").default("[]").notNull(),
  /**
   * Отчёт преподавателю: JSON `{ plan, requests, events, usage, tests, note }`.
   * План и запросы собирает клиент, результаты скрытых тестов дописывает сервер.
   */
  report: text("report").default("{}").notNull(),
  status: text("status").default("submitted").notNull(), // submitted, passed, failed
  tokensUsed: text("tokens_used").default("0"), // Для аналитики эффективности
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
}, (table) => [
  index("submissions_assignment_student_idx").on(table.assignmentId, table.studentId),
  uniqueIndex("submissions_assignment_student_uq").on(table.assignmentId, table.studentId),
]);

// 6. Организации (Вузы, школы, компании)
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  domain: text("domain"), // Например, msu.ru (для авто-валидации почты)
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 7. Лицензии организации (Купленные пакеты мест)
export const orgLicenses = pgTable("org_licenses", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }).notNull(),
  /**
   * Вид организации: `teacher` | `university` | `company` (`INSTITUTION_CATALOG` в
   * `src/lib/billing/catalog.ts`). Даёт право вести классы, пока лицензия активна.
   */
  kind: text("kind").default("university").notNull(),
  plan: text("plan").notNull(), // "student_pro", "student_edu"
  /**
   * Владелец лицензии — преподаватель, который её купил и активировал ключ
   * лицензии в профиле. Право вести классы даёт именно владение активной
   * лицензией (`hasClassLicense` в `src/lib/server/classes.ts`); ученик,
   * активировавший личное место, права создавать классы не получает.
   * `null` — лицензия создана админским скриптом без владельца.
   */
  ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  totalSeats: integer("total_seats").notNull(), // Сколько всего мест куплено (например, 100)
  usedSeats: integer("used_seats").default(0).notNull(), // Сколько уже активировано
  validUntil: timestamp("valid_until").notNull(), // Срок действия лицензии
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 7.1 Ключи лицензий («купил → получил ключ → появилось право»)
// Выдаёт менеджер после оплаты (`scripts/licenses-issue.ts`), вводит покупатель
// в профиле. Погашение ключа создаёт организацию и лицензию с владельцем.
export const licenseKeys = pgTable("license_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  keyCode: text("key_code").unique().notNull(), // CODESAGE-LIC-XXXX-XXXX-XXXX
  /** Вид организации: `teacher` | `university` | `company` (`INSTITUTION_CATALOG`). */
  kind: text("kind").default("teacher").notNull(),
  /** Тариф мест: `student_pro`, `pro`, `team`, `tester`, `unlimited` (`budgetPlanFromLicense`). */
  plan: text("plan").default("student_pro").notNull(),
  seats: integer("seats").notNull(),
  /** Срок действия лицензии в месяцах с момента активации ключа. */
  months: integer("months").default(12).notNull(),
  isUsed: boolean("is_used").default(false).notNull(),
  usedByUserId: uuid("used_by_user_id").references(() => users.id),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 8. Активационные ключи (личные ключи учеников внутри класса)
export const activationKeys = pgTable("activation_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  licenseId: uuid("license_id").references(() => orgLicenses.id, { onDelete: "cascade" }).notNull(),
  /** Класс, в который попадёт ученик после активации (`null` — админский ключ без класса). */
  classId: uuid("class_id").references(() => classes.id, { onDelete: "cascade" }),
  /** Имя ученика, которое видит преподаватель в списке ключей класса. */
  label: text("label"),
  keyCode: text("key_code").unique().notNull(), // Сам код (например, CODESAGE-AB12-CD34)
  isUsed: boolean("is_used").default(false).notNull(),
  usedByUserId: uuid("used_by_user_id").references(() => users.id), // Кто активировал
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 9. Привязка проекта песочницы к репозиторию GitHub
// Проект живёт в браузере (`codesage:project-meta:<sessionId>`), аккаунт — на
// сервере, поэтому связка «проект → owner/repo + ветка» хранится здесь: она
// переживает перезагрузку и чистку localStorage, а отключение GitHub удаляет её
// целиком (`disconnectGithub`). Токен здесь не хранится — он в KV.
export const githubLinks = pgTable("github_links", {
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  /** Сессия проекта в браузере (`ProjectSession.sessionId`). */
  sessionId: text("session_id").notNull(),
  /** Репозиторий `owner/repo`. */
  repo: text("repo").notNull(),
  branch: text("branch").default("main").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.sessionId] }),
}));

// --- Связи ---
// Нужны для `db.query.*.findFirst({ with: ... })`. Без них Drizzle считает
// вложенную сущность `never`, и relational-запросы не типизируются.

export const usersRelations = relations(users, ({ many, one }) => ({
  classes: many(classes),
  memberships: many(classMembers),
  submissions: many(submissions),
  activationKeys: many(activationKeys),
  licenseKeys: many(licenseKeys),
  ownedLicenses: many(orgLicenses),
  githubLinks: many(githubLinks),
  sessions: many(sessions),
  progress: one(learningProgress, {
    fields: [users.id],
    references: [learningProgress.userId],
  }),
}));

export const learningProgressRelations = relations(learningProgress, ({ one }) => ({
  user: one(users, { fields: [learningProgress.userId], references: [users.id] }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  owner: one(users, { fields: [classes.ownerId], references: [users.id] }),
  members: many(classMembers),
  assignments: many(assignments),
  keys: many(activationKeys),
}));

export const classMembersRelations = relations(classMembers, ({ one }) => ({
  class: one(classes, { fields: [classMembers.classId], references: [classes.id] }),
  user: one(users, { fields: [classMembers.userId], references: [users.id] }),
}));

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  class: one(classes, { fields: [assignments.classId], references: [classes.id] }),
  submissions: many(submissions),
}));

export const submissionsRelations = relations(submissions, ({ one }) => ({
  assignment: one(assignments, {
    fields: [submissions.assignmentId],
    references: [assignments.id],
  }),
  student: one(users, { fields: [submissions.studentId], references: [users.id] }),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  licenses: many(orgLicenses),
}));

export const orgLicensesRelations = relations(orgLicenses, ({ one, many }) => ({
  org: one(organizations, { fields: [orgLicenses.orgId], references: [organizations.id] }),
  owner: one(users, { fields: [orgLicenses.ownerUserId], references: [users.id] }),
  keys: many(activationKeys),
}));

export const licenseKeysRelations = relations(licenseKeys, ({ one }) => ({
  usedBy: one(users, { fields: [licenseKeys.usedByUserId], references: [users.id] }),
}));

export const githubLinksRelations = relations(githubLinks, ({ one }) => ({
  user: one(users, { fields: [githubLinks.userId], references: [users.id] }),
}));

export const activationKeysRelations = relations(activationKeys, ({ one }) => ({
  license: one(orgLicenses, {
    fields: [activationKeys.licenseId],
    references: [orgLicenses.id],
  }),
  class: one(classes, { fields: [activationKeys.classId], references: [classes.id] }),
  usedBy: one(users, { fields: [activationKeys.usedByUserId], references: [users.id] }),
}));
