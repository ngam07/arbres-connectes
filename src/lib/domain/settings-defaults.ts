/**
 * Valeurs par défaut des paramètres. Toutes sont modifiables dans la console
 * (table `settings`), sans toucher au code.
 */
export type AppSettings = {
  /** Mois de saison chaude (1 = janvier). Les autres mois sont en saison fraîche. */
  hotSeasonMonths: number[];
  /** Combien d'heures avant l'échéance on autorise déjà l'arrosage */
  earlyWindowHours: number;
  /** Retard (en heures après l'échéance) à partir duquel l'arbre passe en orange */
  lateAfterHours: number;
  /** Retard (en heures après l'échéance) à partir duquel l'arbre passe en rouge et l'admin est alerté */
  criticalAfterHours: number;
  /** Jour du mois où le rappel de photo mensuelle est envoyé */
  photoReminderDay: number;
  /** Jour du mois de la relance si la photo manque */
  photoRelaunchDay: number;
  /** Jour du mois où l'admin est prévenu si la photo manque toujours */
  photoAdminDay: number;
  /** Nombre d'échecs WhatsApp consécutifs avant de signaler le parrain à l'admin */
  deliveryFailThreshold: number;
  /** Plafond de messages WhatsApp par jour et par destinataire */
  maxMessagesPerDay: number;
  /** Heures autorisées pour envoyer des messages aux collégiens (heure locale) */
  quietHoursStart: number;
  quietHoursEnd: number;
  /** Fuseau horaire local */
  timezone: string;
  /** Âge maximal (heures) d'un arrosage enregistré hors-ligne */
  offlineMaxAgeHours: number;
  /** Numéros WhatsApp supplémentaires prévenus pour les alertes admin */
  adminWhatsapps: string[];
  /** E-mails qui reçoivent le résumé hebdomadaire */
  weeklySummaryEmails: string[];
  /** Points du score des parrains (régularité) : arrosage à temps, en retard, très en retard, photo du mois */
  scoreOnTime: number;
  scoreLate: number;
  scoreVeryLate: number;
  scoreMonthlyPhoto: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  hotSeasonMonths: [4, 5, 6, 7, 8, 9, 10],
  earlyWindowHours: 6,
  lateAfterHours: 12,
  criticalAfterHours: 48,
  photoReminderDay: 1,
  photoRelaunchDay: 7,
  photoAdminDay: 14,
  deliveryFailThreshold: 3,
  maxMessagesPerDay: 5,
  quietHoursStart: 21,
  quietHoursEnd: 7,
  timezone: "Africa/Nouakchott",
  offlineMaxAgeHours: 24,
  adminWhatsapps: [],
  weeklySummaryEmails: [],
  scoreOnTime: 10,
  scoreLate: 4,
  scoreVeryLate: 1,
  scoreMonthlyPhoto: 15,
};
