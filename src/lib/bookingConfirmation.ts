// What the visitor sees right after sending a booking request (audit P0, 2026-12-21): a clear summary, the request code, honest next steps and a way to
// check the status. Pure rules only: no database call, no email. Nothing here confirms an appointment; the business still decides.
import { timeZoneWords } from "./bookingForm.ts";
import { cleanBookingEmail } from "./bookingManageRules.ts";

export type BookingConfirmationInput = {
  businessName: string;
  serviceName: string;
  startIso: string;
  timeZone: string;
  personName?: string;
  email?: string;
  emailsAnswers?: boolean; // the business emails people when it answers, and those emails really go out (draft 72)
  canCheckOnline: boolean; // the page offers "check or cancel" (migration 318)
};

export type BookingConfirmation = {
  summary: { label: string; value: string }[];
  nextSteps: string[];
  checkEmail: string | null; // the email to pre-fill the status check with, or null when the visitor left none (or the check is not offered)
  noEmailNote: string;
};

export function formatRequestedTime(startIso: string, timeZone: string): string {
  const ms = Date.parse(startIso);
  if (Number.isNaN(ms)) return "";
  try {
    return new Date(ms).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short", timeZone });
  } catch {
    return new Date(ms).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short", timeZone: "UTC" }) + " (UTC)";
  }
}

export function bookingConfirmation(input: BookingConfirmationInput): BookingConfirmation {
  const business = input.businessName.trim() || "The business";
  const when = formatRequestedTime(input.startIso, input.timeZone);
  const zone = timeZoneWords(input.timeZone);
  const summary = [
    { label: "What", value: input.serviceName.trim() || "Appointment" },
    ...(when ? [{ label: "When you asked for", value: `${when} (${zone})` }] : []),
    { label: "With", value: input.personName?.trim() || "Anyone available" },
  ];
  const checkEmail = input.canCheckOnline ? cleanBookingEmail(input.email) : null;
  const nextSteps = [
    `${business} looks at your request. It is not a confirmed appointment yet.`,
    checkEmail
      ? "Its status changes to Confirmed or Not accepted. Check it here any time with your request code and the email you gave."
      : input.canCheckOnline
        ? "You did not leave an email, so the online status check cannot find this request. The business will reply using the phone number you gave."
        : `${business} replies using the details you gave.`,
    ...(checkEmail ? ["Need to cancel? Use the same check before the appointment time and press Cancel."] : []),
  ];
  return {
    summary,
    nextSteps,
    checkEmail,
    noEmailNote: input.emailsAnswers && cleanBookingEmail(input.email)
      ? `You get an email when ${business} answers. Keep your request code too, in case it lands in your spam folder.`
      : "No confirmation email is sent yet, so keep your request code (copy it or take a screenshot).",
  };
}
