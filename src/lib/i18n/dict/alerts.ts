import { defineDict } from "../core";

/**
 * Messages des alertes (WhatsApp, push, e-mail).
 * Les liens ne sont pas dans les textes : `messages.ts` les ajoute une seule fois
 * à la fin du message bilingue.
 */
export const alertsDict = defineDict({
  fr: {
    // ─── Parrains ───
    wateringDue: "Bonjour {name}, c'est l'heure d'arroser l'arbre {code} ({school}). Scanne son QR code pour enregistrer l'arrosage.",
    wateringLate: "Bonjour {name}, l'arbre {code} ({school}) attend son eau depuis {hours} h. Merci de l'arroser dès que possible.",
    photoReminder: "Bonjour {name}, nouveau mois : pense à photographier l'arbre {code} ({school}) et à mesurer sa hauteur.",
    photoRelaunch: "Petit rappel, {name} : la photo du mois de l'arbre {code} ({school}) manque encore.",
    pushWateringDueTitle: "C'est l'heure d'arroser",
    pushWateringLateTitle: "Arrosage en retard",
    pushPhotoTitle: "Photo du mois",
    // ─── Admins ───
    adminHeader: "Arbres Connectés : alertes",
    adminCritical: "Retard prolongé : arbre {code} ({school}), en retard de {hours} h.",
    adminPhoto: "Photo du mois manquante : arbre {code} ({school}).",
    adminDeliveryFailed: "{name} ({school}) ne reçoit plus les messages WhatsApp ({count} échecs).",
    adminMore: "… et {n} autres alertes dans la console.",
    // ─── Résumé hebdomadaire ───
    weeklySubject: "Arbres Connectés : résumé de la semaine {week}",
    weeklyTitle: "Résumé de la semaine {week}",
    weeklyOrange: "Arbres en retard d'arrosage (orange) : {n}",
    weeklyRed: "Arbres en retard prolongé (rouge) : {n}",
    weeklyPhotos: "Photos du mois manquantes : {n}",
    weeklyNoSponsor: "Arbres sans parrain : {n}",
    weeklyFailures: "Envois échoués sur 7 jours : {n} (parrains injoignables : {students})",
    weeklyLeastActive: "Collèges les moins actifs (arrosages par arbre sur 7 jours) :",
    weeklySchoolLine: "- {school} : {ratio} ({trees} arbres)",
    weeklyNone: "- aucun",
    weeklyShort: "Résumé de la semaine {week} : {red} rouge, {orange} orange, {photos} photos manquantes, {noSponsor} sans parrain, {failures} envois échoués.",
  },
  ar: {
    wateringDue: "مرحبا {name}، حان وقت سقي الشجرة {code} ({school}). امسح رمز QR الخاص بها لتسجيل السقي.",
    wateringLate: "مرحبا {name}، الشجرة {code} ({school}) تنتظر الماء منذ {hours} ساعة. يرجى سقيها في أقرب وقت.",
    photoReminder: "مرحبا {name}، بداية شهر جديد: لا تنس تصوير الشجرة {code} ({school}) وقياس طولها.",
    photoRelaunch: "تذكير يا {name}: صورة هذا الشهر للشجرة {code} ({school}) لم تصل بعد.",
    pushWateringDueTitle: "حان وقت السقي",
    pushWateringLateTitle: "تأخر في السقي",
    pushPhotoTitle: "صورة الشهر",
    adminHeader: "الأشجار المتصلة: تنبيهات",
    adminCritical: "تأخر طويل: الشجرة {code} ({school}) متأخرة بـ {hours} ساعة.",
    adminPhoto: "صورة الشهر ناقصة: الشجرة {code} ({school}).",
    adminDeliveryFailed: "{name} ({school}) لم يعد يتلقى رسائل واتساب ({count} محاولات فاشلة).",
    adminMore: "… و{n} تنبيهات أخرى في لوحة التحكم.",
    weeklySubject: "الأشجار المتصلة: ملخص الأسبوع {week}",
    weeklyTitle: "ملخص الأسبوع {week}",
    weeklyOrange: "أشجار متأخرة في السقي (برتقالي): {n}",
    weeklyRed: "أشجار بتأخر طويل (أحمر): {n}",
    weeklyPhotos: "صور الشهر الناقصة: {n}",
    weeklyNoSponsor: "أشجار بلا عراب: {n}",
    weeklyFailures: "رسائل فشل إرسالها خلال 7 أيام: {n} (عرابون لا يمكن الوصول إليهم: {students})",
    weeklyLeastActive: "الإعداديات الأقل نشاطا (عدد مرات السقي لكل شجرة خلال 7 أيام):",
    weeklySchoolLine: "- {school}: {ratio} ({trees} أشجار)",
    weeklyNone: "- لا شيء",
    weeklyShort: "ملخص الأسبوع {week}: {red} أحمر، {orange} برتقالي، {photos} صور ناقصة، {noSponsor} بلا عراب، {failures} رسائل فاشلة.",
  },
});
