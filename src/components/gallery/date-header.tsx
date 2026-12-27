import { component$ } from "@builder.io/qwik";

import { formatDateKey } from "@shared/calendar/calendar";

import { BackLink } from "../layout/back-link";
import { calendarHrefFor } from "./calendar";

/**
 * Above the gallery when it shows one date from the calendar (`?date=`):
 * the date, and the way back to its month (or year) there.
 */
export const DateHeader = component$<{ date: string }>(({ date }) => (
  <div class="mb-4 px-1">
    <BackLink
      href={calendarHrefFor(date)}
      label={`${formatDateKey(date.slice(0, 7))}のカレンダー`}
    />
    <h1
      data-testid="date-heading"
      class="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl"
    >
      {formatDateKey(date)}
    </h1>
  </div>
));
