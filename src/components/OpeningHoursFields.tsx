import { maxPeriodsPerDay, type Week } from "../lib/businessFacts";
import "../styles/google-local.css";

const days = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]] as const;

// The week of a business: open or closed per day, with breaks. Used for the business itself (/client/google) and for one location (/client/business/locations).
export function OpeningHoursFields({ week, onDay }: { week: Week; onDay: (day: number, periods: Week[number]) => void }) {
  return (
    <div data-testid="facts-hours">
      {days.map(([day, label]) => (
        <div className="google-day" key={day}>
          <label className="google-check"><input type="checkbox" checked={week[day].length > 0} onChange={(event) => onDay(day, event.target.checked ? [{ start: "09:00", end: "17:00" }] : [])} /> <span>{label}</span></label>
          {week[day].length === 0 ? <span className="subtle">Closed</span> : <div>{week[day].map((period, index) => {
            const change = (part: Partial<typeof period>) => onDay(day, week[day].map((row, at) => (at === index ? { ...row, ...part } : row)));
            const nth = index ? ` (${index + 1})` : "";
            return (
              <div className="google-period" key={index}>
                <input className="auth-input" type="time" aria-label={`${label} opens${nth}`} value={period.start} onChange={(event) => change({ start: event.target.value })} />
                <span aria-hidden="true">to</span>
                <input className="auth-input" type="time" aria-label={`${label} closes${nth}`} value={period.end} onChange={(event) => change({ end: event.target.value })} />
                {index > 0 ? <button className="icon-btn" type="button" onClick={() => onDay(day, week[day].filter((_, at) => at !== index))}>Remove</button>
                  : week[day].length < maxPeriodsPerDay ? <button className="icon-btn" type="button" onClick={() => onDay(day, [...week[day], { start: "18:00", end: "21:00" }])}>Add more hours</button> : null}
              </div>
            );
          })}</div>}
        </div>
      ))}
      <p className="subtle">Open past midnight? Just set the closing time, for example 6:00 PM to 2:00 AM.</p>
    </div>
  );
}
