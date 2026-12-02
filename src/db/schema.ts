/**
 * Schéma de la base PostgreSQL — Arbres Connectés.
 *
 * Règles générales :
 * - Les identifiants sont générés par la base (serial).
 * - Tous les libellés visibles existent en français ET en arabe (suffixes Fr / Ar).
 * - Les horodatages sont en UTC (timestamptz) et posés par le serveur.
 */
import {
  pgTable,
  pgEnum,
  serial,
  integer,
  text,
  varchar,
  boolean,
  timestamp,
  doublePrecision,
  jsonb,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ─── Énumérations ────────────────────────────────────────────────────────────

export const staffRole = pgEnum("staff_role", ["super_admin", "admin", "team"]);
export const treeStatus = pgEnum("tree_status", ["alive", "dead", "replaced"]);
export const lang = pgEnum("lang", ["fr", "ar"]);
export const alertType = pgEnum("alert_type", [
  "watering_due", // l'heure d'arroser est arrivée → parrains
  "watering_late", // retard → relance parrains (orange)
  "watering_critical", // retard prolongé → admin (rouge)
  "photo_missing", // photo mensuelle manquante → parrains puis admin
  "no_sponsor", // arbre sans parrain → admin
  "delivery_failed", // un parrain ne reçoit plus les messages → admin
]);
export const alertStatus = pgEnum("alert_status", ["open", "resolved"]);
export const channel = pgEnum("channel", ["whatsapp", "push", "email"]);
export const deliveryStatus = pgEnum("delivery_status", ["sent", "failed", "skipped"]);
export const sessionKind = pgEnum("session_kind", ["staff", "student"]);

// ─── Référentiels ────────────────────────────────────────────────────────────

/** Villes : permet de dupliquer le système dans d'autres villes/pays sans rien changer. */
export const cities = pgTable("cities", {
  id: serial("id").primaryKey(),
  nameFr: varchar("name_fr", { length: 120 }).notNull(),
  nameAr: varchar("name_ar", { length: 120 }).notNull(),
  country: varchar("country", { length: 2 }).notNull().default("MR"),
  /** Centre de carte par défaut */
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schools = pgTable(
  "schools",
  {
    id: serial("id").primaryKey(),
    cityId: integer("city_id")
      .notNull()
      .references(() => cities.id),
    nameFr: varchar("name_fr", { length: 160 }).notNull(),
    nameAr: varchar("name_ar", { length: 160 }).notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("schools_city_idx").on(t.cityId)],
);

/** Base de connaissances par espèce — préremplit chaque nouvel arbre. */
export const species = pgTable("species", {
  id: serial("id").primaryKey(),
  nameFr: varchar("name_fr", { length: 120 }).notNull(),
  nameAr: varchar("name_ar", { length: 120 }).notNull(),
  /** Litres par arrosage */
  waterLiters: doublePrecision("water_liters").notNull(),
  /** Jours entre deux arrosages en saison chaude */
  intervalDaysHot: doublePrecision("interval_days_hot").notNull(),
  /** Jours entre deux arrosages en saison fraîche */
  intervalDaysCool: doublePrecision("interval_days_cool").notNull(),
  /** kg de CO₂ absorbés par an (estimation), pour les indicateurs publics */
  co2KgPerYear: doublePrecision("co2_kg_per_year").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Arbres ──────────────────────────────────────────────────────────────────

export const trees = pgTable(
  "trees",
  {
    id: serial("id").primaryKey(),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id),
    speciesId: integer("species_id")
      .notNull()
      .references(() => species.id),
    /**
     * Jeton secret imprimé dans le QR code (non devinable).
     * Il prouve que le parrain est devant l'arbre : sans scan, pas d'arrosage.
     */
    qrToken: varchar("qr_token", { length: 64 }).notNull(),
    /** Préremplis depuis l'espèce, modifiables par arbre */
    waterLiters: doublePrecision("water_liters").notNull(),
    intervalDaysHot: doublePrecision("interval_days_hot").notNull(),
    intervalDaysCool: doublePrecision("interval_days_cool").notNull(),
    status: treeStatus("status").notNull().default("alive"),
    /** Date de plantation = date de création, posée automatiquement */
    plantedAt: timestamp("planted_at", { withTimezone: true }).notNull().defaultNow(),
    /** Arbre remplacé par celui-ci */
    replacesTreeId: integer("replaces_tree_id"),
    deadAt: timestamp("dead_at", { withTimezone: true }),
    deadPhoto: text("dead_photo"),
    deadNote: text("dead_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("trees_qr_token_uq").on(t.qrToken),
    index("trees_school_idx").on(t.schoolId),
    index("trees_status_idx").on(t.status),
  ],
);

// ─── Comptes ─────────────────────────────────────────────────────────────────

/** Comptes de la console (compte principal + sous-utilisateurs). */
export const staffUsers = pgTable(
  "staff_users",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    email: varchar("email", { length: 200 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    role: staffRole("role").notNull().default("team"),
    /** Numéro WhatsApp pour recevoir les alertes admin (optionnel) */
    whatsapp: varchar("whatsapp", { length: 20 }),
    lang: lang("lang").notNull().default("fr"),
    active: boolean("active").notNull().default(true),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("staff_email_uq").on(sql`lower(${t.email})`)],
);

/** Collèges auxquels un membre « team » a accès (vide = aucun). */
export const staffSchools = pgTable(
  "staff_schools",
  {
    staffId: integer("staff_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "cascade" }),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.schoolId] })],
);

/** Collégiens parrains. Connexion : numéro WhatsApp + code à 6 chiffres. */
export const students = pgTable(
  "students",
  {
    id: serial("id").primaryKey(),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id),
    firstName: varchar("first_name", { length: 80 }).notNull(),
    lastName: varchar("last_name", { length: 80 }).notNull(),
    className: varchar("class_name", { length: 40 }),
    /** Format international sans « + » : 222XXXXXXXX — obligatoire */
    whatsapp: varchar("whatsapp", { length: 20 }).notNull(),
    codeHash: text("code_hash").notNull(),
    lang: lang("lang").notNull().default("fr"),
    active: boolean("active").notNull().default(true),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /** Dernier échec d'envoi WhatsApp (null = OK) */
    whatsappFailedAt: timestamp("whatsapp_failed_at", { withTimezone: true }),
    whatsappFailCount: integer("whatsapp_fail_count").notNull().default(0),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("students_whatsapp_uq").on(t.whatsapp),
    index("students_school_idx").on(t.schoolId),
  ],
);

/**
 * Parrainages : un arbre peut avoir plusieurs parrains.
 * startsAt / endsAt permettent un parrainage temporaire (vacances scolaires).
 */
export const sponsorships = pgTable(
  "sponsorships",
  {
    id: serial("id").primaryKey(),
    treeId: integer("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    studentId: integer("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    temporary: boolean("temporary").notNull().default(false),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sponsorships_tree_idx").on(t.treeId),
    index("sponsorships_student_idx").on(t.studentId),
  ],
);

// ─── Suivi ───────────────────────────────────────────────────────────────────

export const waterings = pgTable(
  "waterings",
  {
    id: serial("id").primaryKey(),
    treeId: integer("tree_id")
      .notNull()
      .references(() => trees.id),
    studentId: integer("student_id").references(() => students.id),
    staffId: integer("staff_id").references(() => staffUsers.id),
    liters: doublePrecision("liters").notNull(),
    photo: text("photo"),
    /** Heure retenue (heure serveur, ou heure hors-ligne validée) */
    wateredAt: timestamp("watered_at", { withTimezone: true }).notNull().defaultNow(),
    /** Heure de réception par le serveur */
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    offline: boolean("offline").notNull().default(false),
    /** Identifiant généré par le téléphone : empêche les doublons hors-ligne */
    clientUuid: varchar("client_uuid", { length: 64 }),
  },
  (t) => [
    index("waterings_tree_time_idx").on(t.treeId, t.wateredAt),
    uniqueIndex("waterings_client_uuid_uq").on(t.clientUuid),
  ],
);

export const monthlyPhotos = pgTable(
  "monthly_photos",
  {
    id: serial("id").primaryKey(),
    treeId: integer("tree_id")
      .notNull()
      .references(() => trees.id),
    studentId: integer("student_id").references(() => students.id),
    staffId: integer("staff_id").references(() => staffUsers.id),
    /** Mois au format AAAA-MM */
    month: varchar("month", { length: 7 }).notNull(),
    heightCm: doublePrecision("height_cm").notNull(),
    photo: text("photo").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("monthly_photos_tree_month_uq").on(t.treeId, t.month)],
);

// ─── Alertes et notifications ────────────────────────────────────────────────

/**
 * Une alerte reste ouverte jusqu'à ce que le problème soit réglé.
 * Index unique partiel : jamais deux alertes ouvertes du même type pour la même cible.
 */
export const alerts = pgTable(
  "alerts",
  {
    id: serial("id").primaryKey(),
    type: alertType("type").notNull(),
    treeId: integer("tree_id").references(() => trees.id, { onDelete: "cascade" }),
    studentId: integer("student_id").references(() => students.id, { onDelete: "cascade" }),
    /** Clé de déduplication, ex. « tree:12 » ou « tree:12:2027-01 » */
    dedupKey: varchar("dedup_key", { length: 80 }).notNull(),
    status: alertStatus("status").notNull().default("open"),
    /** Étape d'escalade déjà notifiée (0 = rien envoyé) */
    escalation: integer("escalation").notNull().default(0),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    lastNotifiedAt: timestamp("last_notified_at", { withTimezone: true }),
    details: jsonb("details"),
  },
  (t) => [
    uniqueIndex("alerts_open_uq")
      .on(t.type, t.dedupKey)
      .where(sql`${t.status} = 'open'`),
    index("alerts_status_idx").on(t.status),
  ],
);

/** Journal de chaque envoi : rien ne part en silence. */
export const deliveries = pgTable(
  "deliveries",
  {
    id: serial("id").primaryKey(),
    alertId: integer("alert_id").references(() => alerts.id, { onDelete: "set null" }),
    channel: channel("channel").notNull(),
    studentId: integer("student_id").references(() => students.id, { onDelete: "set null" }),
    staffId: integer("staff_id").references(() => staffUsers.id, { onDelete: "set null" }),
    recipient: varchar("recipient", { length: 300 }).notNull(),
    /** Empêche d'envoyer deux fois le même message : alerte + étape + destinataire */
    dedupKey: varchar("dedup_key", { length: 160 }).notNull(),
    status: deliveryStatus("status").notNull(),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("deliveries_dedup_uq").on(t.dedupKey, t.channel),
    index("deliveries_created_idx").on(t.createdAt),
  ],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    studentId: integer("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("push_endpoint_uq").on(t.endpoint)],
);

// ─── Système ─────────────────────────────────────────────────────────────────

/** Paramètres réglables dans la console (seuils d'alerte, saisons…). */
export const settings = pgTable("settings", {
  key: varchar("key", { length: 80 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Sessions en base : révocables (déconnexion, réinitialisation de code). */
export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    kind: sessionKind("kind").notNull(),
    subjectId: integer("subject_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sessions_token_uq").on(t.tokenHash),
    index("sessions_subject_idx").on(t.kind, t.subjectId),
  ],
);

/** Journal : qui a créé, modifié ou supprimé quoi, et quand. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    actorKind: sessionKind("actor_kind"),
    actorId: integer("actor_id"),
    action: varchar("action", { length: 60 }).notNull(),
    entity: varchar("entity", { length: 40 }).notNull(),
    entityId: integer("entity_id"),
    data: jsonb("data"),
    ip: varchar("ip", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

/** Limitation des tentatives par IP (connexion). */
export const rateLimits = pgTable("rate_limits", {
  key: varchar("key", { length: 120 }).primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
});
